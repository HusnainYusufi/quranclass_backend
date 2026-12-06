import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { errors, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import { type Env, keycloakIssuer } from '../../config/env.js';
import { UnavailableError } from '../errors/domain-error.js';
import type { Principal } from './principal.js';

/** Injection token for the key set that verifies token signatures. */
export const JWT_KEY_SET = Symbol('JWT_KEY_SET');

/** The token is missing, malformed, expired, or not meant for this API. */
export class InvalidTokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidTokenError';
  }
}

interface KeycloakAccessTokenClaims extends JWTPayload {
  typ?: unknown;
  email?: unknown;
  name?: unknown;
  given_name?: unknown;
  family_name?: unknown;
  preferred_username?: unknown;
  email_verified?: unknown;
  acr?: unknown;
  /** Authentication methods used, for example ["pwd", "otp"] (RFC 8176). */
  amr?: unknown;
}

/** Verifies Keycloak access tokens: signature, issuer, audience, expiry and type. */
@Injectable()
export class AccessTokenVerifier {
  private readonly issuer: string;
  private readonly audience: string;
  private readonly mfaAcrValues: ReadonlySet<string>;

  constructor(
    @Inject(JWT_KEY_SET) private readonly keySet: JWTVerifyGetKey,
    config: ConfigService<Env, true>,
  ) {
    this.issuer = keycloakIssuer({
      KEYCLOAK_URL: config.get('KEYCLOAK_URL', { infer: true }),
      KEYCLOAK_REALM: config.get('KEYCLOAK_REALM', { infer: true }),
    });
    this.audience = config.get('KEYCLOAK_AUDIENCE', { infer: true });
    this.mfaAcrValues = new Set(config.get('STAFF_MFA_ACR_VALUES', { infer: true }));
  }

  /**
   * @throws InvalidTokenError when the token must be rejected (401).
   * @throws UnavailableError when the signing keys cannot be fetched (503).
   */
  async verify(token: string): Promise<Principal> {
    let claims: KeycloakAccessTokenClaims;
    try {
      const result = await jwtVerify<KeycloakAccessTokenClaims>(token, this.keySet, {
        issuer: this.issuer,
        audience: this.audience,
        algorithms: ['RS256'],
        clockTolerance: 30,
      });
      claims = result.payload;
    } catch (error) {
      throw classify(error);
    }

    // Keycloak marks access tokens "Bearer"; ID and refresh tokens are refused.
    if (claims.typ !== 'Bearer') {
      throw new InvalidTokenError('Not an access token.');
    }
    if (typeof claims.sub !== 'string' || claims.sub.length === 0) {
      throw new InvalidTokenError('The token has no subject.');
    }

    return {
      keycloakId: claims.sub,
      email: typeof claims.email === 'string' ? claims.email.toLowerCase() : null,
      emailVerified: claims.email_verified === true,
      fullName: fullNameOf(claims),
      mfa: usedSecondFactor(claims, this.mfaAcrValues),
    };
  }
}

function classify(error: unknown): Error {
  const keysUnreachable =
    !(error instanceof errors.JOSEError) || error instanceof errors.JWKSTimeout;
  return keysUnreachable
    ? new UnavailableError(
        'identity-provider-unavailable',
        'Signing keys could not be fetched from the identity provider.',
      )
    : new InvalidTokenError(error.message);
}

function fullNameOf(claims: KeycloakAccessTokenClaims): string {
  const candidates = [
    claims.name,
    [claims.given_name, claims.family_name].filter((part) => typeof part === 'string').join(' '),
    claims.preferred_username,
    claims.email,
  ];
  const name = candidates.find(
    (candidate): candidate is string => typeof candidate === 'string' && candidate.trim() !== '',
  );
  return name?.trim() ?? 'Unnamed';
}

/** Second-factor methods in an `amr` claim (RFC 8176). */
const SECOND_FACTORS: ReadonlySet<string> = new Set(['otp', 'mfa', 'hwk', 'swk', 'sms']);

/**
 * True when the login used a second factor: an `acr` value configured as
 * MFA (Keycloak step-up levels), or an `amr` entry such as "otp" (Keycloak's
 * AMR mapper, set on the staff OTP flow).
 */
function usedSecondFactor(claims: { acr?: unknown; amr?: unknown }, mfaAcr: ReadonlySet<string>) {
  if (typeof claims.acr === 'string' && mfaAcr.has(claims.acr)) {
    return true;
  }
  return (
    Array.isArray(claims.amr) &&
    claims.amr.some((m) => typeof m === 'string' && SECOND_FACTORS.has(m))
  );
}
