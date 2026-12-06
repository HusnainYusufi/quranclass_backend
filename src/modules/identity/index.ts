export { IDENTITY_PROVIDER, type IdentityProvider } from './application/identity-provider.js';
export {
  countrySchema,
  isoDate,
  type MeResponse,
  meSchema,
  pastDateSchema,
  phoneSchema,
} from './identity.contracts.js';
export {
  type ProfileLinks,
  type ProfileLinkSource,
  ProfileLinksRegistry,
} from './application/profile-links.js';
export { SMS_SENDER, type SmsSender } from './application/sms-sender.js';
export { IdentityFacade } from './identity.facade.js';
export { IdentityModule } from './identity.module.js';
export type { NewConsent } from './infrastructure/consent.repository.js';
export type { NewChild, ProfileUpdate, UserContact } from './infrastructure/user.repository.js';
