import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { WorkspaceMembership } from '../auth/auth.types.js';
import { CurrentMembership } from '../auth/current-user.decorator.js';
import { idSchema } from '../common/schemas.js';
import { WorkspaceMember } from '../tenancy/workspace.policy.js';
import {
  createCompanySchema,
  mapAccountSchema,
  mapRepositorySchema,
  updateCompanySchema,
  type CreateCompany,
  type MapAccount,
  type MapRepository,
  type UpdateCompany,
} from './companies.schemas.js';
import { CompaniesService } from './companies.service.js';

const id = { schema: idSchema };

@ApiTags('companies')
@Controller('workspaces/:workspaceId/companies')
@WorkspaceMember()
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  @Get()
  list(@CurrentMembership() m: WorkspaceMembership) {
    return this.companies.list(m);
  }

  @Post()
  create(
    @CurrentMembership() m: WorkspaceMembership,
    @Body({ schema: createCompanySchema }) body: CreateCompany,
  ) {
    return this.companies.create(m, body);
  }

  @Get(':companyId')
  get(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('companyId', id) companyId: string,
  ) {
    return this.companies.get(m, companyId);
  }

  @Patch(':companyId')
  update(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('companyId', id) companyId: string,
    @Body({ schema: updateCompanySchema }) body: UpdateCompany,
  ) {
    return this.companies.update(m, companyId, body);
  }

  @Delete(':companyId')
  @HttpCode(204)
  async remove(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('companyId', id) companyId: string,
  ) {
    await this.companies.remove(m, companyId);
  }

  @Get(':companyId/github-accounts')
  accounts(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('companyId', id) companyId: string,
  ) {
    return this.companies.listAccounts(m, companyId);
  }

  @Post(':companyId/github-accounts')
  mapAccount(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('companyId', id) companyId: string,
    @Body({ schema: mapAccountSchema }) body: MapAccount,
  ) {
    return this.companies.mapAccount(m, companyId, body);
  }

  @Delete(':companyId/github-accounts/:mappingId')
  @HttpCode(204)
  async unmapAccount(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('companyId', id) companyId: string,
    @Param('mappingId', id) mappingId: string,
  ) {
    await this.companies.unmapAccount(m, companyId, mappingId);
  }

  @Get(':companyId/repositories')
  repositories(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('companyId', id) companyId: string,
  ) {
    return this.companies.listRepositories(m, companyId);
  }

  @Post(':companyId/repositories')
  mapRepository(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('companyId', id) companyId: string,
    @Body({ schema: mapRepositorySchema }) body: MapRepository,
  ) {
    return this.companies.mapRepository(m, companyId, body);
  }

  @Delete(':companyId/repositories/:mappingId')
  @HttpCode(204)
  async unmapRepository(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('companyId', id) companyId: string,
    @Param('mappingId', id) mappingId: string,
  ) {
    await this.companies.unmapRepository(m, companyId, mappingId);
  }
}
