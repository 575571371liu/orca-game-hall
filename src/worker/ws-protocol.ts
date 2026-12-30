import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { connect, type AddressInfo, type Socket } from 'node:net'
import {
  assertAllowedLanHost,
  isAllowedPeerAddress,
  isValidPinFormat
} from '../shared/network-policy'

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const MAX_FRAME_PAYLOAD = 256 * 1024 // 256 KiB safety cap
const HEARTBEAT_INTERVAL_MS = 20_000

export class WsProtocolError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'WsProtocolError'
    this.code = code
  }
}

function computeAcceptKey(secWebSocketKey: string): string {
  return createHash('sha1').update(secWebSocketKey + WS_GUID).digest('base64')
}

function constantTimePinEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a.trim().toUpperCase(), 'utf8')
  const bufB = Buffer.from(b.trim().toUpperCase(), 'utf8')
  if (bufA.length !== bufB.length || bufA.length === 0) return false
  return timingSafeEqual(bufA, bufB)
}

function encodeWsFrame(opcode: number, payload: Buffer, mask: boolean): Buffer {
  const len = payload.length
  let headerLen = 2
  if (len >= 126 && len <= 0xffff) headerLen += 2
  else if (len > 0xffff) headerLen += 8

  const maskLen = mask ? 4 : 0
  const frame = Buffer.allocUnsafe(headerLen + maskLen + len)

  frame[0] = 0x80 | (opcode & 0x0f) // FIN = 1

  let offset = 2
  if (len < 126) {
    frame[1] = (mask ? 0x80 : 0) | len
  } else if (len <= 0xffff) {
    frame[1] = (mask ? 0x80 : 0) | 126
    frame.writeUInt16BE(len, 2)
    offset = 4
  } else {
    frame[1] = (mask ? 0x80 : 0) | 127
    frame.writeUInt32BE(Math.floor(len / 0x100000000), 2)
    frame.writeUInt32BE(len >>> 0, 6)
    offset = 10
  }

  if (mask) {
    const maskKey = randomBytes(4)
    maskKey.copy(frame, offset)
    offset += 4
    for (let i = 0; i < len; i++) {
      frame[offset + i] = payload[i] ^ maskKey[i & 3]
    }
  } else {
    payload.copy(frame, offset)
  }

  return frame
}

/**
 * RFC 6455 WebSocket connection over a raw Node.js TCP socket.
 * Emits: 'message' (text: string), 'close' (code: number, reason: string), 'error' (err: Error).
 */
export class WsConnection extends EventEmitter {
  private readonly socket: Socket
  private readonly isServer: boolean
  private buffer: Buffer = Buffer.alloc(0)
  private fragmentOpcode: number | null = null
  private fragmentChunks: Buffer[] = []
  private fragmentSize = 0
  private closed = false
  private alive = true
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null

  readonly remoteAddress: string

  constructor(socket: Socket, isServer: boolean, initialBytes?: Buffer) {
    super()
    this.socket = socket
    this.isServer = isServer
    this.remoteAddress = socket.remoteAddress ?? ''

    socket.setNoDelay(true)
    socket.setKeepAlive(true, 15_000)

    socket.on('data', (chunk: Buffer) => {
      this.feed(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    })

    socket.on('close', () => {
      this.finalizeClose(1006, '')
    })

    socket.on('error', (err: Error) => {
      if (!this.closed) {
        this.emit('error', err)
      }
      this.finalizeClose(1006, err.message)
    })

    this.startHeartbeat()

    if (initialBytes && initialBytes.length > 0) {
      this.feed(initialBytes)
    }
  }

  get isOpen(): boolean {
    return !this.closed && !this.socket.destroyed
  }

  sendText(text: string): void {
    if (!this.isOpen) return
    const payload = Buffer.from(text, 'utf8')
    if (payload.length > MAX_FRAME_PAYLOAD) {
      throw new WsProtocolError('TOO_LARGE', 'WebSocket payload exceeds 256 KiB limit')
    }
    this.writeRaw(encodeWsFrame(0x1, payload, !this.isServer))
  }

  sendJson(data: unknown): void {
    this.sendText(JSON.stringify(data))
  }

  close(code = 1000, reason = ''): void {
    if (this.closed) return
    const reasonBuf = Buffer.from(reason, 'utf8').subarray(0, 120)
    const payload = Buffer.allocUnsafe(2 + reasonBuf.length)
    payload.writeUInt16BE(code, 0)
    reasonBuf.copy(payload, 2)
    try {
      if (this.socket.writable && !this.socket.destroyed) {
        this.socket.write(encodeWsFrame(0x8, payload, !this.isServer))
        this.socket.end()
      }
    } catch {
      // Ignore write error on closing socket
    }
    this.finalizeClose(code, reason)
  }

  private writeRaw(frame: Buffer): void {
    try {
      if (this.socket.writable && !this.socket.destroyed) {
        this.socket.write(frame)
      }
    } catch (err) {
      this.emit('error', err instanceof Error ? err : new Error(String(err)))
      this.finalizeClose(1006, 'write failed')
    }
  }

  private startHeartbeat(): void {
    this.heartbeatTimer = setInterval(() => {
      if (!this.isOpen) {
        this.stopHeartbeat()
        return
      }
      if (!this.alive) {
        this.close(1001, 'heartbeat timeout')
        return
      }
      this.alive = false
      this.writeRaw(encodeWsFrame(0x9, Buffer.alloc(0), !this.isServer))
    }, HEARTBEAT_INTERVAL_MS)
    ;(this.heartbeatTimer as unknown as { unref?: () => void }).unref?.()
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
  }

  private finalizeClose(code: number, reason: string): void {
    if (this.closed) return
    this.closed = true
    this.stopHeartbeat()
    if (!this.socket.destroyed) {
      this.socket.destroy()
    }
    this.emit('close', code, reason)
  }

  private feed(chunk: Buffer): void {
    if (this.closed) return
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk])

