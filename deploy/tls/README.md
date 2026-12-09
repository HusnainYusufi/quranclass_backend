Place the Cloudflare Origin CA certificate for `DOMAIN` and `*.DOMAIN` here on the app VPS (or point `TLS_DIR` in compose.env elsewhere):

- `origin.pem`: certificate
- `origin.key`: private key (`chmod 600`)
- `cloudflare-origin-pull-ca.pem`: optional, for Authenticated Origin Pulls

These files are ignored by git. See docs/ops/deployment.md, section "TLS".
