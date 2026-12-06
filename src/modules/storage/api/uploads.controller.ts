import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { type Actor, CurrentActor, Permission } from '../../../common/auth/index.js';
import { ForbiddenError } from '../../../common/errors/domain-error.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { StorageFacade } from '../storage.facade.js';
import {
  type CreateUploadBody,
  createUploadSchema,
  type FileResponse,
  fileSchema,
  type UploadTicket,
  uploadTicketSchema,
} from '../storage.contracts.js';

/**
 * Two-step upload: get a presigned URL, PUT the bytes straight to storage,
 * then call complete so the API verifies what arrived.
 */
@ApiTags('files')
@ApiBearerAuth()
@Controller('files')
export class UploadsController {
  constructor(private readonly storage: StorageFacade) {}

  @Post('uploads')
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @ApiZodResponse(201, uploadTicketSchema)
  create(
    @CurrentActor() actor: Actor,
    @Body({ schema: createUploadSchema }) body: CreateUploadBody,
  ): Promise<UploadTicket> {
    if (body.purpose === 'CMS_MEDIA' && !actor.permissions.has(Permission.CmsManage)) {
      throw new ForbiddenError('permission-required', 'You do not have permission to do this.', {
        missing: [Permission.CmsManage],
      });
    }
    return this.storage.createUpload(actor.userId, body);
  }

  @Post(':id/complete')
  @HttpCode(200)
  @ApiZodResponse(200, fileSchema)
  complete(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: z.uuid() }) id: string,
  ): Promise<FileResponse> {
    return this.storage.completeUpload(actor.userId, id);
  }
}
