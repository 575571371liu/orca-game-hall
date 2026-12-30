import { assert, describe, test } from 'orca/testing'
import {
  canBeat,
  classifyCombo,
  createDeck,
  doudizhuModule,
  findBeatingMoves,
  type Card,
  type DouDizhuState
} from '../src/shared/games/doudizhu'

function makeCards(ranks: number[]): Card[] {
  const counts = new Map<number, number>()
  const suits: Array<'S' | 'H' | 'C' | 'D'> = ['S', 'H', 'C', 'D']
  return ranks.map((rank, idx) => {
    const seen = counts.get(rank) ?? 0
    counts.set(rank, seen + 1)
    return {
      id: idx * 100 + rank,
      rank,
      suit: rank >= 16 ? 'J' : suits[seen % 4]
    }
  })
}

function deterministicRng(seed = 42): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 0x100000000
  }
}

describe('doudizhu game engine', () => {
  test('54-card deck integrity and deal distribution', () => {
    const deck = createDeck()
    assert.equal(deck.length, 54)
    assert.equal(new Set(deck.map((c) => c.id)).size, 54)

    const state = doudizhuModule.initState({ rng: deterministicRng(100) })
    assert.equal(state.phase, 'bidding')
    assert.equal(state.hands[0].length, 17)
    assert.equal(state.hands[1].length, 17)
    assert.equal(state.hands[2].length, 17)
    assert.equal(state.bottomCards.length, 3)

    const allIds = [
      ...state.hands[0],
      ...state.hands[1],
      ...state.hands[2],
      ...state.bottomCards
    ].map((c) => c.id)
    assert.equal(new Set(allIds).size, 54)
  })

  test('classifies every valid combo type and rejects invalid shapes', () => {
    assert.equal(classifyCombo(makeCards([7]))?.type, 'single')
    assert.equal(classifyCombo(makeCards([8, 8]))?.type, 'pair')
    assert.equal(classifyCombo(makeCards([9, 9, 9]))?.type, 'triple')
    assert.equal(classifyCombo(makeCards([9, 9, 9, 4]))?.type, 'triple_one')
    assert.equal(classifyCombo(makeCards([9, 9, 9, 5, 5]))?.type, 'triple_pair')
    assert.equal(classifyCombo(makeCards([3, 4, 5, 6, 7]))?.type, 'straight')
    assert.equal(classifyCombo(makeCards([10, 11, 12, 13, 14]))?.type, 'straight')
    assert.equal(classifyCombo(makeCards([4, 4, 5, 5, 6, 6]))?.type, 'pair_straight')
    assert.equal(classifyCombo(makeCards([6, 6, 6, 7, 7, 7]))?.type, 'airplane')
    assert.equal(classifyCombo(makeCards([6, 6, 6, 7, 7, 7, 3, 9]))?.type, 'airplane_single')
    assert.equal(classifyCombo(makeCards([6, 6, 6, 7, 7, 7, 4, 4, 9, 9]))?.type, 'airplane_pair')
    assert.equal(classifyCombo(makeCards([8, 8, 8, 8, 3, 5]))?.type, 'four_two_single')
    assert.equal(classifyCombo(makeCards([8, 8, 8, 8, 3, 3, 5, 5]))?.type, 'four_two_pair')
    assert.equal(classifyCombo(makeCards([10, 10, 10, 10]))?.type, 'bomb')
    assert.equal(classifyCombo(makeCards([16, 17]))?.type, 'rocket')

    // Invalid combinations
    assert.equal(classifyCombo([]), null)
    assert.equal(classifyCombo(makeCards([3, 4, 5, 6])), null) // 4-card straight invalid
    assert.equal(classifyCombo(makeCards([11, 12, 13, 14, 15])), null) // straight cannot contain 2
    assert.equal(classifyCombo(makeCards([3, 3, 4, 4])), null) // 2 pairs is not pair_straight
    assert.equal(classifyCombo(makeCards([14, 14, 14, 15, 15, 15])), null) // airplane cannot contain 2
    assert.equal(classifyCombo(makeCards([8, 8, 8, 8, 16, 17])), null) // cannot attach rocket as wings
  })

  test('compares combos accurately including bombs and rocket', () => {
    const s5 = classifyCombo(makeCards([5]))!
    const s9 = classifyCombo(makeCards([9]))!
    const p6 = classifyCombo(makeCards([6, 6]))!
    const st5 = classifyCombo(makeCards([3, 4, 5, 6, 7]))!
    const st5High = classifyCombo(makeCards([4, 5, 6, 7, 8]))!
    const st6 = classifyCombo(makeCards([4, 5, 6, 7, 8, 9]))!
    const bomb4 = classifyCombo(makeCards([4, 4, 4, 4]))!
    const bombK = classifyCombo(makeCards([13, 13, 13, 13]))!
    const rocket = classifyCombo(makeCards([16, 17]))!

    assert.equal(canBeat(s9, s5), true)
    assert.equal(canBeat(s5, s9), false)
    assert.equal(canBeat(p6, s9), false)
    assert.equal(canBeat(st5High, st5), true)
    assert.equal(canBeat(st6, st5), false) // different length

    assert.equal(canBeat(bomb4, st5High), true)
    assert.equal(canBeat(bombK, bomb4), true)
    assert.equal(canBeat(bomb4, bombK), false)
    assert.equal(canBeat(rocket, bombK), true)
    assert.equal(canBeat(bombK, rocket), false)
  })

  test('strictly masks hidden hands and unrevealed bottom cards per player', () => {
    const state = doudizhuModule.initState({ rng: deterministicRng(7) })

    // During bidding: bottom cards must NOT be leaked, nor other seats' hands
    for (let seat = 0; seat < 3; seat++) {
      const masked = doudizhuModule.maskStateForPlayer(state, seat)
      assert.equal(masked.bottomCards.length, 0)
      assert.equal(masked.bottomCardsRevealed, false)
      assert.equal(masked.revealedHands, null)
      assert.equal('hands' in masked, false)
      assert.equal(masked.myHand.length, 17)
      assert.deepEqual(masked.handCounts, [17, 17, 17])

      const otherIds = new Set<number>()
      for (let other = 0; other < 3; other++) {
        if (other !== seat) {
          for (const c of state.hands[other]) otherIds.add(c.id)
        }
      }
      for (const c of state.bottomCards) otherIds.add(c.id)

      for (const c of masked.myHand) {
        assert.equal(otherIds.has(c.id), false, 'masked hand must never contain another seat or bottom card')
      }
    }

    // Spectator sees zero hand cards and zero unrevealed bottom cards
    const spectator = doudizhuModule.maskStateForPlayer(state, -1)
    assert.equal(spectator.myHand.length, 0)
    assert.equal(spectator.bottomCards.length, 0)

    // After bidding 3 points: landlord gets 20 cards and bottom cards are revealed, but other hands stay hidden
    const landlordSeat = state.currentTurn
    const playing = doudizhuModule.applyAction(state, landlordSeat, { type: 'bid', score: 3 })
    assert.equal(playing.phase, 'playing')
    assert.equal(playing.landlord, landlordSeat)

    const landlordView = doudizhuModule.maskStateForPlayer(playing, landlordSeat)
    assert.equal(landlordView.myHand.length, 20)
    assert.equal(landlordView.bottomCards.length, 3)
    assert.equal(landlordView.bottomCardsRevealed, true)

    const farmerSeat = (landlordSeat + 1) % 3
    const farmerView = doudizhuModule.maskStateForPlayer(playing, farmerSeat)
    assert.equal(farmerView.myHand.length, 17)
    assert.equal(farmerView.bottomCards.length, 3)
    assert.equal(farmerView.handCounts[landlordSeat], 20)
    const landlordIds = new Set(playing.hands[landlordSeat].map((c) => c.id))
    for (const c of farmerView.myHand) {
      assert.equal(landlordIds.has(c.id), false)
    }
  })

  test('all-pass bidding redeals and 3-bot full match finishes cleanly with zero-sum scoring', () => {
    let state = doudizhuModule.initState({ rng: deterministicRng(99) })
    const s0 = state.currentTurn
    state = doudizhuModule.applyAction(state, s0, { type: 'bid', score: 0 })
    state = doudizhuModule.applyAction(state, (s0 + 1) % 3, { type: 'bid', score: 0 })
    state = doudizhuModule.applyAction(state, (s0 + 2) % 3, { type: 'bid', score: 0 })
    assert.equal(state.phase, 'bidding')
    assert.equal(state.redealCount, 1)

    // Run a complete 3-bot match from fresh deal to finish
    let game: DouDizhuState = doudizhuModule.initState({ rng: deterministicRng(2026) })
    let steps = 0
    while (game.phase !== 'finished' && steps < 400) {
      const turn = game.currentTurn
      const action = doudizhuModule.getBotAction(game, turn)
      assert.ok(action !== null, `bot must return an action on step ${steps}`)
      const check = doudizhuModule.validateAction(game, turn, action)
      assert.equal(check.ok, true, `bot action must be valid: ${check.error}`)
      game = doudizhuModule.applyAction(game, turn, action)
      steps++
    }

    assert.equal(game.phase, 'finished', '3-bot Dou Dizhu match should finish cleanly')
    assert.ok(game.winnerRole === 'landlord' || game.winnerRole === 'farmers')
    assert.equal(game.scoreDeltas[0] + game.scoreDeltas[1] + game.scoreDeltas[2], 0)
    assert.ok(game.multiplier >= 1)

    // Hint helper sanity check
    const sampleHand = makeCards([3, 3, 7, 9, 10, 11, 12, 13, 15, 15, 15, 15])
    const beatsPair = findBeatingMoves(sampleHand, classifyCombo(makeCards([14, 14]))!)
    assert.ok(beatsPair.length >= 1, 'bomb should beat pair of Aces')
    assert.equal(classifyCombo(beatsPair[0])?.type, 'bomb')
  })

  test('detects Spring (春天) and bomb multipliers on win', () => {
    // Construct a minimal endgame state where landlord plays a bomb as final play while farmers played 0 times
    const bombCards = makeCards([9, 9, 9, 9])
    const state: DouDizhuState = {
      kind: 'doudizhu',
      phase: 'playing',
      hands: [bombCards, makeCards([3, 4]), makeCards([5, 6])],
      bottomCards: makeCards([10, 11, 12]),
      bottomCardsRevealed: true,
      currentTurn: 0,
      startingBidder: 0,
      bids: [{ seat: 0, score: 3 }],
      highestBid: 3,
      highestBidder: 0,
      redealCount: 0,
      landlord: 0,
      baseBid: 3,
      bombCount: 0,
      landlordPlayCount: 2,
      farmerPlayCount: 0,
      lastPlay: null,
      lastSeatAction: [null, null, null],
      passCount: 0,
      winnerRole: null,
      winnerSeat: null,
      spring: false,
      multiplier: 3,
      scoreDeltas: [0, 0, 0]
    }

    const finished = doudizhuModule.applyAction(state, 0, {
      type: 'play',
      cardIds: bombCards.map((c) => c.id)
    })
    assert.equal(finished.phase, 'finished')
    assert.equal(finished.winnerRole, 'landlord')
    assert.equal(finished.spring, true)
    assert.equal(finished.bombCount, 1)
    // baseBid(3) * bomb(2) * spring(2) = 12 -> landlord +24, each farmer -12
    assert.equal(finished.multiplier, 12)
    assert.deepEqual(finished.scoreDeltas, [24, -12, -12])
  })
})
