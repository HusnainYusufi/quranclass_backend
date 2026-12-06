import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  Permission,
  Public,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { PackagesUseCases } from '../application/packages.use-cases.js';
import {
  type CreatePackageBody,
  createPackageSchema,
  type PackageResponse,
  packageSchema,
  type UpdatePackageBody,
  updatePackageSchema,
} from '../catalog.contracts.js';

/** Bookable package templates (PRD §8). */
@ApiTags('packages')
@Public()
@Controller('packages')
export class PackagesController {
  constructor(private readonly packages: PackagesUseCases) {}

  @Get()
  @ApiZodResponse(200, z.array(packageSchema))
  list(): Promise<PackageResponse[]> {
    return this.packages.listActive();
  }
}

@ApiTags('admin: packages')
@ApiBearerAuth()
@RequirePermissions(Permission.CatalogManage)
@Controller('admin/packages')
export class AdminPackagesController {
  constructor(private readonly packages: PackagesUseCases) {}

  @Get()
  @ApiZodResponse(200, z.array(packageSchema))
  list(): Promise<PackageResponse[]> {
    return this.packages.listAll();
  }

  @Post()
  @ApiZodResponse(201, packageSchema)
  create(
    @CurrentActor() actor: Actor,
    @Body({ schema: createPackageSchema }) body: CreatePackageBody,
  ): Promise<PackageResponse> {
    return this.packages.create(actor, body);
  }

  @Patch(':id')
  @ApiZodResponse(200, packageSchema)
  update(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: z.uuid() }) packageId: string,
    @Body({ schema: updatePackageSchema }) body: UpdatePackageBody,
  ): Promise<PackageResponse> {
    return this.packages.update(actor, packageId, body);
  }
}
