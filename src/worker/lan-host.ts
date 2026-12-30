import { randomInt, randomUUID } from 'node:crypto'
import { networkInterfaces } from 'node:os'
import { getGameModule } from '../shared/game-module'
import {
  extractPrivateIPv4Interfaces,
  formatInviteCode,
  generatePin
} from '../shared/network-policy'
import type {
  ChatMessage,
  GameAction,
  GameKind,
  HallPlayer,
  HostSessionInfo,
  InviteEndpoint,
  RoomDetail,
  RoomSeat,
  RoomSpectator,
  RoomStatus,
  RoomSummary,
  WireClientMessage,
  WireServerMessage
} from '../shared/types'
import { LanWebSocketServer, type WsConnection } from './ws-protocol'

const MAX_CHAT_HISTORY = 100
const MAX_CHAT_LENGTH = 300
const MAX_NICKNAME_LENGTH = 24
const MAX_ROOM_NAME_LENGTH = 32

interface ConnectedClient {
  conn: WsConnection
  playerId: string
  nickname: string
  roomId: string | null
  isHostPlayer: boolean
}

interface InternalRoom {
  id: string
  name: string
  game: GameKind
  status: RoomStatus
  hostPlayerId: string
  seats: RoomSeat[]
  spectators: RoomSpectator[]
  gameState: unknown | null
  chat: ChatMessage[]
  createdAt: number
  turnDeadlineAt: number | null
  botTimer: ReturnType<typeof setTimeout> | null
  turnTimer: ReturnType<typeof setTimeout> | null
}

export interface LanHallHostOptions {
  port?: number
  bindHost?: '0.0.0.0' | '127.0.0.1'
  pin?: string
  botDelayMs?: number
  turnTimeoutMs?: number
  hostPlayerId?: string
  rng?: () => number
}

function sanitizeText(raw: string, maxLen: number): string {
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen)
}

/**
 * Authoritative, strictly in-memory LAN Game Hall Server.
 * - Zero disk persistence for rooms, game state, or chat.
 * - Every room_state broadcast masks hidden game state per recipient seat.
 */
export class LanHallHost {
  private readonly wsServer: LanWebSocketServer
  private readonly pin: string
  private readonly bindHost: '0.0.0.0' | '127.0.0.1'
  private readonly requestedPort: number
  private readonly botDelayMs: number
  private readonly turnTimeoutOverrideMs?: number
  private readonly hostPlayerId?: string
  private readonly rng?: () => number

  private readonly clients = new Map<string, ConnectedClient>()
  private readonly rooms = new Map<string, InternalRoom>()
  private running = false
  private actualPort = 0

  constructor(options: LanHallHostOptions = {}) {
    this.pin = (options.pin ?? generatePin((min, max) => randomInt(min, max), 6)).toUpperCase()
    this.requestedPort = options.port ?? 0
    this.bindHost = options.bindHost ?? '0.0.0.0'
    this.botDelayMs = options.botDelayMs ?? 650
    this.turnTimeoutOverrideMs = options.turnTimeoutMs
    this.hostPlayerId = options.hostPlayerId
    this.rng = options.rng

    this.wsServer = new LanWebSocketServer({
      pin: this.pin,
      port: this.requestedPort,
      bindHost: this.bindHost
    })

    this.wsServer.on('connection', (conn: WsConnection) => {
      this.handleConnection(conn)
    })
  }

  async start(): Promise<HostSessionInfo> {
    if (this.running) return this.getHostInfo()
    this.actualPort = await this.wsServer.listen(this.requestedPort, this.bindHost)
    this.running = true
    return this.getHostInfo()
  }

  async stop(): Promise<void> {
    this.running = false
    for (const room of this.rooms.values()) {
      this.clearRoomTimers(room)
    }
    this.rooms.clear()
    this.clients.clear()
    await this.wsServer.close()
  }

  getHostInfo(): HostSessionInfo {
    const port = this.actualPort
    const loopbackInviteCode = port > 0 ? formatInviteCode('127.0.0.1', port, this.pin) : ''
    const ifaces = extractPrivateIPv4Interfaces(networkInterfaces())
    const inviteEndpoints: InviteEndpoint[] =
      port > 0
        ? ifaces.map((iface) => ({
            interfaceName: iface.name,
            address: iface.address,
            inviteCode: formatInviteCode(iface.address, port, this.pin)
          }))
        : []

    return {
      running: this.running,
      port,
      pin: this.pin,
      inviteEndpoints,
      loopbackInviteCode
    }
  }

