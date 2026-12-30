import { EventEmitter } from 'node:events'
import { formatInviteCode, parseInviteCode } from '../shared/network-policy'
import type {
  ChatMessage,
  ConnectionStatus,
  HallPlayer,
  RoomDetail,
  RoomSummary,
  WireClientMessage,
  WireServerMessage
} from '../shared/types'
import { connectLanWebSocket, WsProtocolError, type WsConnection } from './ws-protocol'

export interface LanHallClientState {
  status: ConnectionStatus
  playerId: string | null
  nickname: string
  target: { host: string; port: number; inviteCode: string } | null
  players: HallPlayer[]
  rooms: RoomSummary[]
  currentRoom: RoomDetail | null
  mySeatIndex: number | null
  lastError: string | null
}

/**
 * LAN WebSocket client that connects to a coworker's or local LanHallHost.
 * Enforces private-LAN / loopback target validation and clean auto-reconnect.
 */
export class LanHallClient extends EventEmitter {
  private conn: WsConnection | null = null
  private host = ''
  private port = 0
  private pin = ''
  private intentionalDisconnect = false
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectAttempt = 0
  private readonly autoReconnect: boolean

  private state: LanHallClientState

  constructor(nickname: string, options?: { playerId?: string; autoReconnect?: boolean }) {
    super()
    this.autoReconnect = options?.autoReconnect ?? true
    this.state = {
      status: 'idle',
      playerId: options?.playerId ?? null,
      nickname,
      target: null,
      players: [],
      rooms: [],
      currentRoom: null,
      mySeatIndex: null,
      lastError: null
    }
  }

  getState(): LanHallClientState {
    return {
      ...this.state,
      players: [...this.state.players],
      rooms: [...this.state.rooms],
      currentRoom: this.state.currentRoom ? { ...this.state.currentRoom } : null
    }
  }

  async connectWithInviteCode(inviteCode: string): Promise<void> {
    const parsed = parseInviteCode(inviteCode)
    await this.connect(parsed.host, parsed.port, parsed.pin)
  }

  async connect(host: string, port: number, pin: string): Promise<void> {
    this.disconnect()
    this.intentionalDisconnect = false
    this.host = host
    this.port = port
    this.pin = pin.trim().toUpperCase()
    this.reconnectAttempt = 0

    const inviteCode = formatInviteCode(this.host, this.port, this.pin)
    this.state = {
      ...this.state,
      status: 'connecting',
      target: { host: this.host, port: this.port, inviteCode },
      lastError: null
    }
    this.emitUpdate()

    await this.dialOnce()
  }

  disconnect(): void {
    this.intentionalDisconnect = true
    this.clearReconnectTimer()
    if (this.conn) {
      const old = this.conn
      this.conn = null
      old.removeAllListeners()
      old.close(1000, 'client disconnect')
    }
    this.state = {
      ...this.state,
      status: 'idle',
      target: null,
      players: [],
      rooms: [],
      currentRoom: null,
      mySeatIndex: null
    }
    this.emitUpdate()
  }

  setNickname(nickname: string): void {
    this.state.nickname = nickname
    if (this.conn?.isOpen) {
      this.send({ type: 'set_nickname', nickname })
    }
  }

  send(msg: WireClientMessage): void {
    if (!this.conn || !this.conn.isOpen) {
      throw new Error('未连接到内网大厅')
    }
    this.conn.sendJson(msg)
  }

