import { Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { AuthorizationModule } from '@nestjs/authorization';
import { AuthModule } from './auth/auth.module.js';
import { EnvelopeInterceptor } from './common/envelope.interceptor.js';
import { HttpErrorFilter } from './common/http-error.filter.js';
import { CoreModule } from './core.module.js';
import { FEATURE_MODULES } from './features.js';
import { HealthModule } from './health/health.module.js';
import { ObserveModule, observeOptions } from './observe.js';
import { PlatformModule } from './platform/platform.module.js';
import { TenancyModule } from './tenancy/tenancy.module.js';

/**
 * Global guard order follows module import order:
 * SessionGuard (AuthModule) → WorkspaceAccessGuard (TenancyModule) →
 * AuthorizationGuard (AuthorizationModule) → ThrottlerGuard (PlatformModule).
 */
@Module({
  imports: [
    ObserveModule.forRoot(observeOptions('devtrack-api')),
    CoreModule,
    AuthModule,
    TenancyModule,
    AuthorizationModule.forRoot(),
    PlatformModule,
    HealthModule,
    ...FEATURE_MODULES,
  ],
  providers: [
    { provide: APP_FILTER, useClass: HttpErrorFilter },
    { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor },
  ],
})
export class AppModule {}
