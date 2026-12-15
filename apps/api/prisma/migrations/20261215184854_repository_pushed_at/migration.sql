-- AlterTable
ALTER TABLE "Repository" ADD COLUMN     "pushedAtGithub" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Repository_workspaceId_isFork_isArchived_pushedAtGithub_idx" ON "Repository"("workspaceId", "isFork", "isArchived", "pushedAtGithub");
