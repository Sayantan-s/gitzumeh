import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import { PrismaService } from '../database/prisma.service.js';
import type { UpdateMe } from './users.schemas.js';

export interface MeResponse {
  id: string;
  email: string;
  emailVerified: boolean;
  name: string;
  displayName: string | null;
  avatarUrl: string | null;
  timezone: string;
}

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async me(user: AuthUser): Promise<MeResponse> {
    const profile = await this.prisma.userProfile.upsert({
      where: { id: user.id },
      create: { id: user.id, displayName: user.name },
      update: {},
    });
    return this.toResponse(user, profile);
  }

  async update(user: AuthUser, changes: UpdateMe): Promise<MeResponse> {
    const profile = await this.prisma.userProfile.upsert({
      where: { id: user.id },
      create: { id: user.id, displayName: user.name, ...changes },
      update: changes,
    });
    return this.toResponse(user, profile);
  }

  async timezoneOf(userId: string): Promise<string> {
    const profile = await this.prisma.userProfile.findUnique({
      where: { id: userId },
      select: { timezone: true },
    });
    return profile?.timezone ?? 'UTC';
  }

  private toResponse(
    user: AuthUser,
    profile: {
      displayName: string | null;
      avatarUrl: string | null;
      timezone: string;
    },
  ): MeResponse {
    return {
      id: user.id,
      email: user.email,
      emailVerified: user.emailVerified,
      name: user.name,
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
      timezone: profile.timezone,
    };
  }
}
