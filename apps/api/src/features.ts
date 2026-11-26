import { AchievementsModule } from './achievements/achievements.module.js';
import { ActivityModule } from './activity/activity.module.js';
import { JournalModule } from './journal/journal.module.js';
import { PrivacyModule } from './privacy/privacy.module.js';
import { ResumeModule } from './resume/resume.module.js';
import { UsageModule } from './usage/usage.module.js';
import { CompaniesModule } from './companies/companies.module.js';
import { ConsentModule } from './consent/consent.module.js';
import { GitHubModule } from './github/github.module.js';
import { PullRequestsModule } from './pull-requests/pull-requests.module.js';
import { RepositoriesModule } from './repositories/repositories.module.js';
import { SyncModule } from './sync/sync.module.js';
import { UsersModule } from './users/users.module.js';
import { WebhooksModule } from './webhooks/webhooks.module.js';
import { WorkspacesModule } from './workspaces/workspaces.module.js';

/** HTTP feature modules, in one list so AppModule stays a composition root. */
export const FEATURE_MODULES = [
  UsersModule,
  WorkspacesModule,
  CompaniesModule,
  GitHubModule,
  RepositoriesModule,
  SyncModule,
  WebhooksModule,
  PullRequestsModule,
  ActivityModule,
  ConsentModule,
  AchievementsModule,
  JournalModule,
  ResumeModule,
  PrivacyModule,
  UsageModule,
];
