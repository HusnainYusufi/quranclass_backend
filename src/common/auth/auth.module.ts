import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createRemoteJWKSet } from 'jose';
import { type Env, keycloakIssuer } from '../../config/env.js';
import { AccessTokenVerifier, JWT_KEY_SET } from './access-token.verifier.js';

@Module({
  providers: [
    AccessTokenVerifier,
    {
      provide: JWT_KEY_SET,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const issuer = keycloakIssuer({
          KEYCLOAK_URL: config.get('KEYCLOAK_URL', { infer: true }),
          KEYCLOAK_REALM: config.get('KEYCLOAK_REALM', { infer: true }),
        });
        // Keys are cached and refetched when Keycloak rotates them.
        return createRemoteJWKSet(new URL(`${issuer}/protocol/openid-connect/certs`), {
          timeoutDuration: 5_000,
          cooldownDuration: 30_000,
          cacheMaxAge: 10 * 60_000,
        });
      },
    },
  ],
  exports: [AccessTokenVerifier],
})
export class AuthModule {}
