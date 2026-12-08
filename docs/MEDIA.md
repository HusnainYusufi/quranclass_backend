# Media server (LiveKit) and TURN

How the live classroom reaches LiveKit, what the media VPS needs, and how to run it. ARCHITECTURE.md §5.7 sets the quality targets and §12 the machines.

## 1. What runs where

| Piece                       | Development                                                                     | Production                                                           |
| --------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| LiveKit server              | `livekit` service in `docker-compose.yml`, config `docker/livekit/livekit.yaml` | Media VPS, config `docker/livekit/livekit.production.yaml`           |
| TURN                        | LiveKit's embedded TURN, UDP 3478                                               | LiveKit's embedded TURN: TLS on 443 through Caddy, and UDP 3478      |
| TLS for signalling and TURN | none (`ws://localhost:7880`)                                                    | Caddy with the layer4 module, `docker/livekit/caddy.production.yaml` |

The embedded TURN replaces the separate coturn that ARCHITECTURE.md §12 mentions. It shares LiveKit's keys, so there are no extra TURN credentials to rotate. The server hands TURN details to each client with its join token.

## 2. Development

- `docker/livekit/livekit.yaml` turns on TURN over UDP 3478, and compose publishes `3478/udp`.
- **The running container must be recreated** to pick up the new port and config: `docker compose up -d livekit`. Until then classes still work, but without a relay path.
- To check the relay path, run the classroom's pre-join network check. It names the path the probe took: "through a relay" is TURN; "direct connection" or "direct over TCP" is not. Join telemetry stores the same as `candidate_type` (`relay`, `host`, `srflx`) and `protocol` in `class_join_attempts`.

## 3. Production media VPS

**Machine.** One VPS for media, with its own public IPv4 and nothing else on 443.

| Size                            | Fits                                                                   |
| ------------------------------- | ---------------------------------------------------------------------- |
| 4 vCPU, 8 GB RAM, 1 Gbit/s port | about 100 concurrent one-to-one classes (the §29 target) with headroom |

A one-to-one class with video is about 1.5–2.5 Mbit/s in each direction at the server: two publishers with simulcast, each forwarded to one subscriber. Audio-only is under 0.1 Mbit/s. 100 classes need roughly 200–250 Mbit/s each way. Relayed (TURN) clients add their own traffic once more. Measure with `lk load-test` before launch (§5.7 "Measurement") and size from the result, not this estimate.

**DNS.** Both names point straight at the media VPS. In Cloudflare they must be "DNS only", not proxied.

- `rtc.<domain>`: signalling (wss) and the LiveKit API. The API's `LIVEKIT_URL` is `wss://rtc.<domain>`.
- `turn.<domain>`: TURN over TLS.

**Firewall** (host firewall and the provider's filter):

| Port            | Why                                                          |
| --------------- | ------------------------------------------------------------ |
| 80/tcp          | ACME HTTP challenge for Caddy's certificates                 |
| 443/tcp         | Caddy: `rtc.` signalling and `turn.` TURN/TLS, routed by SNI |
| 7881/tcp        | ICE over TCP, when UDP is blocked                            |
| 3478/udp        | TURN over UDP                                                |
| 50000–60000/udp | WebRTC media                                                 |

Keep the TURN relay range (30000–40000/udp) closed: the relay only talks to LiveKit on the same host.

**Run.** Use host networking for both containers, so LiveKit sees real client addresses and the UDP range needs no port mapping.

```yaml
# Sketch for the production compose file (builder/ops owns the real one).
services:
  livekit:
    image: livekit/livekit-server:v1.13.11 # pin the tested version
    command: ['--config', '/etc/livekit.yaml']
    network_mode: host
    restart: unless-stopped
    environment:
      LIVEKIT_KEYS: '${LIVEKIT_API_KEY}: ${LIVEKIT_API_SECRET}'
    volumes:
      - ./livekit.production.yaml:/etc/livekit.yaml:ro
  caddy:
    image: livekit/caddyl4
    command: ['run', '--config', '/etc/caddy.yaml', '--adapter', 'yaml']
    network_mode: host
    restart: unless-stopped
    volumes:
      - ./caddy.production.yaml:/etc/caddy.yaml:ro
      - caddy-data:/data
volumes:
  caddy-data:
```

Before the first start, replace every `<DOMAIN>` and `<API_KEY>` in both templates. The secret is at least 32 random characters and exists only in this environment and the API's (`LIVEKIT_API_SECRET`).

**Several media nodes.** Add the `redis` block in `livekit.production.yaml`, so nodes share room state. One node is enough for the launch target.

## 4. API settings that shape the classroom

Set in the admin settings, not in env:

| Setting                       | Default | Effect                                                                                                 |
| ----------------------------- | ------- | ------------------------------------------------------------------------------------------------------ |
| `classes.learnerScreenShare`  | off     | Learners may share their screen. The Ustad always can.                                                 |
| `classes.chatEnabled`         | on      | In-class chat. Messages are kept for moderators.                                                       |
| `classes.chatRetentionDays`   | 365     | Chat older than this is deleted every 6 hours.                                                         |
| `classes.chatLinksFromMinors` | off     | Links in chat from a student who is a minor.                                                           |
| `classes.disputeWindowHours`  | 72      | How long after a class either side may dispute its outcome.                                            |
| `attendance.lateNudgeMinutes` | 3       | When the waiting side's counterpart is nudged. Staff are alerted at `attendance.lateThresholdMinutes`. |

## 5. Checks after deploy

1. `curl https://rtc.<domain>` returns `OK`.
2. Join a test class from a network that blocks UDP (a phone hotspot with a UDP-blocking firewall, or Chrome with `--force-webrtc-ip-handling-policy=disable_non_proxied_udp`). The pre-join check reports "through a relay over TLS" and the class connects.
3. The admin classes report shows join attempts, join time p50 and p95, and the relay share.
4. A LiveKit webhook reaches the API: a participant joining shows on the live board within seconds.
