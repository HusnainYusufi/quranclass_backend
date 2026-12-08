#!/usr/bin/env bash
# Refreshes Cloudflare's address ranges in deploy/nginx/snippets/cloudflare-real-ip.conf
# (and, with --firewall, in the app VPS firewall: scripts/ops/firewall.sh app).
# Cloudflare changes them rarely; run monthly and commit the snippet change.
#
#   scripts/ops/update-cloudflare-ips.sh [--firewall]
set -euo pipefail
cd "$(dirname "$0")/../.."

SNIPPET=deploy/nginx/snippets/cloudflare-real-ip.conf
V4="$(curl -fsS https://www.cloudflare.com/ips-v4)"
V6="$(curl -fsS https://www.cloudflare.com/ips-v6)"
[[ -n "$V4" && -n "$V6" ]] || {
  echo "Could not download the Cloudflare ranges." >&2
  exit 1
}

{
  sed -n '1,/^$/p' "$SNIPPET"
  echo "# IPv4"
  while read -r cidr; do [[ -n "$cidr" ]] && echo "set_real_ip_from $cidr;"; done <<<"$V4"
  echo
  echo "# IPv6"
  while read -r cidr; do [[ -n "$cidr" ]] && echo "set_real_ip_from $cidr;"; done <<<"$V6"
  echo
  echo "real_ip_header CF-Connecting-IP;"
} >"$SNIPPET.new"
mv "$SNIPPET.new" "$SNIPPET"
echo "Updated $SNIPPET. Reload nginx: docker compose ... exec nginx nginx -s reload"

if [[ "${1:-}" == "--firewall" ]]; then
  exec "$(dirname "$0")/firewall.sh" app
fi
