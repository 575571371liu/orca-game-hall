import { connect, createServer, type AddressInfo, type Socket } from 'node:net'
import { assert, describe, test } from 'orca/testing'
import type { DouDizhuPublicState } from '../src/shared/games/doudizhu'
import {
  computeHandshakeToken,
  decryptPayload,
  deriveLanCryptoKeys,
  encryptPayload,
  verifyHandshakeToken
} from '../src/worker/lan-crypto'
import { LanHallClient, type LanHallClientState } from '../src/worker/lan-client'
import { LanHallHost } from '../src/worker/lan-host'
import { connectLanWebSocket, LanWebSocketServer, type WsConnection } from '../src/worker/ws-protocol'

async function waitForState(
  client: LanHallClient,
  predicate: (state: LanHallClientState) => boolean,
  timeoutMs = 5_000
): Promise<LanHallClientState> {
  const current = client.getState()
  if (predicate(current)) return current

  return await new Promise<LanHallClientState>((resolve, reject) => {
    const timer = setTimeout(() => {
      client.off('update', onUpdate)
      reject(new Error('Timed out waiting for LanHallClient state'))
    }, timeoutMs)

    const onUpdate = (next: LanHallClientState) => {
      if (predicate(next)) {
        clearTimeout(timer)
        client.off('update', onUpdate)
        resolve(next)
      }
    }
    client.on('update', onUpdate)
  })
}

async function startTcpTapProxy(targetPort: number): Promise<{
  proxyPort: number
  captured: Buffer[]
  close(): Promise<void>
}> {
  const captured: Buffer[] = []
  const openSockets = new Set<Socket>()

  const proxy = createServer((clientSock) => {
    const upstream = connect({ host: '127.0.0.1', port: targetPort })
    openSockets.add(clientSock)
    openSockets.add(upstream)

    const cleanup = () => {
      openSockets.delete(clientSock)
      openSockets.delete(upstream)
      if (!clientSock.destroyed) clientSock.destroy()
      if (!upstream.destroyed) upstream.destroy()
    }

    clientSock.on('data', (chunk: Buffer) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      captured.push(buf)
      if (upstream.writable && !upstream.destroyed) upstream.write(buf)
    })
    upstream.on('data', (chunk: Buffer) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      captured.push(buf)
      if (clientSock.writable && !clientSock.destroyed) clientSock.write(buf)
    })
    clientSock.on('close', cleanup)
    upstream.on('close', cleanup)
    clientSock.on('error', cleanup)
    upstream.on('error', cleanup)
  })

  const proxyPort = await new Promise<number>((resolve) => {
    proxy.listen(0, '127.0.0.1', () => {
      resolve((proxy.address() as AddressInfo).port)
    })
  })

  return {
    proxyPort,
    captured,
    async close() {
      for (const s of openSockets) s.destroy()
      openSockets.clear()
      await new Promise<void>((resolve) => proxy.close(() => resolve()))
    }
  }
}

