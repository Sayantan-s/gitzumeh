import { Controller, Get, Query, Req, Res } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { Public } from '../auth/public.decorator.js';
import { RawResponse } from '../common/raw-response.decorator.js';
import { GitHubConnectService } from './github-connect.service.js';
import {
  callbackQuerySchema,
  connectQuerySchema,
  type CallbackQuery,
  type ConnectQuery,
} from './github.schemas.js';

/** Browser redirect flow, not a JSON API (api-contracts.md §5). */
@ApiTags('github')
@RawResponse()
@Controller('github')
export class GitHubConnectController {
  constructor(private readonly connect: GitHubConnectService) {}

  @Get('connect')
  @Can.Anyone() // the service checks membership of the requested workspace
  async start(
    @CurrentUser() user: AuthUser,
    @Query({ schema: connectQuerySchema }) query: ConnectQuery,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const url = await this.connect.start(user, req.authSession!, query);
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, url);
  }

  /**
   * Public so a failure can redirect back to the app instead of answering JSON; the
   * service still requires the session that started the flow (SameSite=Lax cookies
   * are sent on this top-level GET navigation).
   */
  @Get('callback')
  @Public()
  async callback(
    @Query({ schema: callbackQuerySchema }) query: CallbackQuery,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const outcome = await this.connect.complete(
      req.user,
      req.authSession,
      query,
      req.requestId,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, this.connect.redirectUrl(outcome));
  }
}
