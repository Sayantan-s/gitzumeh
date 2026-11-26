import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';
import { WorkspacePolicy } from './workspace.policy.js';

const user: AuthUser = {
  id: 'u1',
  email: 'a@x.io',
  name: 'A',
  emailVerified: true,
};
const m = (
  role: WorkspaceMembership['role'],
  userId = 'u1',
): WorkspaceMembership => ({ id: 'm1', workspaceId: 'w1', userId, role });

describe('WorkspacePolicy', () => {
  const policy = new WorkspacePolicy();

  it('denies guests and callers without a membership', () => {
    expect(policy.member(null, m('OWNER'))).toBe(false);
    expect(policy.member(user, undefined)).toBe(false);
  });

  it('denies a membership that belongs to someone else', () => {
    expect(policy.member(user, m('OWNER', 'u2'))).toBe(false);
  });

  it.each([
    ['MEMBER', true, false, false],
    ['ADMIN', true, true, false],
    ['OWNER', true, true, true],
  ] as const)('%s: member=%s manage=%s own=%s', (role, member, manage, own) => {
    expect(policy.member(user, m(role))).toBe(member);
    expect(policy.manage(user, m(role))).toBe(manage);
    expect(policy.own(user, m(role))).toBe(own);
  });
});
