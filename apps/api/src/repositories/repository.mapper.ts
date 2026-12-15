import { bigintToString } from '../common/json.js';
import type { Repository } from '../generated/prisma/client.js';

export function toRepositoryResponse(r: Repository) {
  return {
    id: r.id,
    githubRepositoryId: bigintToString(r.githubRepositoryId),
    ownerLogin: r.ownerLogin,
    name: r.name,
    fullName: r.fullName,
    description: r.description,
    isPrivate: r.isPrivate,
    isFork: r.isFork,
    isArchived: r.isArchived,
    defaultBranch: r.defaultBranch,
    htmlUrl: r.htmlUrl,
    isSelected: r.isSelected,
    aiAnalysisEnabled: r.aiAnalysisEnabled,
    lastSyncedAt: r.lastSyncedAt,
    pushedAt: r.pushedAtGithub,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}
