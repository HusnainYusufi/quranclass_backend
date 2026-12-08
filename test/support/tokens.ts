import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  type JWTVerifyGetKey,
  type CryptoKey,
  SignJWT,
} from 'jose';

const KEY_ID = 'e2e-signing-key';

export interface TokenClaims {
  readonly sub: string;
  readonly email: string;
  readonly name?: string;
  readonly emailVerified?: boolean;
  /** Extra or overriding claims, for example `{ aud: 'account' }` or `{ typ: 'Refresh' }`. */
  readonly extra?: Record<string, unknown>;
  /** Seconds from now. Negative values mint an expired token. */
  readonly expiresIn?: number;
}

/**
 * Stands in for Keycloak: a key pair made per test run, a local JWKS the API
 * verifies against, and access tokens shaped like Keycloak's.
 */
export class TokenIssuer {
  private constructor(
    readonly issuer: string,
    readonly audience: string,
    private readonly privateKey: CryptoKey,
    /** Same `kid` as the real key, different key material: signature must fail. */
    private readonly foreignKey: CryptoKey,
    readonly keySet: JWTVerifyGetKey,
  ) {}

  static async create(issuer: string, audience: string): Promise<TokenIssuer> {
    const [own, foreign] = await Promise.all([
      generateKeyPair('RS256', { extractable: true }),
      generateKeyPair('RS256', { extractable: true }),
    ]);
    const jwk = { ...(await exportJWK(own.publicKey)), kid: KEY_ID, alg: 'RS256', use: 'sig' };
    return new TokenIssuer(
      issuer,
      audience,
      own.privateKey,
      foreign.privateKey,
      createLocalJWKSet({ keys: [jwk] }),
    );
  }

  /** A valid access token for the API. */
  mint(claims: TokenClaims): Promise<string> {
    return this.sign(claims, this.privateKey);
  }

  /** A well-formed token signed by a key the API does not trust. */
  mintWithForeignKey(claims: TokenClaims): Promise<string> {
    return this.sign(claims, this.foreignKey);
  }

  private sign(claims: TokenClaims, key: CryptoKey): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const expiresIn = claims.expiresIn ?? 300;
    return new SignJWT({
      typ: 'Bearer',
      azp: 'quranclass-portal',
      email: claims.email,
      email_verified: claims.emailVerified ?? true,
      name: claims.name ?? claims.email,
      ...claims.extra,
    })
      .setProtectedHeader({ alg: 'RS256', kid: KEY_ID, typ: 'JWT' })
      .setSubject(claims.sub)
      .setIssuer((claims.extra?.['iss'] as string | undefined) ?? this.issuer)
      .setAudience((claims.extra?.['aud'] as string | undefined) ?? this.audience)
      .setIssuedAt(Math.min(now, now + expiresIn - 60))
      .setExpirationTime(now + expiresIn)
      .sign(key);
  }
}
