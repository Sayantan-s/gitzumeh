import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { WorkspaceAccessGuard } from './workspace-access.guard.js';
import { WorkspacePolicy } from './workspace.policy.js';

/** Imported after AuthModule and before AuthorizationModule: global guards run in module order. */
@Module({
  providers: [
    WorkspacePolicy,
    WorkspaceAccessGuard,
    { provide: APP_GUARD, useExisting: WorkspaceAccessGuard },
  ],
  exports: [WorkspacePolicy],
})
export class TenancyModule {}
