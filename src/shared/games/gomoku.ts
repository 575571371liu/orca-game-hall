import type { ActionValidationResult, GameModule } from '../game-module'

export const GOMOKU_SIZE = 15

export type GomokuCell = 0 | 1 | 2 // 0 = empty, 1 = black (seat 0), 2 = white (seat 1)

export interface GomokuMove {
  row: number
  col: number
  seat: 0 | 1
  moveNumber: number
}

export interface GomokuState {
  kind: 'gomoku'
  size: number
  board: GomokuCell[][]
  currentTurn: 0 | 1
  phase: 'playing' | 'finished'
  winner: 0 | 1 | 'draw' | null
  winReason: 'five_in_a_row' | 'resign' | 'draw' | null
  winningLine: Array<[number, number]>
  lastMove: GomokuMove | null
  moveCount: number
}

export type GomokuPublicState = GomokuState

export type GomokuAction =
  | { type: 'place'; row: number; col: number }
  | { type: 'resign' }

const DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], // horizontal
  [1, 0], // vertical
  [1, 1], // main diagonal
  [1, -1] // anti-diagonal
]

function createEmptyBoard(): GomokuCell[][] {
  return Array.from({ length: GOMOKU_SIZE }, () =>
    Array.from({ length: GOMOKU_SIZE }, () => 0 as GomokuCell)
  )
}

function cloneBoard(board: GomokuCell[][]): GomokuCell[][] {
  return board.map((row) => [...row])
}

function inBounds(row: number, col: number): boolean {
  return row >= 0 && row < GOMOKU_SIZE && col >= 0 && col < GOMOKU_SIZE
}

/** Check whether placing `stone` at `(row, col)` forms >= 5 consecutive stones. */
export function findWinningLine(
  board: GomokuCell[][],
  row: number,
  col: number,
  stone: 1 | 2
): Array<[number, number]> {
  for (const [dr, dc] of DIRECTIONS) {
    const line: Array<[number, number]> = [[row, col]]

    // Forward direction
    let r = row + dr
    let c = col + dc
    while (inBounds(r, c) && board[r][c] === stone) {
      line.push([r, c])
      r += dr
      c += dc
    }

    // Backward direction
    r = row - dr
    c = col - dc
    while (inBounds(r, c) && board[r][c] === stone) {
      line.unshift([r, c])
      r -= dr
      c -= dc
    }

    if (line.length >= 5) {
      return line
    }
  }
  return []
}

function evaluatePatternForStone(
  board: GomokuCell[][],
  row: number,
  col: number,
  stone: 1 | 2
): number {
  let total = 0
  for (const [dr, dc] of DIRECTIONS) {
    let count = 1
    let openEnds = 0

    let r = row + dr
    let c = col + dc
    while (inBounds(r, c) && board[r][c] === stone) {
      count++
      r += dr
      c += dc
    }
    if (inBounds(r, c) && board[r][c] === 0) openEnds++

    r = row - dr
    c = col - dc
    while (inBounds(r, c) && board[r][c] === stone) {
      count++
      r -= dr
      c -= dc
    }
    if (inBounds(r, c) && board[r][c] === 0) openEnds++

    if (count >= 5) {
      total += 1000000
    } else if (count === 4) {
      total += openEnds === 2 ? 100000 : openEnds === 1 ? 12000 : 0
    } else if (count === 3) {
      total += openEnds === 2 ? 10000 : openEnds === 1 ? 1200 : 0
    } else if (count === 2) {
      total += openEnds === 2 ? 800 : openEnds === 1 ? 120 : 0
    } else if (count === 1 && openEnds === 2) {
      total += 15
    }
  }
  return total
}

function getCandidateMoves(board: GomokuCell[][]): Array<[number, number]> {
  const seen = new Set<number>()
  const candidates: Array<[number, number]> = []
  let hasStone = false

  for (let r = 0; r < GOMOKU_SIZE; r++) {
    for (let c = 0; c < GOMOKU_SIZE; c++) {
      if (board[r][c] !== 0) {
        hasStone = true
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const nr = r + dr
            const nc = c + dc
            if (inBounds(nr, nc) && board[nr][nc] === 0) {
              const key = nr * GOMOKU_SIZE + nc
              if (!seen.has(key)) {
                seen.add(key)
                candidates.push([nr, nc])
              }
            }
          }
        }
      }
    }
  }

  if (!hasStone) {
    return [[7, 7]]
  }

  // Fallback if somehow full nearby
  if (candidates.length === 0) {
    for (let r = 0; r < GOMOKU_SIZE; r++) {
      for (let c = 0; c < GOMOKU_SIZE; c++) {
        if (board[r][c] === 0) candidates.push([r, c])
      }
    }
  }
  return candidates
}