    while (!this.closed && this.buffer.length >= 2) {
      const b0 = this.buffer[0]
      const b1 = this.buffer[1]
      const fin = (b0 & 0x80) !== 0
      const opcode = b0 & 0x0f
      const masked = (b1 & 0x80) !== 0
      let payloadLen = b1 & 0x7f
      let offset = 2

      if (this.isServer && !masked) {
        this.close(1002, 'client frames must be masked')
        return
      }

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return
        payloadLen = this.buffer.readUInt16BE(2)
        offset = 4
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return
        const high = this.buffer.readUInt32BE(2)
        const low = this.buffer.readUInt32BE(6)
        payloadLen = high * 0x100000000 + low
        offset = 10
      }

      if (payloadLen > MAX_FRAME_PAYLOAD) {
        this.close(1009, 'message too large')
        return
      }

      const maskLen = masked ? 4 : 0
      const totalFrameLen = offset + maskLen + payloadLen
      if (this.buffer.length < totalFrameLen) return

      let payload = Buffer.allocUnsafe(payloadLen)
      if (masked) {
        const maskKey = this.buffer.subarray(offset, offset + 4)
        const dataStart = offset + 4
        for (let i = 0; i < payloadLen; i++) {
          payload[i] = this.buffer[dataStart + i] ^ maskKey[i & 3]
        }
      } else {
        this.buffer.copy(payload, 0, offset, offset + payloadLen)
      }

      this.buffer = this.buffer.subarray(totalFrameLen)
      this.handleFrame(fin, opcode, payload)
    }
  }

  private handleFrame(fin: boolean, opcode: number, payload: Buffer): void {
    this.alive = true

    // Control frames (0x8..0xF)
    if (opcode === 0x8) {
      let code = 1000
      let reason = ''
      if (payload.length >= 2) {
        code = payload.readUInt16BE(0)
        reason = payload.subarray(2).toString('utf8')
      }
      this.close(code, reason)
      return
    }
    if (opcode === 0x9) {
      // Ping -> reply with Pong
      this.writeRaw(encodeWsFrame(0xa, payload, !this.isServer))
      return
    }
    if (opcode === 0xa) {
      // Pong
      return
    }

    // Data frames
    if (opcode === 0x1 || opcode === 0x2) {
      if (fin) {
        if (opcode === 0x1) {
          this.emit('message', payload.toString('utf8'))
        }
      } else {
        this.fragmentOpcode = opcode
        this.fragmentChunks = [payload]
        this.fragmentSize = payload.length
      }
      return
    }

    if (opcode === 0x0) {
      if (this.fragmentOpcode === null) {
        this.close(1002, 'unexpected continuation frame')
        return
      }
      this.fragmentSize += payload.length
      if (this.fragmentSize > MAX_FRAME_PAYLOAD) {
        this.close(1009, 'fragmented message too large')
        return
      }
      this.fragmentChunks.push(payload)
      if (fin) {
        const full = Buffer.concat(this.fragmentChunks)
        const op = this.fragmentOpcode
        this.fragmentOpcode = null
        this.fragmentChunks = []
        this.fragmentSize = 0
        if (op === 0x1) {
          this.emit('message', full.toString('utf8'))
        }
      }
      return
    }

    this.close(1003, 'unsupported opcode')
  }
}

