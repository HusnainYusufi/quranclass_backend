import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  Permission,
  RequireAnyPermission,
  RequirePermissions,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import type { Page } from '../../../common/http/pagination.js';
import type { PreferredLanguage } from '../../../generated/prisma/client.js';
import { AdminNotificationsUseCases } from '../application/admin-notifications.use-cases.js';
import { IntegrationsUseCases } from '../application/integrations.use-cases.js';
import {
  type BulkResultView,
  bulkResultSchema,
  type DeliveryDetailView,
  deliveryDetailSchema,
  deliveryPageSchema,
  type DeliveryQuery,
  deliveryQuerySchema,
  type DeliveryView,
  type IntegrationListView,
  integrationListSchema,
  type IntegrationTestBody,
  integrationTestResultSchema,
  type IntegrationTestResultView,
  integrationTestSchema,
  localeParam,
  type PreviewTemplateBody,
  previewTemplateSchema,
  type ResendManyBody,
  resendManySchema,
  type SaveTemplateBody,
  saveTemplateSchema,
  type TemplateDetailView,
  templateDetailSchema,
  templateKeyParam,
  templateListSchema,
  type TemplatePreviewView,
  templatePreviewSchema,
  type TemplateSummaryView,
} from '../notifications-admin.contracts.js';

const id = z.uuid();

/**
 * Notification templates and delivery history (PRD §18 "Notifications /
 * templates / history", §19). Reading needs settings, audit or support
 * rights; changing text needs settings.manage.
 */
@ApiTags('admin: notifications')
@ApiBearerAuth()
@RequireAnyPermission(Permission.SettingsManage, Permission.AuditRead, Permission.SupportHandle)
@Controller('admin/notifications')
export class AdminNotificationsController {
  constructor(private readonly notifications: AdminNotificationsUseCases) {}

  @Get('templates')
  @ApiZodResponse(200, templateListSchema)
  async templates(): Promise<{ items: TemplateSummaryView[] }> {
    return { items: await this.notifications.listTemplates() };
  }

  @Get('templates/:key')
  @ApiZodResponse(200, templateDetailSchema)
  template(@Param('key', { schema: templateKeyParam }) key: string): Promise<TemplateDetailView> {
    return this.notifications.getTemplate(key);
  }

  /** Saves new text for one language as a new version. */
  @Put('templates/:key/:locale')
  @RequirePermissions(Permission.SettingsManage)
  @ApiZodResponse(200, templateDetailSchema)
  save(
    @CurrentActor() actor: Actor,
    @Param('key', { schema: templateKeyParam }) key: string,
    @Param('locale', { schema: localeParam }) locale: PreferredLanguage,
    @Body({ schema: saveTemplateSchema }) body: SaveTemplateBody,
  ): Promise<TemplateDetailView> {
    return this.notifications.saveTemplate(actor, key, locale, body);
  }

  /** Returns one language to the built-in text (recorded as a version). */
  @Delete('templates/:key/:locale')
  @RequirePermissions(Permission.SettingsManage)
  @ApiZodResponse(200, templateDetailSchema)
  reset(
    @CurrentActor() actor: Actor,
    @Param('key', { schema: templateKeyParam }) key: string,
    @Param('locale', { schema: localeParam }) locale: PreferredLanguage,
  ): Promise<TemplateDetailView> {
    return this.notifications.resetTemplate(actor, key, locale);
  }

  /** Renders unsaved text with example data. */
  @Post('templates/:key/preview')
  @HttpCode(200)
  @ApiZodResponse(200, templatePreviewSchema)
  preview(
    @Param('key', { schema: templateKeyParam }) key: string,
    @Body({ schema: previewTemplateSchema }) body: PreviewTemplateBody,
  ): Promise<TemplatePreviewView> {
    return this.notifications.previewTemplate(key, body);
  }

  @Get('deliveries')
  @ApiZodResponse(200, deliveryPageSchema)
  deliveries(
    @Query({ schema: deliveryQuerySchema }) query: DeliveryQuery,
  ): Promise<Page<DeliveryView>> {
    return this.notifications.listDeliveries(query);
  }

  /** The filtered log as CSV (up to 5,000 rows). */
  @Get('deliveries.csv')
  @ApiProduces('text/csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="deliveries.csv"')
  exportCsv(
    @CurrentActor() actor: Actor,
    @Query({ schema: deliveryQuerySchema }) query: DeliveryQuery,
  ): Promise<string> {
    return this.notifications.exportDeliveries(actor, query);
  }

  @Get('deliveries/:id')
  @ApiZodResponse(200, deliveryDetailSchema)
  delivery(@Param('id', { schema: id }) deliveryId: string): Promise<DeliveryDetailView> {
    return this.notifications.getDelivery(deliveryId);
  }

  @Post('deliveries/:id/resend')
  @HttpCode(200)
  @RequireAnyPermission(Permission.SettingsManage, Permission.SupportHandle)
  @ApiZodResponse(200, deliveryDetailSchema)
  resend(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) deliveryId: string,
  ): Promise<DeliveryDetailView> {
    return this.notifications.resend(actor, deliveryId);
  }

  /** Sends several failed or skipped deliveries again; one result per ID. */
  @Post('deliveries/resend')
  @HttpCode(200)
  @RequireAnyPermission(Permission.SettingsManage, Permission.SupportHandle)
  @ApiZodResponse(200, bulkResultSchema)
  resendMany(
    @CurrentActor() actor: Actor,
    @Body({ schema: resendManySchema }) body: ResendManyBody,
  ): Promise<BulkResultView> {
    return this.notifications.resendMany(actor, body.ids);
  }
}

/** Provider health and test sends (PRD §18 integrations). */
@ApiTags('admin: integrations')
@ApiBearerAuth()
@RequirePermissions(Permission.SettingsManage)
@Controller('admin/integrations')
export class AdminIntegrationsController {
  constructor(private readonly integrations: IntegrationsUseCases) {}

  @Get()
  @ApiZodResponse(200, integrationListSchema)
  list(): Promise<IntegrationListView> {
    return this.integrations.list();
  }

  /** Sends a test message to the signed-in staff member's own email, phone or browsers. */
  @Post('test')
  @HttpCode(200)
  @ApiZodResponse(200, integrationTestResultSchema)
  test(
    @CurrentActor() actor: Actor,
    @Body({ schema: integrationTestSchema }) body: IntegrationTestBody,
  ): Promise<IntegrationTestResultView> {
    return this.integrations.test(actor, body);
  }
}