  private handleConnection(conn: WsConnection): void {
    let client: ConnectedClient | null = null

    conn.on('message', (raw: string) => {
      let msg: WireClientMessage
      try {
        msg = JSON.parse(raw) as WireClientMessage
      } catch {
        this.sendError(conn, 'BAD_JSON', '无法解析消息格式')
        return
      }
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
        this.sendError(conn, 'BAD_MESSAGE', '消息结构无效')
        return
      }

      if (msg.type === 'hello') {
        const nickname = sanitizeText(msg.nickname || '玩家', MAX_NICKNAME_LENGTH) || '玩家'
        const requestedId =
          typeof msg.playerId === 'string' && msg.playerId.trim().length > 0
            ? msg.playerId.trim().slice(0, 64)
            : randomUUID()

        // If same playerId reconnects, replace previous socket cleanly
        const existing = this.clients.get(requestedId)
        if (existing && existing.conn !== conn) {
          existing.conn.close(1000, 'replaced by new session')
        }

        const previousRoomId = existing?.roomId ?? null
        client = {
          conn,
          playerId: requestedId,
          nickname,
          roomId: previousRoomId,
          isHostPlayer:
            Boolean(this.hostPlayerId && requestedId === this.hostPlayerId) ||
            this.clients.size === 0
        }
        this.clients.set(requestedId, client)

        // Update nickname in any room seat/spectator
        if (previousRoomId) {
          const room = this.rooms.get(previousRoomId)
          if (room) {
            for (const s of room.seats) {
              if (s.playerId === requestedId) s.nickname = nickname
            }
            for (const sp of room.spectators) {
              if (sp.playerId === requestedId) sp.nickname = nickname
            }
          } else {
            client.roomId = null
          }
        }

        this.send(conn, {
          type: 'welcome',
          playerId: client.playerId,
          nickname: client.nickname,
          players: this.getLobbyPlayers(),
          rooms: this.getRoomSummaries()
        })

        this.broadcastLobbyState()
        if (client.roomId) {
          const room = this.rooms.get(client.roomId)
          if (room) this.broadcastRoomState(room)
        }
        return
      }

      if (!client) {
        this.sendError(conn, 'NOT_AUTHENTICATED', '请先发送 hello 握手消息')
        return
      }

      this.handleClientMessage(client, msg)
    })

