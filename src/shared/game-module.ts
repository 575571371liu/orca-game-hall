import type { GameKind } from './types'
import { gomokuModule } from './games/gomoku'
import { doudizhuModule } from './games/doudizhu'

export interface ActionValidationResult {
  ok: boolean
  error?: string
}

export interface GameInitOptions {
  rng?: () => number
}

/**
 * Modular game engine interface: new board/card games plug in by implementing
 * these pure authoritative state transition and masking functions.
 */
export interface GameModule<
  TState = unknown,
  TPublicState = unknown,
  TAction = unknown
> {
  readonly kind: GameKind
  readonly displayName: string
  readonly minPlayers: number
  readonly maxPlayers: number
  readonly turnTimeoutMs: number
  initState(options?: GameInitOptions): TState
  validateAction(state: TState, seat: number, action: TAction): ActionValidationResult
  applyAction(state: TState, seat: number, action: TAction): TState
  maskStateForPlayer(state: TState, seat: number): TPublicState
  getBotAction(state: TState, seat: number): TAction | null
  getTimeoutAction(state: TState, seat: number): TAction | null
  getCurrentTurn(state: TState): number | null
  isFinished(state: TState): boolean
}

const REGISTRY: Record<GameKind, GameModule<any, any, any>> = {
  gomoku: gomokuModule,
  doudizhu: doudizhuModule
}

export function getGameModule(kind: GameKind): GameModule<any, any, any> {
  return REGISTRY[kind]
}
