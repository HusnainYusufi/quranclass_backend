import { Injectable } from '@nestjs/common';
import { InvalidInputError, NotFoundError } from '../../common/errors/domain-error.js';
import type { BookingType } from '../../generated/prisma/client.js';
import { SettingsFacade } from '../settings/index.js';
import { toPackageView } from './application/views.js';
import {
  type PriceQuote,
  type PricingPolicy,
  quotePackage,
  type TeacherRates,
} from './domain/pricing.js';
import { PackageRepository } from './infrastructure/package.repository.js';

export interface PackageView {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly nameUr: string | null;
  readonly description: string | null;
  readonly descriptionUr: string | null;
  readonly type: BookingType;
  readonly sessionsPerWeek: number;
  readonly durationMinutes: number;
  readonly sessionCount: number;
  readonly fixedPriceMinor: number | null;
  readonly active: boolean;
}

export type { PriceQuote, TeacherRates } from './domain/pricing.js';

/** The catalog module's API: bookable package templates (PRD §8). */
@Injectable()
export class CatalogFacade {
  constructor(
    private readonly packages: PackageRepository,
    private readonly settings: SettingsFacade,
  ) {}

  /** An active package; throws NotFoundError('package-not-found') otherwise. */
  async getActivePackage(packageId: string): Promise<PackageView> {
    const pkg = await this.packages.findById(packageId);
    if (!pkg || !pkg.active) {
      throw new NotFoundError('package-not-found', 'The package does not exist.');
    }
    return toPackageView(pkg);
  }

  /** Any package by ID, active or not. */
  async findPackage(packageId: string): Promise<PackageView | null> {
    const pkg = await this.packages.findById(packageId);
    return pkg ? toPackageView(pkg) : null;
  }

  async findPackages(packageIds: readonly string[]): Promise<ReadonlyMap<string, PackageView>> {
    const rows = await this.packages.findByIds(packageIds);
    return new Map(rows.map((row) => [row.id, toPackageView(row)]));
  }

  async listActivePackages(): Promise<PackageView[]> {
    return (await this.packages.list({ active: true })).map(toPackageView);
  }

  /**
   * Price of a package with an Ustad's rates and the current settings.
   * Throws InvalidInputError('rate-not-offered') when the Ustad has no rate for it.
   */
  async quote(pkg: PackageView, rates: TeacherRates): Promise<PriceQuote> {
    const result = quotePackage(pkg, rates, await this.policy());
    if (!result.ok) {
      throw new InvalidInputError(
        result.reason,
        result.reason === 'rate-not-offered'
          ? 'This Ustad does not offer this kind of package.'
          : 'This package has no price yet.',
      );
    }
    return result.quote;
  }

  private async policy(): Promise<PricingPolicy> {
    const [trialPriceMinor, trialDurationMinutes, baseSpw, baseDuration, periodWeeks] =
      await Promise.all([
        this.settings.get('trial.priceMinor'),
        this.settings.get('trial.durationMinutes'),
        this.settings.get('booking.monthlyBaseSessionsPerWeek'),
        this.settings.get('booking.monthlyBaseDurationMinutes'),
        this.settings.get('booking.periodWeeks'),
      ]);
    return {
      trialPriceMinor,
      trialDurationMinutes,
      monthlyBaseSessionsPerWeek: baseSpw,
      monthlyBaseDurationMinutes: baseDuration,
      periodWeeks,
    };
  }
}
