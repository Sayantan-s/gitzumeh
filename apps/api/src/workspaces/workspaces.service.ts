import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AuditAction, AuditService } from '../audit/audit.service.js';
import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';
import {
  conflict,
  forbidden,
  invalidState,
  notFound,
} from '../common/error-codes.js';
import { slugify } from '../common/slug.js';
import { AppConfig } from '../config/app-config.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Membership, Workspace } from '../generated/prisma/client.js';
import type {
  CreateWorkspace,
  InviteMember,
  UpdateMember,
  UpdateWorkspace,
} from './workspaces.schemas.js';
import { WorkspacesRepository } from './workspaces.repository.js';

const INVITE_TTL_MS = 7 * 24 * 3600 * 1000;
const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

export const toWorkspaceResponse = (w: Workspace, role?: string) => ({
  id: w.id,
  name: w.name,
  slug: w.slug,
  type: w.type,
  role: role ?? null,
  createdAt: w.createdAt,
  updatedAt: w.updatedAt,
});

@Injectable()
export class WorkspacesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: WorkspacesRepository,
    private readonly audit: AuditService,
    private readonly config: AppConfig,
  ) {}

  async list(user: AuthUser) {
    const memberships = await this.repo.listForUser(user.id);
    return memberships.map((m) => toWorkspaceResponse(m.workspace, m.role));
  }

  async create(user: AuthUser, body: CreateWorkspace, requestId?: string) {
    const workspace = await this.prisma.$transaction(async (tx) => {
      const ws = await tx.workspace.create({
        data: {
          name: body.name,
          slug: slugify(body.name),
          type: 'TEAM',
          memberships: {
            create: {
              userId: user.id,
              role: 'OWNER',
              status: 'ACTIVE',
              joinedAt: new Date(),
            },
          },
        },
      });
      await this.audit.record(
        {
          workspaceId: ws.id,
          actorUserId: user.id,
          action: AuditAction.WORKSPACE_CREATED,
          entityType: 'workspace',
          entityId: ws.id,
          requestId,
        },
        tx,
      );
      return ws;
    });
    return toWorkspaceResponse(workspace, 'OWNER');
  }

  async get(membership: WorkspaceMembership) {
    const ws = await this.repo.findActive(membership.workspaceId);
    if (!ws) throw notFound();
    return toWorkspaceResponse(ws, membership.role);
  }

  async update(
    user: AuthUser,
    membership: WorkspaceMembership,
    body: UpdateWorkspace,
    requestId?: string,
  ) {
    const ws = await this.prisma.workspace.update({
      where: { id: membership.workspaceId },
      data: { name: body.name },
    });
    await this.audit.record({
      workspaceId: ws.id,
      actorUserId: user.id,
      action: AuditAction.WORKSPACE_UPDATED,
      entityType: 'workspace',
      entityId: ws.id,
      metadata: { fields: ['name'] },
      requestId,
    });
    return toWorkspaceResponse(ws, membership.role);
  }

  /**
   * Archives the workspace (it disappears for every member at once). Data removal is
   * the privacy deletion workflow's job, which follows the documented retention policy.
   */
  async remove(
    user: AuthUser,
    membership: WorkspaceMembership,
    requestId?: string,
  ) {
    const ws = await this.repo.findActive(membership.workspaceId);
    if (!ws) throw notFound();
    if (ws.type === 'PERSONAL')
      throw invalidState('A personal workspace cannot be deleted.');
    await this.prisma.workspace.update({
      where: { id: ws.id },
      data: { archivedAt: new Date() },
    });
    await this.audit.record({
      workspaceId: ws.id,
      actorUserId: user.id,
      action: AuditAction.WORKSPACE_DELETED,
      entityType: 'workspace',
      entityId: ws.id,
      requestId,
    });
  }

  async members(membership: WorkspaceMembership) {
    const rows = await this.repo.listMembers(membership.workspaceId);
    return rows.map((m) => ({
      id: m.id,
      userId: m.userId,
      email: m.user.email,
      name: m.user.name,
      avatarUrl: m.user.image,
      role: m.role,
      status: m.status,
      joinedAt: m.joinedAt,
    }));
  }

  /**
   * Creates a single-use invitation. Only its hash is stored; the token is returned
   * once so the inviter can share the link (no email provider is configured).
   */
  async invite(
    user: AuthUser,
    membership: WorkspaceMembership,
    body: InviteMember,
    requestId?: string,
  ) {
    const ws = await this.repo.findActive(membership.workspaceId);
    if (ws?.type === 'PERSONAL')
      throw invalidState('Members cannot be invited to a personal workspace.');
    const existing = await this.prisma.membership.findFirst({
      where: {
        workspaceId: membership.workspaceId,
        status: 'ACTIVE',
        user: { email: body.email },
      },
    });
    if (existing) throw conflict('This person is already a member.');
    const token = randomBytes(32).toString('base64url');
    // Re-inviting replaces the previous open invitation (its link stops working).
    await this.prisma.invitation.updateMany({
      where: {
        workspaceId: membership.workspaceId,
        email: body.email,
        acceptedAt: null,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
    const invitation = await this.prisma.invitation.create({
      data: {
        workspaceId: membership.workspaceId,
        email: body.email,
        role: body.role,
        tokenHash: hashToken(token),
        invitedByUserId: user.id,
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
      },
    });
    await this.audit.record({
      workspaceId: membership.workspaceId,
      actorUserId: user.id,
      action: AuditAction.MEMBER_INVITED,
      entityType: 'invitation',
      entityId: invitation.id,
      metadata: { role: body.role },
      requestId,
    });
    const webOrigin = this.config.get('WEB_ORIGIN')[0];
    return {
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      expiresAt: invitation.expiresAt,
      token,
      acceptUrl: `${webOrigin}/invitations/accept?token=${token}`,
    };
  }

  async acceptInvitation(user: AuthUser, token: string, requestId?: string) {
    const invitation = await this.prisma.invitation.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { workspace: true },
    });
    const valid =
      invitation &&
      !invitation.acceptedAt &&
      !invitation.revokedAt &&
      invitation.expiresAt > new Date() &&
      !invitation.workspace.archivedAt;
    // Same answer for every invalid case: an unknown token reveals nothing.
    if (!valid || invitation.email !== user.email.toLowerCase())
      throw notFound('Invitation not found or expired.');
    const membership = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.invitation.updateMany({
        where: { id: invitation.id, acceptedAt: null },
        data: { acceptedAt: new Date() },
      });
      if (claimed.count !== 1)
        throw notFound('Invitation not found or expired.');
      const m = await tx.membership.upsert({
        where: {
          workspaceId_userId: {
            workspaceId: invitation.workspaceId,
            userId: user.id,
          },
        },
        create: {
          workspaceId: invitation.workspaceId,
          userId: user.id,
          role: invitation.role,
          status: 'ACTIVE',
          joinedAt: new Date(),
        },
        update: {
          status: 'ACTIVE',
          role: invitation.role,
          joinedAt: new Date(),
        },
      });
      await this.audit.record(
        {
          workspaceId: invitation.workspaceId,
          actorUserId: user.id,
          action: AuditAction.MEMBER_JOINED,
          entityType: 'membership',
          entityId: m.id,
          requestId,
        },
        tx,
      );
      return m;
    });
    return toWorkspaceResponse(invitation.workspace, membership.role);
  }

  async updateMember(
    user: AuthUser,
    actor: WorkspaceMembership,
    membershipId: string,
    body: UpdateMember,
    requestId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const owners = await this.repo.lockOwners(tx, actor.workspaceId);
      const target = await this.repo.findMember(
        actor.workspaceId,
        membershipId,
        tx,
      );
      if (!target || target.status !== 'ACTIVE') throw notFound();
      this.assertCanManage(actor, target, body.role);
      if (
        target.role === 'OWNER' &&
        body.role !== 'OWNER' &&
        owners.length <= 1
      ) {
        throw invalidState('A workspace must keep at least one owner.');
      }
      const updated = await tx.membership.update({
        where: { id: target.id },
        data: { role: body.role },
      });
      await this.audit.record(
        {
          workspaceId: actor.workspaceId,
          actorUserId: user.id,
          action: AuditAction.MEMBER_ROLE_CHANGED,
          entityType: 'membership',
          entityId: target.id,
          metadata: { from: target.role, to: body.role },
          requestId,
        },
        tx,
      );
      return {
        id: updated.id,
        userId: updated.userId,
        role: updated.role,
        status: updated.status,
      };
    });
  }

  async removeMember(
    user: AuthUser,
    actor: WorkspaceMembership,
    membershipId: string,
    requestId?: string,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const owners = await this.repo.lockOwners(tx, actor.workspaceId);
      const target = await this.repo.findMember(
        actor.workspaceId,
        membershipId,
        tx,
      );
      if (!target || target.status !== 'ACTIVE') throw notFound();
      this.assertCanManage(actor, target);
      if (target.role === 'OWNER' && owners.length <= 1)
        throw invalidState('A workspace must keep at least one owner.');
      await tx.membership.delete({ where: { id: target.id } });
      await this.audit.record(
        {
          workspaceId: actor.workspaceId,
          actorUserId: user.id,
          action: AuditAction.MEMBER_REMOVED,
          entityType: 'membership',
          entityId: target.id,
          requestId,
        },
        tx,
      );
    });
  }

  async leave(user: AuthUser, actor: WorkspaceMembership, requestId?: string) {
    const ws = await this.repo.findActive(actor.workspaceId);
    if (ws?.type === 'PERSONAL')
      throw invalidState('You cannot leave your personal workspace.');
    await this.prisma.$transaction(async (tx) => {
      const owners = await this.repo.lockOwners(tx, actor.workspaceId);
      if (actor.role === 'OWNER' && owners.length <= 1)
        throw invalidState(
          'Transfer ownership before leaving: a workspace must keep at least one owner.',
        );
      await tx.membership.delete({ where: { id: actor.id } });
      await this.audit.record(
        {
          workspaceId: actor.workspaceId,
          actorUserId: user.id,
          action: AuditAction.MEMBER_LEFT,
          entityType: 'membership',
          entityId: actor.id,
          requestId,
        },
        tx,
      );
    });
  }

  /** Admins manage members and admins; only owners touch owners or grant ownership. */
  private assertCanManage(
    actor: WorkspaceMembership,
    target: Membership,
    newRole?: string,
  ) {
    if (actor.role === 'OWNER') return;
    if (target.role === 'OWNER' || newRole === 'OWNER')
      throw forbidden('Only an owner can change ownership.');
  }
}
