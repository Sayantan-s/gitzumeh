import { SetMetadata } from '@nestjs/common';

/**
 * The metadata key `@nestjs/authorization` reads to recognize public routes (the
 * same registry symbol `@nestjs/authentication` writes), so one decorator opens a
 * route for both our session guard and the authorization guard.
 */
export const PUBLIC_ROUTE = Symbol.for('@nestjs/authentication:public');

export const Public = () => SetMetadata(PUBLIC_ROUTE, true);
