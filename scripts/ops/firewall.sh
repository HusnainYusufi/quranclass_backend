#!/usr/bin/env bash
# Host firewall for each VPS (docs/ops/deployment.md, "Firewall"). Defence in
# depth: set the same rules in the provider's cloud firewall too, which drops
# traffic before it reaches the host.
#
#   sudo ADMIN_SSH_CIDR=203.0.113.7/32 PRIVATE_CIDR=10.0.0.0/24 scripts/ops/firewall.sh app|db|media
#
# app:   80/443 from Cloudflare only (Docker-published, so enforced in DOCKER-USER)
# db:    nothing public; PostgreSQL and exporters bind to the private address
# media: 80/tcp (ACME), 443/tcp, 3478/udp, 7881/tcp, 50000-60000/udp
# All:   SSH from ADMIN_SSH_CIDR only; everything from PRIVATE_CIDR.
# Docker-published ports bypass ufw. The db and media stacks bind to the
# private address or use host networking, so ufw covers them; the app VPS's
# nginx publishes 80/443, which this script filters in the DOCKER-USER chain.
# Re-run at boot (after Docker): @reboot root sleep 30 && /opt/quranclass/scripts/ops/firewall.sh app
set -euo pipefail
cd "$(dirname "$0")/../.."

ROLE="${1:?usage: firewall.sh app|db|media}"
: "${ADMIN_SSH_CIDR:?set ADMIN_SSH_CIDR (your office or VPN address, e.g. 203.0.113.7/32)}"
: "${PRIVATE_CIDR:?set PRIVATE_CIDR (the provider private network, e.g. 10.0.0.0/24)}"
PUBLIC_IF="${PUBLIC_IF:-$(ip route show default | awk '{print $5; exit}')}"

ufw --force reset >/dev/null
ufw default deny incoming
ufw default allow outgoing
ufw allow from "$ADMIN_SSH_CIDR" to any port 22 proto tcp comment 'ssh (admin)'
ufw allow from "$PRIVATE_CIDR" comment 'private network'

case "$ROLE" in
  app)
    # Cloudflare ranges, from the nginx snippet kept current by update-cloudflare-ips.sh.
    mapfile -t RANGES < <(awk '/^set_real_ip_from/ {gsub(";", "", $2); print $2}' deploy/nginx/snippets/cloudflare-real-ip.conf)
    for cmd in iptables ip6tables; do
      $cmd -N QC-CLOUDFLARE 2>/dev/null || $cmd -F QC-CLOUDFLARE
      for cidr in "${RANGES[@]}"; do
        if [[ ("$cmd" == iptables && "$cidr" != *:*) || ("$cmd" == ip6tables && "$cidr" == *:*) ]]; then
          $cmd -A QC-CLOUDFLARE -s "$cidr" -j RETURN
        fi
      done
      $cmd -A QC-CLOUDFLARE -j DROP
      for port in 80 443; do
        rule=(-i "$PUBLIC_IF" -p tcp -m conntrack --ctorigdstport "$port" --ctdir ORIGINAL -j QC-CLOUDFLARE)
        $cmd -C DOCKER-USER "${rule[@]}" 2>/dev/null || $cmd -I DOCKER-USER "${rule[@]}"
      done
    done
    ;;
  db) ;;
  media)
    ufw allow 80/tcp comment 'acme http-01'
    ufw allow 443/tcp comment 'livekit wss + turn/tls (sni)'
    ufw allow 3478/udp comment 'turn udp'
    ufw allow 7881/tcp comment 'webrtc ice tcp'
    ufw allow 50000:60000/udp comment 'webrtc media'
    ;;
  *)
    echo "Unknown role: $ROLE" >&2
    exit 1
    ;;
esac

ufw --force enable
ufw status verbose
