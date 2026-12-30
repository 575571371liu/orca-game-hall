import type {
  GameAction,
  GameKind,
  HallUiSnapshot
} from './shared/types'

// Panel <-> Worker typed RPC and push-event contract.
export {}

declare module 'orca' {
  interface PluginRequests {
    'hall.getState': { output: HallUiSnapshot }
    'hall.setNickname': { input: { nickname: string }; output: HallUiSnapshot }
    'hall.setCompactMode': { input: { compactMode: boolean }; output: HallUiSnapshot }
    'hall.hostStart': { input: { port?: number }; output: HallUiSnapshot }
    'hall.hostStop': { output: HallUiSnapshot }
    'hall.join': { input: { inviteCode: string }; output: HallUiSnapshot }
    'hall.disconnect': { output: HallUiSnapshot }
    'room.create': {
      input: { game: GameKind; name?: string; fillBots?: boolean }
      output: HallUiSnapshot
    }
    'room.join': { input: { roomId: string; spectate?: boolean }; output: HallUiSnapshot }
    'room.leave': { output: HallUiSnapshot }
    'room.ready': { input: { ready: boolean }; output: HallUiSnapshot }
    'room.addBot': { input: { seatIndex?: number }; output: HallUiSnapshot }
    'room.removeBot': { input: { seatIndex: number }; output: HallUiSnapshot }
    'room.start': { output: HallUiSnapshot }
    'room.rematch': { output: HallUiSnapshot }
    'game.action': { input: { action: GameAction }; output: HallUiSnapshot }
    'chat.send': { input: { text: string }; output: HallUiSnapshot }
  }

  interface PluginPanelEvents {
    'hall.state': HallUiSnapshot
    'hall.focus': { reason: string }
    'hall.error': { code: string; message: string }
  }
}
