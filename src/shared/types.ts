import type { GomokuAction, GomokuPublicState } from './games/gomoku'
import type { DouDizhuAction, DouDizhuPublicState } from './games/doudizhu'

export type GameKind = 'gomoku' | 'doudizhu'

export type RoomStatus = 'waiting' | 'playing' | 'finished'

export interface HallPlayer {
  id: string
  nickname: string
  roomId: string | null
  isHost: boolean
}

export interface RoomSeat {
  seatIndex: number
  playerId: string | null
  nickname: string | null
  isBot: boolean
  ready: boolean
}

export interface RoomSpectator {
  playerId: string
  nickname: string
}

export interface ChatMessage {
  id: string
  roomId: string
  senderId: string
  senderName: string
  text: string
  sentAt: number
}

export interface RoomSummary {
  id: string
  name: string
  game: GameKind
  status: RoomStatus
  hostPlayerId: string
  seats: RoomSeat[]
  spectatorCount: number
  createdAt: number
}

export type GamePublicState = GomokuPublicState | DouDizhuPublicState
export type GameAction = GomokuAction | DouDizhuAction

export interface RoomDetail extends RoomSummary {
  spectators: RoomSpectator[]
  gameState: GamePublicState | null
  chat: ChatMessage[]
  turnDeadlineAt: number | null
}

export interface InviteEndpoint {
  interfaceName: string
  address: string
  inviteCode: string
}

export interface HostSessionInfo {
  running: boolean
  port: number
  pin: string
  inviteEndpoints: InviteEndpoint[]
  loopbackInviteCode: string
}

export type ConnectionMode = 'disconnected' | 'hosting' | 'joined'
export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error'

export interface HallSettings {
  nickname: string
  preferredPort: number
  turnNotifications: boolean
  compactMode: boolean
}

export interface HallUiSnapshot {
  mode: ConnectionMode
  connectionStatus: ConnectionStatus
  lastError: string | null
  myPlayerId: string | null
  nickname: string
  settings: HallSettings
  hostInfo: HostSessionInfo | null
  connectedTarget: { host: string; port: number; inviteCode: string } | null
  players: HallPlayer[]
  rooms: RoomSummary[]
  currentRoom: RoomDetail | null
  mySeatIndex: number | null
}

// ============================================================================
// Wire Protocol (JSON over RFC 6455 WebSocket on private LAN only)
// ============================================================================

export type WireClientMessage =
  | { type: 'hello'; nickname: string; playerId?: string }
  | { type: 'set_nickname'; nickname: string }
  | { type: 'room_create'; game: GameKind; name?: string; fillBots?: boolean }
  | { type: 'room_join'; roomId: string; spectate?: boolean }
  | { type: 'room_leave' }
  | { type: 'room_ready'; ready: boolean }
  | { type: 'room_add_bot'; seatIndex?: number }
  | { type: 'room_remove_bot'; seatIndex: number }
  | { type: 'room_start' }
  | { type: 'room_rematch' }
  | { type: 'game_action'; action: GameAction }
  | { type: 'chat_send'; text: string }

export type WireServerMessage =
  | {
      type: 'welcome'
      playerId: string
      nickname: string
      players: HallPlayer[]
      rooms: RoomSummary[]
    }
  | {
      type: 'lobby_state'
      players: HallPlayer[]
      rooms: RoomSummary[]
    }
  | {
      type: 'room_state'
      room: RoomDetail | null
      mySeatIndex: number | null
    }
  | {
      type: 'chat_message'
      message: ChatMessage
    }
  | {
      type: 'error'
      code: string
      message: string
    }
