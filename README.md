# Orca Game Hall

Pure LAN face-to-face **Gomoku (五子棋)** and **Dou Dizhu (斗地主)** board & card game hall plugin for Orca.

## 安装并打开游戏大厅

先在终端运行：

```sh
orca plugin install https://github.com/575571371liu/orca-game-hall
```

首次安装时，Orca 会列出申请的权限。`trusted-worker` 会以你的用户权限运行 Node.js 代码。确认信任发布者后，复制终端最后一行给出的 `orca plugin install … --approve …` 命令，使用它给出的审批指纹。

安装完成后，运行以下命令打开右侧边栏的 **Game Hall**。也可以把它用 `&&` 接在授权安装命令后面。

```sh
orca plugin open '575571371liu.lan-game-hall' --panel 'hall'
```

## 本地开发

```sh
orca plugin dev load /path/to/orca-game-hall
```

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