export interface LanWsServerOptions {
  pin: string
  port?: number
  bindHost?: '0.0.0.0' | '127.0.0.1'
}

/**
 * Strict private-LAN RFC 6455 WebSocket server:
 * - Rejects non-private/non-loopback remote IPs with HTTP 403 before WS upgrade.
 * - Rejects missing or mismatched PIN with HTTP 401 before WS upgrade.
 * - Rejects plain HTTP requests with HTTP 426.
 */
export class LanWebSocketServer extends EventEmitter {
  private readonly server: Server
  private readonly pin: string
  private readonly connections = new Set<WsConnection>()
  private boundPort = 0

  constructor(options: LanWsServerOptions) {
    super()
    if (!isValidPinFormat(options.pin)) {
      throw new WsProtocolError('INVALID_PIN', 'Server PIN must be 4-16 alphanumeric characters')
    }
    this.pin = options.pin.toUpperCase()

    this.server = createServer((_req, res) => {
      res.writeHead(426, { 'Content-Type': 'text/plain', Connection: 'close' })
      res.end('Upgrade Required')
    })

    this.server.on('upgrade', (req: IncomingMessage, socket: Socket, head: Buffer) => {
      this.handleUpgrade(req, socket, head)
    })

    this.server.on('error', (err: Error) => {
      this.emit('error', err)
    })
  }

  get port(): number {
    return this.boundPort
  }

  async listen(port = 0, bindHost: '0.0.0.0' | '127.0.0.1' = '0.0.0.0'): Promise<number> {
    if (port < 0 || port > 65535 || (port > 0 && port < 1024)) {
      throw new WsProtocolError('INVALID_PORT', 'Port must be 0 (auto) or 1024-65535')
    }
    await new Promise<void>((resolve, reject) => {
      const onError = (err: Error) => {
        this.server.off('listening', onListening)
        reject(err)
      }
      const onListening = () => {
        this.server.off('error', onError)
        const addr = this.server.address() as AddressInfo | null
        this.boundPort = addr?.port ?? port
        resolve()
      }
      this.server.once('error', onError)
      this.server.once('listening', onListening)
      this.server.listen(port, bindHost)
    })
    return this.boundPort
  }

  async close(): Promise<void> {
    for (const conn of [...this.connections]) {
      conn.close(1001, 'server shutting down')
    }
    this.connections.clear()
    if (!this.server.listening) return
    await new Promise<void>((resolve) => {
      this.server.close(() => resolve())
    })
  }

  private rejectUpgrade(socket: Socket, status: number, text: string): void {
    try {
      if (socket.writable && !socket.destroyed) {
        socket.end(
          `HTTP/1.1 ${status} ${text}\r\n` +
            'Connection: close\r\n' +
            'Content-Type: text/plain\r\n' +
            `Content-Length: ${Buffer.byteLength(text)}\r\n\r\n` +
            text
        )
      }
    } finally {
      socket.destroy()
    }
  }

  private handleUpgrade(req: IncomingMessage, socket: Socket, head: Buffer): void {
    // 1. Strict private-LAN peer allowlist check
    if (!isAllowedPeerAddress(socket.remoteAddress)) {
      this.rejectUpgrade(socket, 403, 'Forbidden: non-private LAN peer rejected')
      return
    }

    // 2. Strict WebSocket upgrade headers check
    const upgradeHeader = String(req.headers.upgrade ?? '').toLowerCase()
    const wsKey = req.headers['sec-websocket-key']
    if (upgradeHeader !== 'websocket' || typeof wsKey !== 'string' || !wsKey.trim()) {
      this.rejectUpgrade(socket, 400, 'Bad Request: invalid WebSocket upgrade')
      return
    }

    // 3. Strict one-time PIN check (query ?pin=... or header x-orca-hall-pin)
    let providedPin = ''
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      providedPin = url.searchParams.get('pin') ?? ''
    } catch {
      providedPin = ''
    }
    if (!providedPin && typeof req.headers['x-orca-hall-pin'] === 'string') {
      providedPin = req.headers['x-orca-hall-pin']
    }

    if (!constantTimePinEqual(providedPin, this.pin)) {
      this.rejectUpgrade(socket, 401, 'Unauthorized: invalid invite PIN')
      return
    }

