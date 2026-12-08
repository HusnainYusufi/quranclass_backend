# Portal security headers

The portal sets its own response headers. nginx adds HSTS at the edge, hides `X-Powered-By`, and does not change the others.

## Content-Security-Policy

The policy is built per request in the portal's `src/proxy.ts` from `src/lib/security/csp.ts`. It reads the portal's runtime environment, so one image serves staging and production.

| Directive | Allows | Why |
|---|---|---|
| `default-src` | `'self'` | Everything not listed below |
| `script-src` | `'self' 'unsafe-inline'` (plus `'unsafe-eval'` in development only) | Next.js inline bootstrap scripts. Pages are prerendered (`cacheComponents`), and per-request nonces would force every page to render dynamically. No third-party scripts are allowed |
| `style-src` | `'self' 'unsafe-inline'` | Inline styles from React and animation libraries |
| `img-src`, `media-src` | `'self' data: blob:` plus the API and storage origins | Ustad photos and intro videos (the API redirects to signed storage URLs), uploaded media, local previews |
| `connect-src` | `'self'`, storage, LiveKit (`wss://` and `https://`), Sentry | Signed uploads (`PUT`), classroom signalling, browser error reports |
| `form-action` | `'self'` plus the Keycloak origin | Sign-in redirects after a form post |
| `frame-ancestors` | `'none'` | No site may frame the portal (clickjacking). `X-Frame-Options: DENY` for older browsers |
| `object-src` | `'none'` | No plugins |
| `base-uri` | `'self'` | Blocks `<base>` injection |
| `worker-src` | `'self' blob:` | Workers that media libraries create from blobs |
| `upgrade-insecure-requests` | production only | |
| `report-uri` | `CSP_REPORT_URI`, or Sentry's security endpoint derived from `NEXT_PUBLIC_SENTRY_DSN` | Violation reports |

Settings in `deploy/env/portal.env` (each may list several origins, comma-separated):

| Setting | Production value |
|---|---|
| `PUBLIC_API_ORIGIN` | `https://api.DOMAIN` |
| `PUBLIC_STORAGE_ORIGIN` | The bucket's public origin, for example `https://eu2.contabostorage.com` |
| `PUBLIC_MEDIA_ORIGIN` | `wss://rtc.DOMAIN` (the `https://` form is added automatically) |
| `KEYCLOAK_ISSUER` | `https://auth.DOMAIN/realms/quranclass` (its origin is used) |
| `CSP_REPORT_ONLY` | `true` for the first days after a change, then `false` |
| `CSP_REPORT_URI` | Optional; overrides the Sentry endpoint |

WebRTC media and TURN traffic are not governed by CSP, so the TURN host does not need to be listed.

### Changing the policy

When a feature needs a new origin, such as an embedded video host, a map or analytics:

1. Add it to the right directive in `csp.ts`, preferably from an environment variable.
2. Deploy to staging with `CSP_REPORT_ONLY=true`, and use the feature.
3. Check the browser console and Sentry for violations.
4. Switch to enforcing.

Do not add `'unsafe-eval'` or wildcard hosts in production.

## Other headers

Set in the portal's `next.config.ts` for every route:

| Header | Value |
|---|---|
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` (production builds only; nginx sets the same at the edge). Submit to the preload list only after every subdomain serves HTTPS |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `X-Frame-Options` | `DENY` |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Permissions-Policy` | Camera, microphone, screen capture, wake lock and fullscreen for the portal itself (the classroom needs them). Geolocation, payment and USB for no one |

The API's headers come from Helmet's defaults (`src/bootstrap.ts`).
