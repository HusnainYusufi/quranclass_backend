import { Injectable, Logger } from '@nestjs/common';
import { InvalidInputError, NotFoundError } from '../../common/errors/domain-error.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../audit/index.js';
import {
  FEATURE_FLAGS,
  type FeatureFlagKey,
  isFeatureFlagKey,
  isSettingKey,
  SETTING_KEYS,
  SETTINGS,
  type SettingKey,
  type SettingValue,
} from './domain/setting-definitions.js';

/** How long a value read from the database is reused by this process. */
const CACHE_TTL_MS = 15_000;

export interface SettingView {
  readonly key: SettingKey;
  readonly value: unknown;
  readonly defaultValue: unknown;
  readonly isDefault: boolean;
  readonly description: string;
}

export interface FeatureFlagView {
  readonly key: FeatureFlagKey;
  readonly enabled: boolean;
  readonly isDefault: boolean;
  readonly description: string;
}

/** Typed access to system settings and feature flags (PRD §40). */
@Injectable()
export class SettingsFacade {
  private readonly logger = new Logger(SettingsFacade.name);
  private cache: {
    expiresAt: number;
    settings: Map<string, unknown>;
    flags: Map<string, boolean>;
  } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditFacade,
  ) {}

  async get<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
    const stored = (await this.load()).settings.get(key);
    if (stored === undefined) {
      return SETTINGS[key].defaultValue as SettingValue<K>;
    }
    const parsed = SETTINGS[key].schema.safeParse(stored);
    if (!parsed.success) {
      // A stored value that no longer fits the schema must not break the app.
      this.logger.error({ key }, 'Stored setting is invalid; using the default');
      return SETTINGS[key].defaultValue as SettingValue<K>;
    }
    return parsed.data as SettingValue<K>;
  }

  async isEnabled(flag: FeatureFlagKey): Promise<boolean> {
    return (await this.load()).flags.get(flag) ?? FEATURE_FLAGS[flag].defaultValue;
  }

  async listSettings(): Promise<SettingView[]> {
    const { settings } = await this.load();
    return Promise.all(
      SETTING_KEYS.map(async (key) => ({
        key,
        value: await this.get(key),
        defaultValue: SETTINGS[key].defaultValue,
        isDefault: !settings.has(key),
        description: SETTINGS[key].description,
      })),
    );
  }

  async listFlags(): Promise<FeatureFlagView[]> {
    const { flags } = await this.load();
    return (Object.keys(FEATURE_FLAGS) as FeatureFlagKey[]).map((key) => ({
      key,
      enabled: flags.get(key) ?? FEATURE_FLAGS[key].defaultValue,
      isDefault: !flags.has(key),
      description: FEATURE_FLAGS[key].description,
    }));
  }

  async setSetting(key: string, value: unknown, actorId: string): Promise<SettingView> {
    if (!isSettingKey(key)) {
      throw new NotFoundError('setting-not-found', `There is no setting "${key}".`);
    }
    const parsed = SETTINGS[key].schema.safeParse(value);
    if (!parsed.success) {
      throw new InvalidInputError('setting-invalid', 'The value does not fit this setting.', {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }
    const json = parsed.data as Prisma.InputJsonValue;
    const previous = await this.get(key);
    await this.prisma.$transaction(async (tx) => {
      await tx.systemSetting.upsert({
        where: { key },
        create: { key, value: json, updatedById: actorId },
        update: { value: json, updatedById: actorId },
      });
      await this.audit.record(
        {
          actorId,
          action: 'setting.changed',
          entityType: 'setting',
          entityId: key,
          metadata: { from: previous as Prisma.InputJsonValue, to: json },
        },
        tx,
      );
    });
    this.cache = null;
    const views = await this.listSettings();
    return views.find((view) => view.key === key) as SettingView;
  }

  async setFlag(key: string, enabled: boolean, actorId: string): Promise<FeatureFlagView> {
    if (!isFeatureFlagKey(key)) {
      throw new NotFoundError('feature-flag-not-found', `There is no feature flag "${key}".`);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.featureFlag.upsert({
        where: { key },
        create: { key, enabled, updatedById: actorId },
        update: { enabled, updatedById: actorId },
      });
      await this.audit.record(
        {
          actorId,
          action: 'feature_flag.changed',
          entityType: 'feature_flag',
          entityId: key,
          metadata: { enabled },
        },
        tx,
      );
    });
    this.cache = null;
    const views = await this.listFlags();
    return views.find((view) => view.key === key) as FeatureFlagView;
  }

  private async load(): Promise<NonNullable<SettingsFacade['cache']>> {
    if (this.cache && this.cache.expiresAt > Date.now()) {
      return this.cache;
    }
    const [settings, flags] = await Promise.all([
      this.prisma.systemSetting.findMany({ select: { key: true, value: true } }),
      this.prisma.featureFlag.findMany({ select: { key: true, enabled: true } }),
    ]);
    this.cache = {
      expiresAt: Date.now() + CACHE_TTL_MS,
      settings: new Map(settings.map((row) => [row.key, row.value])),
      flags: new Map(flags.map((row) => [row.key, row.enabled])),
    };
    return this.cache;
  }
}
