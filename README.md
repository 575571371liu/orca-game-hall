# Orca Game Hall

Pure LAN face-to-face **Gomoku (五子棋)** and **Dou Dizhu (斗地主)** board & card game hall plugin for Orca.

## Install in Orca

Install directly from GitHub:

```sh
orca plugin install https://github.com/575571371liu/orca-game-hall
```

Or load a local checkout for development:

```sh
orca plugin dev load /path/to/orca-game-hall
```

Follow the approval prompt printed by Orca to grant the `trusted-worker` profile and the 3 minimal capabilities (`storage:own`, `settings:own`, `notifications:show`).

## Office Intranet Security & Wire Encryption

- **Zero External Network Traffic**: No external servers, no CDN URLs, no tunneling, no UPnP/NAT-PMP, no outbound fetches.
- **Strict RFC 1918 + Loopback Allowlist**: Both LAN host peer checks and client dials strictly allow only `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `127.0.0.1`, and `localhost`. Public IPs and external domains are rejected before any socket is opened.
- **No LAN Broadcast / Port Scanning**: Uses Invite Code Direct Connect (`IP:Port#PIN`).
- **AES-256-GCM Encrypted Wire Framing**: Derives separate 256-bit encryption and handshake keys from the one-time room PIN via HKDF-SHA256 (`node:crypto`). Every WebSocket application message is encrypted with AES-256-GCM (fresh 12-byte random IV + 16-byte auth tag + authenticated version header) and sent as an opaque binary frame. Unencrypted text frames and tampered ciphertexts are rejected immediately (`1008`).
- **De-Fingerprinted Handshake**: Uses a neutral `/ws` upgrade path and authenticates via `Authorization: Bearer <HMAC-SHA256(handshakeKey, Sec-WebSocket-Key)>` verified in constant time — the raw PIN and game names never appear in plaintext on the wire.
- **Strict Least-Privilege Capabilities**: Declares only `storage:own`, `settings:own`, and `notifications:show`.
- **Ephemeral Memory-Only State**: Rooms, game hands, and room chat live strictly in memory and are wiped when the host stops the hall.
- **Zero Runtime Dependencies**: Pure Node.js built-ins (`node:http`, `node:net`, `node:crypto`, `node:os`).

## Verification

```sh
orca plugin validate . --json
orca plugin check . --json
orca plugin test . --json
```