export const gomokuModule: GameModule<GomokuState, GomokuPublicState, GomokuAction> = {
  kind: 'gomoku',
  displayName: '五子棋',
  minPlayers: 2,
  maxPlayers: 2,
  turnTimeoutMs: 60_000,

  initState(): GomokuState {
    return {
      kind: 'gomoku',
      size: GOMOKU_SIZE,
      board: createEmptyBoard(),
      currentTurn: 0,
      phase: 'playing',
      winner: null,
      winReason: null,
      winningLine: [],
      lastMove: null,
      moveCount: 0
    }
  },

  validateAction(state: GomokuState, seat: number, action: GomokuAction): ActionValidationResult {
    if (state.phase !== 'playing') {
      return { ok: false, error: '对局已结束' }
    }
    if (seat !== 0 && seat !== 1) {
      return { ok: false, error: '无效的座位号' }
    }
    if (!action || typeof action !== 'object') {
      return { ok: false, error: '无效操作' }
    }
    if (action.type === 'resign') {
      return { ok: true }
    }
    if (action.type !== 'place') {
      return { ok: false, error: '未知的五子棋操作' }
    }
    if (state.currentTurn !== seat) {
      return { ok: false, error: '还没轮到你落子' }
    }
    if (!Number.isInteger(action.row) || !Number.isInteger(action.col)) {
      return { ok: false, error: '落子坐标必须为整数' }
    }
    if (!inBounds(action.row, action.col)) {
      return { ok: false, error: '落子位置超出棋盘范围' }
    }
    if (state.board[action.row][action.col] !== 0) {
      return { ok: false, error: '该位置已有棋子' }
    }
    return { ok: true }
  },

  applyAction(state: GomokuState, seat: number, action: GomokuAction): GomokuState {
    const check = this.validateAction(state, seat, action)
    if (!check.ok) {
      throw new Error(check.error ?? '无效操作')
    }

    if (action.type === 'resign') {
      const winner: 0 | 1 = seat === 0 ? 1 : 0
      return {
        ...state,
        board: cloneBoard(state.board),
        phase: 'finished',
        winner,
        winReason: 'resign',
        winningLine: []
      }
    }

    const stone: 1 | 2 = seat === 0 ? 1 : 2
    const nextBoard = cloneBoard(state.board)
    nextBoard[action.row][action.col] = stone
    const nextMoveCount = state.moveCount + 1
    const lastMove: GomokuMove = {
      row: action.row,
      col: action.col,
      seat: seat as 0 | 1,
      moveNumber: nextMoveCount
    }

    const winningLine = findWinningLine(nextBoard, action.row, action.col, stone)
    if (winningLine.length >= 5) {
      return {
        ...state,
        board: nextBoard,
        phase: 'finished',
        winner: seat as 0 | 1,
        winReason: 'five_in_a_row',
        winningLine,
        lastMove,
        moveCount: nextMoveCount
      }
    }

    if (nextMoveCount >= GOMOKU_SIZE * GOMOKU_SIZE) {
      return {
        ...state,
        board: nextBoard,
        phase: 'finished',
        winner: 'draw',
        winReason: 'draw',
        winningLine: [],
        lastMove,
        moveCount: nextMoveCount
      }
    }

    return {
      ...state,
      board: nextBoard,
      currentTurn: seat === 0 ? 1 : 0,
      lastMove,
      moveCount: nextMoveCount
    }
  },

  maskStateForPlayer(state: GomokuState): GomokuPublicState {
    // Gomoku is a perfect-information game; return a clean defensive copy.
    return {
      ...state,
      board: cloneBoard(state.board),
      winningLine: state.winningLine.map(([r, c]) => [r, c] as [number, number]),
      lastMove: state.lastMove ? { ...state.lastMove } : null
    }
  },

  getBotAction(state: GomokuState, seat: number): GomokuAction | null {
    if (state.phase !== 'playing' || state.currentTurn !== seat) {
      return null
    }

    const myStone: 1 | 2 = seat === 0 ? 1 : 2
    const oppStone: 1 | 2 = seat === 0 ? 2 : 1
    const candidates = getCandidateMoves(state.board)
    if (candidates.length === 0) return null

    let bestMove: [number, number] = candidates[0]
    let bestScore = -1

    for (const [r, c] of candidates) {
      const attack = evaluatePatternForStone(state.board, r, c, myStone)
      const defense = evaluatePatternForStone(state.board, r, c, oppStone)
      // Slight bias toward center to keep openings natural
      const centerBonus = 14 - (Math.abs(r - 7) + Math.abs(c - 7))
      const score = attack * 1.12 + defense + centerBonus
      if (score > bestScore) {
        bestScore = score
        bestMove = [r, c]
      }
    }

    return { type: 'place', row: bestMove[0], col: bestMove[1] }
  },

  getTimeoutAction(state: GomokuState, seat: number): GomokuAction | null {
    return this.getBotAction(state, seat)
  },

  getCurrentTurn(state: GomokuState): number | null {
    return state.phase === 'playing' ? state.currentTurn : null
  },

  isFinished(state: GomokuState): boolean {
    return state.phase === 'finished'
  }
}
