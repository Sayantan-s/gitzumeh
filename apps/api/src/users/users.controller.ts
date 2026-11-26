import { Body, Controller, Get, Patch } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { updateMeSchema, type UpdateMe } from './users.schemas.js';
import { UsersService } from './users.service.js';

@ApiTags('me')
@Controller('me')
@Can.Anyone() // any signed-in user; it only touches the caller's own profile
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  me(@CurrentUser() user: AuthUser) {
    return this.users.me(user);
  }

  @Patch()
  update(
    @CurrentUser() user: AuthUser,
    @Body({ schema: updateMeSchema }) body: UpdateMe,
  ) {
    return this.users.update(user, body);
  }
}
