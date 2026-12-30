# Orca Game Hall

Pure LAN face-to-face **Gomoku (五子棋)** and **Dou Dizhu (斗地主)** board & card game hall plugin for Orca.

## Security Guarantees (Office Intranet Ready)

- **Zero External Network Traffic**: No external servers, no CDN URLs, no tunneling, no UPnP/NAT-PMP, no outbound fetches.
- **Strict RFC 1918 + Loopback Allowlist**: Both LAN host peer checks and client dials strictly allow only `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `127.0.0.1`, and `localhost`. Public IPs and external domains are rejected before any socket is opened.
- **No LAN Broadcast / Port Scanning**: Uses Invite Code Direct Connect (`IP:Port#PIN`) by default. Connections without the exact one-time PIN are rejected with HTTP `401` during the WebSocket handshake.
- **Strict Least-Privilege Capabilities**: Declares only `storage:own`, `settings:own`, and `notifications:show`. Never requests workspace, terminal, agent, history, or automation access.
- **Ephemeral Memory-Only State**: Rooms, game hands, and room chat live strictly in memory and are wiped when the host stops the hall.
- **Zero Runtime Dependencies**: Pure Node.js built-in RFC 6455 WebSocket server & client (`node:http`, `node:net`, `node:crypto`, `node:os`). No committed `node_modules/`.

## Load & Preview in Orca

```sh
orca plugin dev load /Users/liujinwen/orca-plugins/orca-game-hall
```

Follow the approval prompt printed by Orca to grant the `trusted-worker` profile and the 3 capabilities (`storage:own`, `settings:own`, `notifications:show`).

## Verification

```sh
orca plugin validate . --json
orca plugin check . --json
orca plugin test . --json
```