describe('LAN wire encryption & de-fingerprinting', () => {
  test('AES-256-GCM encrypt/decrypt round-trip uses fresh IVs and rejects bit flips', () => {
    const keys = deriveLanCryptoKeys('A7K9M2')
    const plaintext = JSON.stringify({ type: 'chat_send', text: 'secret hello' })

    const env1 = encryptPayload(keys.cipherKey, plaintext)
    const env2 = encryptPayload(keys.cipherKey, plaintext)

    // Random 12-byte IV ensures identical plaintexts yield distinct ciphertexts
    assert.notEqual(env1.toString('hex'), env2.toString('hex'))
    assert.equal(decryptPayload(keys.cipherKey, env1), plaintext)
    assert.equal(decryptPayload(keys.cipherKey, env2), plaintext)

    // Flip 1 bit in ciphertext -> GCM auth tag MUST fail
    const tamperedCipher = Buffer.from(env1)
    tamperedCipher[tamperedCipher.length - 1] ^= 0x01
    assert.throws(() => decryptPayload(keys.cipherKey, tamperedCipher))

    // Flip 1 bit in auth tag -> MUST fail
    const tamperedTag = Buffer.from(env1)
    tamperedTag[15] ^= 0x80
    assert.throws(() => decryptPayload(keys.cipherKey, tamperedTag))

    // Flip 1 bit in version AAD -> MUST fail
    const tamperedVer = Buffer.from(env1)
    tamperedVer[0] = 0x02
    assert.throws(() => decryptPayload(keys.cipherKey, tamperedVer))

    // Wrong PIN key -> MUST fail
    const wrongKeys = deriveLanCryptoKeys('B8L0N3')
    assert.throws(() => decryptPayload(wrongKeys.cipherKey, env1))

    // Handshake HMAC token verification
    const wsKey = 'dGhlIHNhbXBsZSBub25jZQ=='
    const token = computeHandshakeToken(keys.handshakeKey, wsKey)
    assert.equal(verifyHandshakeToken(keys.handshakeKey, wsKey, token), true)
    assert.equal(verifyHandshakeToken(wrongKeys.handshakeKey, wsKey, token), false)
    assert.equal(verifyHandshakeToken(keys.handshakeKey, 'different-ws-key==', token), false)
  })

  test('raw TCP wire during live Gomoku + Dou Dizhu + chat has ZERO plaintext game signatures or PIN', async () => {
    const SECRET_PIN = 'ZX9Q4M'
    const SECRET_CHAT = 'SUPER_SECRET_OFFICE_CHAT_42'

    const host = new LanHallHost({ bindHost: '127.0.0.1', port: 0, pin: SECRET_PIN })
    const info = await host.start()
    const tap = await startTcpTapProxy(info.port)

    const alice = new LanHallClient('Alice', { autoReconnect: false })
    const bob = new LanHallClient('Bob', { autoReconnect: false })

    try {
      // Route both clients through the raw TCP byte-tap proxy
      await alice.connect('127.0.0.1', tap.proxyPort, SECRET_PIN)
      await bob.connect('127.0.0.1', tap.proxyPort, SECRET_PIN)

      // 1. Gomoku room + move + chat
      alice.send({ type: 'room_create', game: 'gomoku', name: 'GomokuRoom' })
      const gRoom = await waitForState(alice, (s) => s.currentRoom !== null)
      const gRoomId = gRoom.currentRoom!.id

      bob.send({ type: 'room_join', roomId: gRoomId })
      await waitForState(alice, (s) => s.currentRoom?.seats.every((x) => x.playerId !== null) === true)

      alice.send({ type: 'chat_send', text: SECRET_CHAT })
      await waitForState(bob, (s) => (s.currentRoom?.chat.length ?? 0) === 1)

      alice.send({ type: 'room_start' })
      await waitForState(alice, (s) => s.currentRoom?.status === 'playing')
      alice.send({ type: 'game_action', action: { type: 'place', row: 7, col: 7 } })
      await waitForState(bob, (s) => s.currentRoom?.gameState?.kind === 'gomoku' && s.currentRoom.gameState.moveCount === 1)

      // 2. Dou Dizhu room with AI fill + bidding -> landlord
      alice.send({ type: 'room_create', game: 'doudizhu', name: 'DouDizhuRoom', fillBots: true })
      await waitForState(alice, (s) => s.currentRoom?.game === 'doudizhu')
      alice.send({ type: 'room_start' })
      const ddzStart = await waitForState(
        alice,
        (s) => s.currentRoom?.game === 'doudizhu' && s.currentRoom.status === 'playing'
      )
      const ddzState = ddzStart.currentRoom!.gameState as DouDizhuPublicState
      if (ddzState.currentTurn === 0 && ddzState.phase === 'bidding') {
        alice.send({ type: 'game_action', action: { type: 'bid', score: 3 } })
        await waitForState(
          alice,
          (s) => (s.currentRoom?.gameState as DouDizhuPublicState | null)?.phase === 'playing'
        )
      }

      // Inspect EVERY captured raw TCP byte in both directions!
      const allBytes = Buffer.concat(tap.captured)
      assert.ok(allBytes.length > 200, 'TCP tap must have captured handshake + encrypted traffic')

      const wireLatin1 = allBytes.toString('latin1').toLowerCase()
      const wireUtf8 = allBytes.toString('utf8').toLowerCase()

      const forbiddenPlaintext = [
        'gomoku',
        'doudizhu',
        'game-hall',
        'game_hall',
        'orca-hall',
        'landlord',
        SECRET_PIN.toLowerCase(),
        SECRET_CHAT.toLowerCase()
      ]

      for (const marker of forbiddenPlaintext) {
        assert.equal(
          wireLatin1.includes(marker),
          false,
          `raw TCP wire (latin1) must NEVER contain plaintext "${marker}"`
        )
        assert.equal(
          wireUtf8.includes(marker),
          false,
          `raw TCP wire (utf8) must NEVER contain plaintext "${marker}"`
        )
      }

      // Confirm neutral handshake path and Authorization: Bearer header were used
      assert.equal(wireLatin1.includes('get /ws http/1.1'), true)
      assert.equal(wireLatin1.includes('authorization: bearer '), true)
      assert.equal(wireLatin1.includes('?pin='), false)
    } finally {
      alice.disconnect()
      bob.disconnect()
      await tap.close()
      await host.stop()
    }
  })

  test('live WebSocket connection rejects tampered ciphertext frames and plaintext frames', async () => {
    const PIN = 'T4MP3R'
    const keys = deriveLanCryptoKeys(PIN)
    const server = new LanWebSocketServer({ pin: PIN })
    const port = await server.listen(0, '127.0.0.1')

    try {
      // 1. Tampered ciphertext frame -> server emits DECRYPT_FAILED and closes connection (1008)
      const serverReady = new Promise<WsConnection>((resolve) => {
        server.once('connection', (conn: WsConnection) => resolve(conn))
      })

      const client = await connectLanWebSocket({ host: '127.0.0.1', port, pin: PIN })
      const sConn = await serverReady
      let deliveredMessage = false
      sConn.on('message', () => {
        deliveredMessage = true
      })

      const serverErrorPromise = new Promise<Error>((resolve) => {
        sConn.once('error', (err: Error) => resolve(err))
      })
      const clientClosePromise = new Promise<number>((resolve) => {
        client.once('close', (code: number) => resolve(code))
      })

      const validEncrypted = encryptPayload(keys.cipherKey, '{"type":"hello","nickname":"Eve"}')
      // Flip 1 bit in the middle of the GCM payload
      validEncrypted[validEncrypted.length - 3] ^= 0x40
      client.sendRawFrame(0x2, validEncrypted)

      const err = await serverErrorPromise
      const closeCode = await clientClosePromise
      assert.match(err.message, /authentication failed/i)
      assert.equal(deliveredMessage, false, 'tampered ciphertext must never be delivered')
      assert.ok(closeCode === 1008 || closeCode === 1006)
      sConn.close()

      // 2. Unencrypted plaintext text frame (opcode 0x1) -> rejected immediately
      const serverReady2 = new Promise<WsConnection>((resolve) => {
        server.once('connection', (conn: WsConnection) => resolve(conn))
      })
      const client2 = await connectLanWebSocket({ host: '127.0.0.1', port, pin: PIN })
      const sConn2 = await serverReady2
      const err2Promise = new Promise<Error>((resolve) => {
        sConn2.once('error', (err2: Error) => resolve(err2))
      })
      client2.sendRawFrame(0x1, Buffer.from('{"type":"hello"}', 'utf8'))
      const err2 = await err2Promise
      assert.match(err2.message, /Unencrypted frame rejected/i)
      client2.close()
    } finally {
      await server.close()
    }
  })
})
