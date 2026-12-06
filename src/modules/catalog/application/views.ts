import type { Package } from '../../../generated/prisma/client.js';
import type { PackageView } from '../catalog.facade.js';
import type { PackageResponse } from '../catalog.contracts.js';

export function toPackageView(pkg: Package): PackageView {
  return {
    id: pkg.id,
    key: pkg.key,
    name: pkg.name,
    nameUr: pkg.nameUr,
    description: pkg.description,
    descriptionUr: pkg.descriptionUr,
    type: pkg.type,
    sessionsPerWeek: pkg.sessionsPerWeek,
    durationMinutes: pkg.durationMinutes,
    sessionCount: pkg.sessionCount,
    fixedPriceMinor: pkg.fixedPriceMinor,
    active: pkg.active,
  };
}

export function toPackageResponse(pkg: Package): PackageResponse {
  return { ...toPackageView(pkg), sortOrder: pkg.sortOrder };
}