    // 4. Complete RFC 6455 handshake
    const acceptKey = computeAcceptKey(wsKey.trim())
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${acceptKey}\r\n\r\n`
    )

    const conn = new WsConnection(socket, true, head)
    this.connections.add(conn)
    conn.once('close', () => {
      this.connections.delete(conn)
    })
    this.emit('connection', conn)
  }
}

export interface ConnectLanWsOptions {
  host: string
  port: number
  pin: string
  timeoutMs?: number
}

/**
 * Dial a LAN Game Hall WebSocket server.
 * Enforces private-IP / loopback allowlist BEFORE opening any TCP socket.
 */
export async function connectLanWebSocket(options: ConnectLanWsOptions): Promise<WsConnection> {
  const safeHost = assertAllowedLanHost(options.host)
  if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) {
    throw new WsProtocolError('INVALID_PORT', `Invalid port: ${options.port}`)
  }
  const cleanPin = options.pin.trim().toUpperCase()
  if (!isValidPinFormat(cleanPin)) {
    throw new WsProtocolError('INVALID_PIN', 'PIN must be 4-16 alphanumeric characters')
  }

  const timeoutMs = options.timeoutMs ?? 6_000
  const wsKey = randomBytes(16).toString('base64')
  const expectedAccept = computeAcceptKey(wsKey)

  return await new Promise<WsConnection>((resolve, reject) => {
    let settled = false
    let headerBuf: Buffer = Buffer.alloc(0)

    const socket = connect({ host: safeHost, port: options.port })

    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      socket.destroy()
      reject(new WsProtocolError('TIMEOUT', `连接 ${safeHost}:${options.port} 超时`))
    }, timeoutMs)
    ;(timer as unknown as { unref?: () => void }).unref?.()

    const cleanupHandshakeListeners = () => {
      clearTimeout(timer)
      socket.off('connect', onConnect)
      socket.off('data', onHandshakeData)
      socket.off('error', onError)
      socket.off('close', onPrematureClose)
    }

    const fail = (err: Error) => {
      if (settled) return
      settled = true
      cleanupHandshakeListeners()
      socket.destroy()
      reject(err)
    }

    const onConnect = () => {
      const request =
        `GET /ws?pin=${encodeURIComponent(cleanPin)} HTTP/1.1\r\n` +
        `Host: ${safeHost}:${options.port}\r\n` +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Key: ${wsKey}\r\n` +
        'Sec-WebSocket-Version: 13\r\n' +
        `X-Orca-Hall-Pin: ${cleanPin}\r\n\r\n`
      socket.write(request)
    }

    const onHandshakeData = (chunk: Buffer) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      headerBuf = headerBuf.length === 0 ? buf : Buffer.concat([headerBuf, buf])

      const headerEnd = headerBuf.indexOf('\r\n\r\n')
      if (headerEnd === -1) {
        if (headerBuf.length > 8192) {
          fail(new WsProtocolError('HANDSHAKE_ERROR', 'Malformed HTTP upgrade response'))
        }
        return
      }

      const headerText = headerBuf.subarray(0, headerEnd).toString('utf8')
      const trailing = headerBuf.subarray(headerEnd + 4)
      const lines = headerText.split('\r\n')
      const statusLine = lines[0] ?? ''
      const statusMatch = /^HTTP\/1\.[01]\s+(\d{3})/.exec(statusLine)
      const statusCode = statusMatch ? Number(statusMatch[1]) : 0

      if (statusCode === 401) {
        fail(new WsProtocolError('AUTH_FAILED', '邀请短码 PIN 校验失败，请确认短码是否正确'))
        return
      }
      if (statusCode === 403) {
        fail(new WsProtocolError('FORBIDDEN_IP', '主机拒绝了非内网地址的连接'))
        return
      }
      if (statusCode !== 101) {
        fail(new WsProtocolError('HANDSHAKE_FAILED', `WebSocket 握手失败 (HTTP ${statusCode})`))
        return
      }

      const headers = new Map<string, string>()
      for (let i = 1; i < lines.length; i++) {
        const idx = lines[i].indexOf(':')
        if (idx !== -1) {
          headers.set(lines[i].slice(0, idx).trim().toLowerCase(), lines[i].slice(idx + 1).trim())
        }
      }

      if (headers.get('sec-websocket-accept') !== expectedAccept) {
        fail(new WsProtocolError('HANDSHAKE_FAILED', 'Sec-WebSocket-Accept 校验不匹配'))
        return
      }

      settled = true
      cleanupHandshakeListeners()
      const conn = new WsConnection(socket, false, trailing)
      resolve(conn)
    }

    const onError = (err: Error) => {
      fail(new WsProtocolError('CONNECT_ERROR', `无法连接到 ${safeHost}:${options.port}: ${err.message}`))
    }

    const onPrematureClose = () => {
      fail(new WsProtocolError('CLOSED', '连接在握手完成前被关闭'))
    }

    socket.on('connect', onConnect)
    socket.on('data', onHandshakeData)
    socket.on('error', onError)
    socket.on('close', onPrematureClose)
  })
}
