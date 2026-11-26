import { bigintToString } from '../common/json.js';
import type { GitHubAccount } from '../generated/prisma/client.js';

/** Never exposes ciphertext, key versions or token metadata beyond expiry state. */
export function toGitHubAccountResponse(a: GitHubAccount) {
  return {
    id: a.id,
    githubUserId: bigintToString(a.githubUserId),
    login: a.login,
    name: a.name,
    avatarUrl: a.avatarUrl,
    status: a.status,
    connectedAt: a.connectedAt,
    lastValidatedAt: a.lastValidatedAt,
    disconnectedAt: a.disconnectedAt,
    connectedByUserId: a.connectedByUserId,
  };
}