    conn.on('close', () => {
      if (!client) return
      const current = this.clients.get(client.playerId)
      if (current && current.conn === conn) {
        this.clients.delete(client.playerId)
        this.handlePlayerDisconnect(client)
        this.broadcastLobbyState()
      }
    })
  }

  private handleClientMessage(client: ConnectedClient, msg: WireClientMessage): void {
    switch (msg.type) {
      case 'set_nickname': {
        const nextName = sanitizeText(msg.nickname || '', MAX_NICKNAME_LENGTH)
        if (!nextName) {
          this.sendError(client.conn, 'INVALID_NICKNAME', '昵称不能为空')
          return
        }
        client.nickname = nextName
        if (client.roomId) {
          const room = this.rooms.get(client.roomId)
          if (room) {
            for (const s of room.seats) {
              if (s.playerId === client.playerId) s.nickname = nextName
            }
            for (const sp of room.spectators) {
              if (sp.playerId === client.playerId) sp.nickname = nextName
            }
            this.broadcastRoomState(room)
          }
        }
        this.broadcastLobbyState()
        break
      }

      case 'room_create': {
        this.handleRoomCreate(client, msg.game, msg.name, Boolean(msg.fillBots))
        break
      }

      case 'room_join': {
        this.handleRoomJoin(client, msg.roomId, Boolean(msg.spectate))
        break
      }

      case 'room_leave': {
        this.leaveCurrentRoom(client)
        this.send(client.conn, { type: 'room_state', room: null, mySeatIndex: null })
        this.broadcastLobbyState()
        break
      }

      case 'room_ready': {
        this.handleRoomReady(client, Boolean(msg.ready))
        break
      }

      case 'room_add_bot': {
        this.handleAddBot(client, msg.seatIndex)
        break
      }

      case 'room_remove_bot': {
        this.handleRemoveBot(client, msg.seatIndex)
        break
      }

      case 'room_start': {
        this.handleRoomStart(client)
        break
      }

      case 'room_rematch': {
        this.handleRoomRematch(client)
        break
      }

      case 'game_action': {
        this.handleGameAction(client, msg.action)
        break
      }

      case 'chat_send': {
        this.handleChatSend(client, msg.text)
        break
      }

      default:
        this.sendError(client.conn, 'UNKNOWN_TYPE', '未知的消息类型')
    }
  }

  private handleRoomCreate(
    client: ConnectedClient,
    game: GameKind,
    rawName?: string,
    fillBots = false
  ): void {
    if (game !== 'gomoku' && game !== 'doudizhu') {
      this.sendError(client.conn, 'INVALID_GAME', '不支持的游戏类型')
      return
    }
    if (client.roomId) {
      this.leaveCurrentRoom(client)
    }

    const mod = getGameModule(game)
    const roomId = randomUUID().slice(0, 8).toUpperCase()
    const defaultName = `${client.nickname}的${mod.displayName}房`
    const name = sanitizeText(rawName || defaultName, MAX_ROOM_NAME_LENGTH) || defaultName

    const seats: RoomSeat[] = Array.from({ length: mod.maxPlayers }, (_, idx) => {
      if (idx === 0) {
        return {
          seatIndex: 0,
          playerId: client.playerId,
          nickname: client.nickname,
          isBot: false,
          ready: true
        }
      }
      if (fillBots) {
        return {
          seatIndex: idx,
          playerId: `bot-${roomId}-${idx}`,
          nickname: `AI 陪练 ${idx}`,
          isBot: true,
          ready: true
        }
      }
      return {
        seatIndex: idx,
        playerId: null,
        nickname: null,
        isBot: false,
        ready: false
      }
    })

    const room: InternalRoom = {
      id: roomId,
      name,
      game,
      status: 'waiting',
      hostPlayerId: client.playerId,
      seats,
      spectators: [],
      gameState: null,
      chat: [],
      createdAt: Date.now(),
      turnDeadlineAt: null,
      botTimer: null,
      turnTimer: null
    }

    this.rooms.set(roomId, room)
    client.roomId = roomId
    this.broadcastLobbyState()
    this.broadcastRoomState(room)
  }

  private handleRoomJoin(client: ConnectedClient, roomId: string, spectate: boolean): void {
    const room = this.rooms.get(roomId)
    if (!room) {
      this.sendError(client.conn, 'ROOM_NOT_FOUND', '房间不存在或已关闭')
      return
    }

    if (client.roomId && client.roomId !== roomId) {
      this.leaveCurrentRoom(client)
    }

    // Already seated in this room?
    if (room.seats.some((s) => s.playerId === client.playerId)) {
      client.roomId = roomId
      this.broadcastRoomState(room)
      return
    }

    // Remove from spectators if upgrading to seat
    room.spectators = room.spectators.filter((sp) => sp.playerId !== client.playerId)

    let seated = false
    if (!spectate && room.status !== 'playing') {
      const openSeat = room.seats.find((s) => s.playerId === null)
      if (openSeat) {
        openSeat.playerId = client.playerId
        openSeat.nickname = client.nickname
        openSeat.isBot = false
        openSeat.ready = true
        seated = true
      }
    }

    if (!seated) {
      room.spectators.push({ playerId: client.playerId, nickname: client.nickname })
    }

    client.roomId = roomId
    this.broadcastLobbyState()
    this.broadcastRoomState(room)
  }

  private handlePlayerDisconnect(client: ConnectedClient): void {
    if (!client.roomId) return
    const room = this.rooms.get(client.roomId)
    if (!room) return

    room.spectators = room.spectators.filter((sp) => sp.playerId !== client.playerId)
    const seat = room.seats.find((s) => s.playerId === client.playerId)
    if (seat) {
      if (room.status === 'playing') {
        // Convert disconnected player to AI substitute so teammates/opponents aren't stuck
        seat.playerId = `bot-${room.id}-${seat.seatIndex}`
        seat.nickname = `${client.nickname} (AI代打)`
        seat.isBot = true
        seat.ready = true
      } else {
        seat.playerId = null
        seat.nickname = null
        seat.isBot = false
        seat.ready = false
      }
    }
    client.roomId = null
    this.cleanupOrPromoteRoom(room)
  }

  private leaveCurrentRoom(client: ConnectedClient): void {
    if (!client.roomId) return
    const room = this.rooms.get(client.roomId)
    client.roomId = null
    if (!room) return

    room.spectators = room.spectators.filter((sp) => sp.playerId !== client.playerId)
    const seat = room.seats.find((s) => s.playerId === client.playerId)
    if (seat) {
      if (room.status === 'playing') {
        seat.playerId = `bot-${room.id}-${seat.seatIndex}`
        seat.nickname = `${client.nickname} (AI代打)`
        seat.isBot = true
        seat.ready = true
      } else {
        seat.playerId = null
        seat.nickname = null
        seat.isBot = false
        seat.ready = false
      }
    }

    this.cleanupOrPromoteRoom(room)
  }

  private cleanupOrPromoteRoom(room: InternalRoom): void {
    const humanSeat = room.seats.find((s) => s.playerId !== null && !s.isBot)
    const hasHuman = Boolean(humanSeat) || room.spectators.length > 0

    if (!hasHuman) {
      this.clearRoomTimers(room)
      this.rooms.delete(room.id)
      return
    }

    // Reassign room host if needed
    const hostStillPresent =
      room.seats.some((s) => s.playerId === room.hostPlayerId && !s.isBot) ||
      room.spectators.some((sp) => sp.playerId === room.hostPlayerId)
    if (!hostStillPresent) {
      room.hostPlayerId = humanSeat?.playerId ?? room.spectators[0].playerId
    }

    this.broadcastRoomState(room)
    if (room.status === 'playing') {
      this.scheduleNextTurnTimers(room)
    }
  }

  private handleRoomReady(client: ConnectedClient, ready: boolean): void {
    const room = client.roomId ? this.rooms.get(client.roomId) : undefined
    if (!room) return
    if (room.status === 'playing') {
      this.sendError(client.conn, 'GAME_IN_PROGRESS', '对局进行中无法修改准备状态')
      return
    }
    const seat = room.seats.find((s) => s.playerId === client.playerId)
    if (!seat) {
      this.sendError(client.conn, 'NOT_SEATED', '观战者无需准备')
      return
    }
    seat.ready = ready
    this.broadcastRoomState(room)
  }

  private handleAddBot(client: ConnectedClient, seatIndex?: number): void {
    const room = client.roomId ? this.rooms.get(client.roomId) : undefined
    if (!room) return
    if (room.status === 'playing') {
      this.sendError(client.conn, 'GAME_IN_PROGRESS', '对局中无法添加 AI')
      return
    }
    if (room.hostPlayerId !== client.playerId) {
      this.sendError(client.conn, 'HOST_ONLY', '只有房主可以添加 AI 座位')
      return
    }

    const target =
      seatIndex !== undefined
        ? room.seats.find((s) => s.seatIndex === seatIndex && s.playerId === null)
        : room.seats.find((s) => s.playerId === null)
    if (!target) {
      this.sendError(client.conn, 'NO_OPEN_SEAT', '没有空座位可添加 AI')
      return
    }

    target.playerId = `bot-${room.id}-${target.seatIndex}`
    target.nickname = `AI 陪练 ${target.seatIndex}`
    target.isBot = true
    target.ready = true
    this.broadcastLobbyState()
    this.broadcastRoomState(room)
  }

  private handleRemoveBot(client: ConnectedClient, seatIndex: number): void {
    const room = client.roomId ? this.rooms.get(client.roomId) : undefined
    if (!room) return
    if (room.status === 'playing') {
      this.sendError(client.conn, 'GAME_IN_PROGRESS', '对局中无法移除 AI')
      return
    }
    if (room.hostPlayerId !== client.playerId) {
      this.sendError(client.conn, 'HOST_ONLY', '只有房主可以移除 AI 座位')
      return
    }
    const target = room.seats.find((s) => s.seatIndex === seatIndex && s.isBot)
    if (!target) {
      this.sendError(client.conn, 'NO_BOT', '该座位不是 AI')
      return
    }
    target.playerId = null
    target.nickname = null
    target.isBot = false
    target.ready = false
    this.broadcastLobbyState()
    this.broadcastRoomState(room)
  }

  private handleRoomStart(client: ConnectedClient): void {
    const room = client.roomId ? this.rooms.get(client.roomId) : undefined
    if (!room) return
    if (room.hostPlayerId !== client.playerId) {
      this.sendError(client.conn, 'HOST_ONLY', '只有房主可以开始游戏')
      return
    }
    if (room.status === 'playing') {
      this.sendError(client.conn, 'ALREADY_PLAYING', '对局已经在进行中')
      return
    }
    const emptySeat = room.seats.find((s) => s.playerId === null)
    if (emptySeat) {
      this.sendError(client.conn, 'SEATS_NOT_FULL', '还有空座位，请等待同事加入或填充 AI 陪练')
      return
    }
    const unreadySeat = room.seats.find((s) => !s.isBot && !s.ready)
    if (unreadySeat) {
      this.sendError(client.conn, 'NOT_ALL_READY', `等待 ${unreadySeat.nickname ?? '玩家'} 准备`)
      return
    }

    this.startMatch(room)
  }

  private handleRoomRematch(client: ConnectedClient): void {
    const room = client.roomId ? this.rooms.get(client.roomId) : undefined
    if (!room) return
    if (room.status !== 'finished') {
      this.sendError(client.conn, 'NOT_FINISHED', '当前对局尚未结束')
      return
    }
    if (!room.seats.some((s) => s.playerId === client.playerId)) {
      this.sendError(client.conn, 'NOT_SEATED', '只有本桌玩家可以发起再来一局')
      return
    }
    if (room.seats.some((s) => s.playerId === null)) {
      this.sendError(client.conn, 'SEATS_NOT_FULL', '人数不足，无法再来一局')
      return
    }
    this.startMatch(room)
  }

  private startMatch(room: InternalRoom): void {
    this.clearRoomTimers(room)
    const mod = getGameModule(room.game)
    room.gameState = mod.initState({ rng: this.rng })
    room.status = 'playing'
    this.broadcastLobbyState()
    this.broadcastRoomState(room)
    this.scheduleNextTurnTimers(room)
  }

  private handleGameAction(client: ConnectedClient, action: GameAction): void {
    const room = client.roomId ? this.rooms.get(client.roomId) : undefined
    if (!room || room.status !== 'playing' || !room.gameState) {
      this.sendError(client.conn, 'NO_ACTIVE_GAME', '当前没有进行中的对局')
      return
    }
    const seat = room.seats.find((s) => s.playerId === client.playerId)
    if (!seat) {
      this.sendError(client.conn, 'SPECTATOR_READONLY', '观战者不能操作游戏')
      return
    }

    this.executeSeatAction(room, seat.seatIndex, action, client.conn)
  }

  private executeSeatAction(
    room: InternalRoom,
    seatIndex: number,
    action: GameAction,
    replyConn?: WsConnection
  ): void {
    if (!room.gameState || room.status !== 'playing') return
    const mod = getGameModule(room.game)
    const validation = mod.validateAction(room.gameState, seatIndex, action)
    if (!validation.ok) {
      if (replyConn) {
        this.sendError(replyConn, 'INVALID_ACTION', validation.error ?? '操作不合法')
      }
      return
    }

    this.clearRoomTimers(room)
    room.gameState = mod.applyAction(room.gameState, seatIndex, action)
    if (mod.isFinished(room.gameState)) {
      room.status = 'finished'
      room.turnDeadlineAt = null
      this.broadcastLobbyState()
      this.broadcastRoomState(room)
      return
    }

    this.broadcastRoomState(room)
    this.scheduleNextTurnTimers(room)
  }

  private scheduleNextTurnTimers(room: InternalRoom): void {
    this.clearRoomTimers(room)
    if (room.status !== 'playing' || !room.gameState) return

    const mod = getGameModule(room.game)
    const turnSeat = mod.getCurrentTurn(room.gameState)
    if (turnSeat === null) return

    const seat = room.seats[turnSeat]
    if (!seat) return

    const timeoutMs = this.turnTimeoutOverrideMs ?? mod.turnTimeoutMs
    room.turnDeadlineAt = Date.now() + timeoutMs

    if (seat.isBot) {
      room.botTimer = setTimeout(() => {
        if (!this.running || !this.rooms.has(room.id) || room.status !== 'playing' || !room.gameState) {
          return
        }
        const botAction = mod.getBotAction(room.gameState, turnSeat) as GameAction | null
        if (botAction) {
          this.executeSeatAction(room, turnSeat, botAction)
        }
      }, this.botDelayMs)
      ;(room.botTimer as unknown as { unref?: () => void }).unref?.()
    } else if (timeoutMs > 0) {
      room.turnTimer = setTimeout(() => {
        if (!this.running || !this.rooms.has(room.id) || room.status !== 'playing' || !room.gameState) {
          return
        }
        const fallback = mod.getTimeoutAction(room.gameState, turnSeat) as GameAction | null
        if (fallback) {
          this.executeSeatAction(room, turnSeat, fallback)
        }
      }, timeoutMs)
      ;(room.turnTimer as unknown as { unref?: () => void }).unref?.()
    }
  }

  private clearRoomTimers(room: InternalRoom): void {
    if (room.botTimer) {
      clearTimeout(room.botTimer)
      room.botTimer = null
    }
    if (room.turnTimer) {
      clearTimeout(room.turnTimer)
      room.turnTimer = null
    }
  }

  private handleChatSend(client: ConnectedClient, rawText: string): void {
    const room = client.roomId ? this.rooms.get(client.roomId) : undefined
    if (!room) {
      this.sendError(client.conn, 'NOT_IN_ROOM', '加入房间后才能发送房间聊天')
      return
    }
    const text = sanitizeText(rawText || '', MAX_CHAT_LENGTH)
    if (!text) return

    const message: ChatMessage = {
      id: randomUUID().slice(0, 12),
      roomId: room.id,
      senderId: client.playerId,
      senderName: client.nickname,
      text,
      sentAt: Date.now()
    }
    room.chat.push(message)
    if (room.chat.length > MAX_CHAT_HISTORY) {
      room.chat.splice(0, room.chat.length - MAX_CHAT_HISTORY)
    }

    for (const member of this.getRoomClients(room)) {
      this.send(member.conn, { type: 'chat_message', message })
    }
  }

  private getRoomClients(room: InternalRoom): ConnectedClient[] {
    const result: ConnectedClient[] = []
    for (const c of this.clients.values()) {
      if (c.roomId === room.id) result.push(c)
    }
    return result
  }

  private getLobbyPlayers(): HallPlayer[] {
    return [...this.clients.values()].map((c) => ({
      id: c.playerId,
      nickname: c.nickname,
      roomId: c.roomId,
      isHost: c.isHostPlayer
    }))
  }

  private getRoomSummaries(): RoomSummary[] {
    return [...this.rooms.values()].map((room) => ({
      id: room.id,
      name: room.name,
      game: room.game,
      status: room.status,
      hostPlayerId: room.hostPlayerId,
      seats: room.seats.map((s) => ({ ...s })),
      spectatorCount: room.spectators.length,
      createdAt: room.createdAt
    }))
  }

  private broadcastLobbyState(): void {
    const msg: WireServerMessage = {
      type: 'lobby_state',
      players: this.getLobbyPlayers(),
      rooms: this.getRoomSummaries()
    }
    for (const c of this.clients.values()) {
      this.send(c.conn, msg)
    }
  }

  private broadcastRoomState(room: InternalRoom): void {
    const mod = getGameModule(room.game)
    for (const client of this.getRoomClients(room)) {
      const seat = room.seats.find((s) => s.playerId === client.playerId)
      const seatIndex = seat ? seat.seatIndex : -1
      // CRITICAL: mask hidden game state authoritatively per recipient seat!
      const maskedGame =
        room.gameState !== null ? mod.maskStateForPlayer(room.gameState, seatIndex) : null

      const detail: RoomDetail = {
        id: room.id,
        name: room.name,
        game: room.game,
        status: room.status,
        hostPlayerId: room.hostPlayerId,
        seats: room.seats.map((s) => ({ ...s })),
        spectatorCount: room.spectators.length,
        createdAt: room.createdAt,
        spectators: room.spectators.map((sp) => ({ ...sp })),
        gameState: maskedGame,
        chat: room.chat.map((m) => ({ ...m })),
        turnDeadlineAt: room.turnDeadlineAt
      }

      this.send(client.conn, {
        type: 'room_state',
        room: detail,
        mySeatIndex: seat ? seat.seatIndex : null
      })
    }
  }

  private send(conn: WsConnection, msg: WireServerMessage): void {
    if (conn.isOpen) {
      conn.sendJson(msg)
    }
  }

  private sendError(conn: WsConnection, code: string, message: string): void {
    this.send(conn, { type: 'error', code, message })
  }
}
