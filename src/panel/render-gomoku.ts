import { GOMOKU_SIZE, type GomokuAction, type GomokuPublicState } from '../shared/games/gomoku'
import type { RoomDetail } from '../shared/types'

export interface GomokuViewActions {
  onAction(action: GomokuAction): void
  onRematch(): void
}

const SVG_NS = 'http://www.w3.org/2000/svg'
const STAR_POINTS: ReadonlyArray<readonly [number, number]> = [
  [3, 3],
  [3, 11],
  [7, 7],
  [11, 3],
  [11, 11]
]

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v))
  }
  return node
}

export function renderGomokuView(
  room: RoomDetail,
  state: GomokuPublicState,
  mySeatIndex: number | null,
  actions: GomokuViewActions
): HTMLElement {
  const wrap = document.createElement('div')
  wrap.className = 'gh-gomoku-wrap'

  const isMyTurn = state.phase === 'playing' && mySeatIndex === state.currentTurn
  const seat0Name = room.seats[0]?.nickname ?? '黑棋'
  const seat1Name = room.seats[1]?.nickname ?? '白棋'

  // Status banner
  const statusBar = document.createElement('div')
  statusBar.className = 'gh-card'
  statusBar.style.width = '100%'

  const topRow = document.createElement('div')
  topRow.className = 'gh-card-header'

  const statusText = document.createElement('strong')
  if (state.phase === 'finished') {
    if (state.winner === 'draw') {
      statusText.textContent = '平局！棋盘已落满'
    } else {
      const winName = state.winner === 0 ? seat0Name : seat1Name
      const colorText = state.winner === 0 ? '黑棋' : '白棋'
      const reason = state.winReason === 'resign' ? '对手认输' : '五连获胜'
      statusText.textContent = `${winName} (${colorText}) ${reason}！`
    }
  } else {
    const turnName = state.currentTurn === 0 ? seat0Name : seat1Name
    const turnColor = state.currentTurn === 0 ? '黑棋 ●' : '白棋 ○'
    statusText.textContent = isMyTurn
      ? `轮到你落子 (${turnColor})`
      : `等待 ${turnName} (${turnColor})`
  }

  const moveBadge = document.createElement('span')
  moveBadge.className = isMyTurn ? 'gh-badge warn' : 'gh-badge'
  moveBadge.textContent = `第 ${state.moveCount} 手`
  topRow.append(statusText, moveBadge)

  const seatsRow = document.createElement('div')
  seatsRow.className = 'gh-row'
  const bBadge = document.createElement('span')
  bBadge.className = `gh-badge ${state.phase === 'playing' && state.currentTurn === 0 ? 'accent' : ''}`
  bBadge.textContent = `● 黑: ${seat0Name}${mySeatIndex === 0 ? ' (我)' : ''}`
  const wBadge = document.createElement('span')
  wBadge.className = `gh-badge ${state.phase === 'playing' && state.currentTurn === 1 ? 'accent' : ''}`
  wBadge.textContent = `○ 白: ${seat1Name}${mySeatIndex === 1 ? ' (我)' : ''}`
  seatsRow.append(bBadge, wBadge)

  statusBar.append(topRow, seatsRow)
  wrap.append(statusBar)

  // 15x15 Interactive SVG Board
  const pad = 20
  const cell = 24
  const boardSpan = (GOMOKU_SIZE - 1) * cell
  const totalSize = pad * 2 + boardSpan

  const svg = svgEl('svg', {
    class: 'gh-gomoku-svg',
    viewBox: `0 0 ${totalSize} ${totalSize}`,
    role: 'grid',
    'aria-label': 'Gomoku 15x15 Board'
  })

  // Grid lines
  for (let i = 0; i < GOMOKU_SIZE; i++) {
    const pos = pad + i * cell
    svg.append(
      svgEl('line', {
        x1: pad,
        y1: pos,
        x2: pad + boardSpan,
        y2: pos,
        stroke: 'var(--gh-wood-grid)',
        'stroke-width': i === 0 || i === GOMOKU_SIZE - 1 ? 1.4 : 0.9
      }),
      svgEl('line', {
        x1: pos,
        y1: pad,
        x2: pos,
        y2: pad + boardSpan,
        stroke: 'var(--gh-wood-grid)',
        'stroke-width': i === 0 || i === GOMOKU_SIZE - 1 ? 1.4 : 0.9
      })
    )
  }

  // Star points
  for (const [r, c] of STAR_POINTS) {
    svg.append(
      svgEl('circle', {
        cx: pad + c * cell,
        cy: pad + r * cell,
        r: 2.8,
        fill: 'var(--gh-wood-grid)'
      })
    )
  }

  // Winning line highlight
  const winSet = new Set(state.winningLine.map(([r, c]) => `${r},${c}`))
  if (state.winningLine.length >= 5) {
    const [r0, c0] = state.winningLine[0]
    const [r1, c1] = state.winningLine[state.winningLine.length - 1]
    svg.append(
      svgEl('line', {
        x1: pad + c0 * cell,
        y1: pad + r0 * cell,
        x2: pad + c1 * cell,
        y2: pad + r1 * cell,
        stroke: 'var(--gh-win-ring)',
        'stroke-width': 4,
        'stroke-linecap': 'round',
        opacity: 0.75
      })
    )
  }

  // Stones & interactive cells
  for (let r = 0; r < GOMOKU_SIZE; r++) {
    for (let c = 0; c < GOMOKU_SIZE; c++) {
      const cx = pad + c * cell
      const cy = pad + r * cell
      const val = state.board[r][c]

      if (val !== 0) {
        const isBlack = val === 1
        svg.append(
          svgEl('circle', {
            cx,
            cy,
            r: cell * 0.43,
            fill: isBlack ? '#18181b' : '#f8fafc',
            stroke: isBlack ? '#3f3f46' : '#94a3b8',
            'stroke-width': 1.1
          })
        )

        if (winSet.has(`${r},${c}`)) {
          svg.append(
            svgEl('circle', {
              cx,
              cy,
              r: cell * 0.47,
              fill: 'none',
              stroke: 'var(--gh-win-ring)',
              'stroke-width': 2
            })
          )
        }

        if (state.lastMove && state.lastMove.row === r && state.lastMove.col === c) {
          svg.append(
            svgEl('circle', {
              cx,
              cy,
              r: 3.1,
              fill: isBlack ? '#f59e0b' : '#ef4444'
            })
          )
        }
      } else if (isMyTurn) {
        const g = svgEl('g', { class: 'gh-gomoku-cell' })
        g.append(
          svgEl('rect', {
            x: cx - cell / 2,
            y: cy - cell / 2,
            width: cell,
            height: cell,
            fill: 'transparent'
          }),
          svgEl('circle', {
            class: 'gh-ghost',
            cx,
            cy,
            r: cell * 0.41,
            fill: mySeatIndex === 0 ? '#18181b' : '#f8fafc',
            stroke: 'var(--orca-primary)',
            'stroke-width': 1.2
          })
        )
        g.addEventListener('click', () => {
          actions.onAction({ type: 'place', row: r, col: c })
        })
        svg.append(g)
      }
    }
  }

  wrap.append(svg)

  // Controls
  const ctrlRow = document.createElement('div')
  ctrlRow.className = 'gh-row'
  ctrlRow.style.width = '100%'
  ctrlRow.style.justifyContent = 'center'

  if (state.phase === 'playing' && (mySeatIndex === 0 || mySeatIndex === 1)) {
    const resignBtn = document.createElement('button')
    resignBtn.type = 'button'
    resignBtn.className = 'gh-btn danger sm'
    resignBtn.textContent = '认输'
    resignBtn.addEventListener('click', () => actions.onAction({ type: 'resign' }))
    ctrlRow.append(resignBtn)
  }

  if (state.phase === 'finished' && (mySeatIndex === 0 || mySeatIndex === 1)) {
    const rematchBtn = document.createElement('button')
    rematchBtn.type = 'button'
    rematchBtn.className = 'gh-btn primary'
    rematchBtn.textContent = '再来一局'
    rematchBtn.addEventListener('click', () => actions.onRematch())
    ctrlRow.append(rematchBtn)
  }

  if (ctrlRow.childElementCount > 0) {
    wrap.append(ctrlRow)
  }

  return wrap
}