  private async dialOnce(): Promise<void> {
    try {
      const conn = await connectLanWebSocket({
        host: this.host,
        port: this.port,
        pin: this.pin
      })
      if (this.intentionalDisconnect) {
        conn.close(1000, 'cancelled')
        return
      }

      this.conn = conn
      this.reconnectAttempt = 0

      // Wait for welcome message before resolving initial connect
      await new Promise<void>((resolve, reject) => {
        let welcomed = false
        const welcomeTimer = setTimeout(() => {
          if (!welcomed) {
            welcomed = true
            reject(new Error('大厅握手超时'))
          }
        }, 5_000)
        ;(welcomeTimer as unknown as { unref?: () => void }).unref?.()

        conn.on('message', (raw: string) => {
          let msg: WireServerMessage
          try {
            msg = JSON.parse(raw) as WireServerMessage
          } catch {
            return
          }
          if (msg.type === 'welcome' && !welcomed) {
            welcomed = true
            clearTimeout(welcomeTimer)
            this.handleServerMessage(msg)
            resolve()
            return
          }
          this.handleServerMessage(msg)
        })

        conn.on('close', () => {
          clearTimeout(welcomeTimer)
          if (!welcomed) {
            welcomed = true
            reject(new Error('连接在完成大厅握手前已断开'))
          }
          this.handleSocketClosed(conn)
        })

        conn.on('error', (err: Error) => {
          this.state.lastError = err.message
        })

        conn.sendJson({
          type: 'hello',
          nickname: this.state.nickname,
          playerId: this.state.playerId ?? undefined
        } satisfies WireClientMessage)
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      const code = err instanceof WsProtocolError ? err.code : 'CONNECT_ERROR'
      this.state.status = 'error'
      this.state.lastError = message
      this.emitUpdate()
      this.emit('error', { code, message })
      throw err
    }
  }

  private handleSocketClosed(closedConn: WsConnection): void {
    if (this.conn !== closedConn) return
    this.conn = null
    if (this.intentionalDisconnect) return

    if (this.autoReconnect && this.host && this.port && this.pin) {
      this.state.status = 'reconnecting'
      this.state.lastError = '与大厅连接断开，正在尝试自动重连…'
      this.emitUpdate()
      this.scheduleReconnect()
    } else {
      this.state.status = 'idle'
      this.emitUpdate()
    }
  }

  private scheduleReconnect(): void {
    this.clearReconnectTimer()
    const delayMs = Math.min(1000 * Math.pow(2, this.reconnectAttempt), 10_000)
    this.reconnectAttempt++

    this.reconnectTimer = setTimeout(() => {
      if (this.intentionalDisconnect) return
      void this.dialOnce().catch((err) => {
        const code = err instanceof WsProtocolError ? err.code : ''
        if (code === 'AUTH_FAILED' || code === 'FORBIDDEN_IP') {
          this.intentionalDisconnect = true
          return
        }
        if (!this.intentionalDisconnect && this.reconnectAttempt < 8) {
          this.scheduleReconnect()
        }
      })
    }, delayMs)
    ;(this.reconnectTimer as unknown as { unref?: () => void }).unref?.()
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  private handleServerMessage(msg: WireServerMessage): void {
    switch (msg.type) {
      case 'welcome':
        this.state.status = 'connected'
        this.state.playerId = msg.playerId
        this.state.nickname = msg.nickname
        this.state.players = msg.players
        this.state.rooms = msg.rooms
        this.state.lastError = null
        this.emitUpdate()
        break

      case 'lobby_state':
        this.state.players = msg.players
        this.state.rooms = msg.rooms
        this.emitUpdate()
        break

      case 'room_state':
        this.state.currentRoom = msg.room
        this.state.mySeatIndex = msg.mySeatIndex
        this.emitUpdate()
        break

      case 'chat_message':
        if (this.state.currentRoom && this.state.currentRoom.id === msg.message.roomId) {
          const nextChat: ChatMessage[] = [...this.state.currentRoom.chat, msg.message].slice(-100)
          this.state.currentRoom = { ...this.state.currentRoom, chat: nextChat }
          this.emitUpdate()
        }
        break

      case 'error':
        this.state.lastError = msg.message
        this.emit('server_error', { code: msg.code, message: msg.message })
        this.emitUpdate()
        break
    }
  }

  private emitUpdate(): void {
    this.emit('update', this.getState())
  }
}
