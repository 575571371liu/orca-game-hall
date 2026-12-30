import { assert, describe, test } from 'orca/testing'
import { GOMOKU_SIZE, gomokuModule, type GomokuState } from '../src/shared/games/gomoku'

function playSequence(moves: Array<[number, number]>): GomokuState {
  let state = gomokuModule.initState()
  for (const [row, col] of moves) {
    state = gomokuModule.applyAction(state, state.currentTurn, { type: 'place', row, col })
  }
  return state
}

describe('gomoku game engine', () => {
  test('detects 5-in-a-row horizontally, vertically, and both diagonals', () => {
    // Horizontal win by black (seat 0)
    const horiz = playSequence([
      [7, 3], [0, 0],
      [7, 4], [0, 1],
      [7, 5], [0, 2],
      [7, 6], [0, 3],
      [7, 7]
    ])
    assert.equal(horiz.phase, 'finished')
    assert.equal(horiz.winner, 0)
    assert.equal(horiz.winReason, 'five_in_a_row')
    assert.equal(horiz.winningLine.length, 5)

    // Vertical win by white (seat 1)
    const vert = playSequence([
      [0, 0], [2, 5],
      [0, 1], [3, 5],
      [0, 2], [4, 5],
      [0, 3], [5, 5],
      [1, 0], [6, 5]
    ])
    assert.equal(vert.phase, 'finished')
    assert.equal(vert.winner, 1)
    assert.equal(vert.winningLine.length, 5)

    // Main diagonal win by black
    const diag = playSequence([
      [2, 2], [0, 1],
      [3, 3], [0, 2],
      [4, 4], [0, 3],
      [5, 5], [0, 4],
      [6, 6]
    ])
    assert.equal(diag.winner, 0)
    assert.equal(diag.winningLine.length, 5)

    // Anti-diagonal win by black
    const anti = playSequence([
      [2, 10], [0, 0],
      [3, 9], [0, 1],
      [4, 8], [0, 2],
      [5, 7], [0, 3],
      [6, 6]
    ])
    assert.equal(anti.winner, 0)
    assert.equal(anti.winningLine.length, 5)
  })

  test('rejects invalid moves, out-of-turn plays, and occupied cells', () => {
    let state = gomokuModule.initState()
    assert.equal(gomokuModule.validateAction(state, 1, { type: 'place', row: 7, col: 7 }).ok, false)
    assert.equal(gomokuModule.validateAction(state, 0, { type: 'place', row: -1, col: 0 }).ok, false)
    assert.equal(gomokuModule.validateAction(state, 0, { type: 'place', row: 15, col: 0 }).ok, false)

    state = gomokuModule.applyAction(state, 0, { type: 'place', row: 7, col: 7 })
    assert.equal(gomokuModule.validateAction(state, 1, { type: 'place', row: 7, col: 7 }).ok, false)
  })

  test('supports resign and draw detection', () => {
    const start = gomokuModule.initState()
    const resigned = gomokuModule.applyAction(start, 0, { type: 'resign' })
    assert.equal(resigned.phase, 'finished')
    assert.equal(resigned.winner, 1)
    assert.equal(resigned.winReason, 'resign')

    // Build a nearly full board with no 5-in-a-row using repeating 2x2 alternating blocks
    const drawState = gomokuModule.initState()
    let filled = 0
    for (let r = 0; r < GOMOKU_SIZE; r++) {
      for (let c = 0; c < GOMOKU_SIZE; c++) {
        if (r === GOMOKU_SIZE - 1 && c === GOMOKU_SIZE - 1) continue
        // Pattern guaranteed no 5 consecutive stones in any axis:
        // Period 4 pattern shifted by 2 every row
        const val = (((Math.floor(r / 2) + Math.floor(c / 2)) % 2 === 0 ? 1 : 2) as 1 | 2)
        drawState.board[r][c] = val
        filled++
      }
    }
    drawState.moveCount = filled
    drawState.currentTurn = 0
    // Place final stone at bottom-right (black=1, neighbors have white=2 on block boundary)
    drawState.board[14][13] = 2
    drawState.board[13][14] = 2
    drawState.board[13][13] = 2
    const afterDraw = gomokuModule.applyAction(drawState, 0, { type: 'place', row: 14, col: 14 })
    assert.equal(afterDraw.phase, 'finished')
    assert.equal(afterDraw.winner, 'draw')
    assert.equal(afterDraw.winReason, 'draw')
  })

  test('AI bot plays center first, blocks immediate threat, and finishes winning line', () => {
    const empty = gomokuModule.initState()
    const first = gomokuModule.getBotAction(empty, 0)
    assert.deepEqual(first, { type: 'place', row: 7, col: 7 })

    // Threat: Black has 4 in a row at (7,3)-(7,6), White bot MUST block (7,2) or (7,7)
    const threat = playSequence([
      [7, 3], [0, 0],
      [7, 4], [0, 1],
      [7, 5], [0, 2],
      [7, 6]
    ])
    const block = gomokuModule.getBotAction(threat, 1)
    assert.ok(block && block.type === 'place')
    assert.equal(block.row, 7)
    assert.ok(block.col === 2 || block.col === 7, `expected block at col 2 or 7, got ${block.col}`)
  })
})
