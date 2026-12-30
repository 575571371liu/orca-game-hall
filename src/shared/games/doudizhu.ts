import type { ActionValidationResult, GameInitOptions, GameModule } from '../game-module'

export type CardSuit = 'S' | 'H' | 'C' | 'D' | 'J'

export interface Card {
  id: number // 0..53 unique card identity
  rank: number // 3..10, 11=J, 12=Q, 13=K, 14=A, 15=2, 16=Small Joker, 17=Big Joker
  suit: CardSuit
}

export type ComboType =
  | 'single'
  | 'pair'
  | 'triple'
  | 'triple_one'
  | 'triple_pair'
  | 'straight'
  | 'pair_straight'
  | 'airplane'
  | 'airplane_single'
  | 'airplane_pair'
  | 'four_two_single'
  | 'four_two_pair'
  | 'bomb'
  | 'rocket'

export interface CardCombo {
  type: ComboType
  mainRank: number // Primary comparison rank
  length: number // Total cards count (or chain length for comparison)
  chainLength?: number // Number of consecutive ranks in straight/pair_straight/airplane
}

export interface DouDizhuPlayRecord {
  seat: number
  cards: Card[]
  combo: CardCombo
}

export interface DouDizhuBidRecord {
  seat: number
  score: 0 | 1 | 2 | 3
}

export interface DouDizhuState {
  kind: 'doudizhu'
  phase: 'bidding' | 'playing' | 'finished'
  hands: [Card[], Card[], Card[]]
  bottomCards: Card[]
  bottomCardsRevealed: boolean
  currentTurn: number
  startingBidder: number
  bids: DouDizhuBidRecord[]
  highestBid: number
  highestBidder: number | null
  redealCount: number
  landlord: number | null
  baseBid: number
  bombCount: number
  landlordPlayCount: number
  farmerPlayCount: number
  lastPlay: DouDizhuPlayRecord | null
  lastSeatAction: [string | null, string | null, string | null]
  passCount: number
  winnerRole: 'landlord' | 'farmers' | null
  winnerSeat: number | null
  spring: boolean
  multiplier: number
  scoreDeltas: [number, number, number]
}

/**
 * Authoritatively redacted state sent over LAN to a specific seat (or spectator with seat = -1).
 * NEVER includes `hands` of other seats or unrevealed `bottomCards` while the match is active.
 */
export interface DouDizhuPublicState {
  kind: 'doudizhu'
  phase: 'bidding' | 'playing' | 'finished'
  mySeat: number
  myHand: Card[]
  handCounts: [number, number, number]
  bottomCards: Card[] // Empty until landlord is decided and bottomCardsRevealed is true
  bottomCardsRevealed: boolean
  currentTurn: number
  bids: DouDizhuBidRecord[]
  highestBid: number
  highestBidder: number | null
  redealCount: number
  landlord: number | null
  baseBid: number
  bombCount: number
  lastPlay: DouDizhuPlayRecord | null
  lastSeatAction: [string | null, string | null, string | null]
  passCount: number
  winnerRole: 'landlord' | 'farmers' | null
  winnerSeat: number | null
  spring: boolean
  multiplier: number
  scoreDeltas: [number, number, number]
  /** Revealed only after phase === 'finished'. */
  revealedHands: [Card[], Card[], Card[]] | null
}

export type DouDizhuAction =
  | { type: 'bid'; score: 0 | 1 | 2 | 3 }
  | { type: 'play'; cardIds: number[] }
  | { type: 'pass' }

const SUITS: readonly CardSuit[] = ['S', 'H', 'C', 'D']
const SUIT_ORDER: Record<CardSuit, number> = { J: 4, S: 3, H: 2, C: 1, D: 0 }

export function formatCardRank(rank: number): string {
  if (rank <= 10) return String(rank)
  if (rank === 11) return 'J'
  if (rank === 12) return 'Q'
  if (rank === 13) return 'K'
  if (rank === 14) return 'A'
  if (rank === 15) return '2'
  if (rank === 16) return '小王'
  return '大王'
}

export function formatCardSuit(suit: CardSuit): string {
  if (suit === 'S') return '♠'
  if (suit === 'H') return '♥'
  if (suit === 'C') return '♣'
  if (suit === 'D') return '♦'
  return ''
}

export function formatComboName(type: ComboType): string {
  switch (type) {
    case 'single':
      return '单张'
    case 'pair':
      return '对子'
    case 'triple':
      return '三张'
    case 'triple_one':
      return '三带一'
    case 'triple_pair':
      return '三带二'
    case 'straight':
      return '顺子'
    case 'pair_straight':
      return '连对'
    case 'airplane':
      return '飞机'
    case 'airplane_single':
      return '飞机带单'
    case 'airplane_pair':
      return '飞机带对'
    case 'four_two_single':
      return '四带二'
    case 'four_two_pair':
      return '四带两对'
    case 'bomb':
      return '炸弹'
    case 'rocket':
      return '王炸'
  }
}

export function createDeck(): Card[] {
  const deck: Card[] = []
  let id = 0
  for (let rank = 3; rank <= 15; rank++) {
    for (const suit of SUITS) {
      deck.push({ id: id++, rank, suit })
    }
  }
  deck.push({ id: id++, rank: 16, suit: 'J' })
  deck.push({ id: id++, rank: 17, suit: 'J' })
  return deck
}

/** Sort cards descending by rank, then suit (classic Dou Dizhu display order). */
export function sortCardsDesc(cards: readonly Card[]): Card[] {
  return [...cards].sort((a, b) => b.rank - a.rank || SUIT_ORDER[b.suit] - SUIT_ORDER[a.suit] || a.id - b.id)
}

function shuffleDeck(rng: () => number): Card[] {
  const deck = createDeck()
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = deck[i]
    deck[i] = deck[j]
    deck[j] = tmp
  }
  return deck
}

function dealNewRound(redealCount: number, rng: () => number): DouDizhuState {
  const deck = shuffleDeck(rng)
  const hands: [Card[], Card[], Card[]] = [
    sortCardsDesc(deck.slice(0, 17)),
    sortCardsDesc(deck.slice(17, 34)),
    sortCardsDesc(deck.slice(34, 51))
  ]
  const bottomCards = sortCardsDesc(deck.slice(51, 54))
  const startingBidder = Math.floor(rng() * 3) % 3

  return {
    kind: 'doudizhu',
    phase: 'bidding',
    hands,
    bottomCards,
    bottomCardsRevealed: false,
    currentTurn: startingBidder,
    startingBidder,
    bids: [],
    highestBid: 0,
    highestBidder: null,
    redealCount,
    landlord: null,
    baseBid: 0,
    bombCount: 0,
    landlordPlayCount: 0,
    farmerPlayCount: 0,
    lastPlay: null,
    lastSeatAction: [null, null, null],
    passCount: 0,
    winnerRole: null,
    winnerSeat: null,
    spring: false,
    multiplier: 1,
    scoreDeltas: [0, 0, 0]
  }
}

function countByRank(cards: readonly Card[]): Map<number, number> {
  const counts = new Map<number, number>()
  for (const card of cards) {
    counts.set(card.rank, (counts.get(card.rank) ?? 0) + 1)
  }
  return counts
}

function isConsecutive(sortedAsc: number[]): boolean {
  for (let i = 1; i < sortedAsc.length; i++) {
    if (sortedAsc[i] !== sortedAsc[i - 1] + 1) return false
  }
  return true
}

/** Find all maximal or exact-length consecutive runs of length `runLen` with rank <= 14 (A). */
function findConsecutiveRuns(ranksAsc: number[], runLen: number): number[][] {
  const eligible = ranksAsc.filter((r) => r <= 14)
  const runs: number[][] = []
  for (let i = 0; i + runLen <= eligible.length; i++) {
    const slice = eligible.slice(i, i + runLen)
    if (isConsecutive(slice)) {
      runs.push(slice)
    }
  }
  return runs
}

/**
 * Classify a set of cards into its authoritative Dou Dizhu combo, or null if invalid.
 */
export function classifyCombo(cards: readonly Card[]): CardCombo | null {
  const n = cards.length
  if (n === 0) return null

  const counts = countByRank(cards)
  const ranksAsc = [...counts.keys()].sort((a, b) => a - b)

  // 1. Single
  if (n === 1) {
    return { type: 'single', mainRank: cards[0].rank, length: 1 }
  }

  // 2. Pair or Rocket
  if (n === 2) {
    if (counts.has(16) && counts.has(17)) {
      return { type: 'rocket', mainRank: 17, length: 2 }
    }
    if (ranksAsc.length === 1) {
      return { type: 'pair', mainRank: ranksAsc[0], length: 2 }
    }
    return null
  }

  // 3. Triple
  if (n === 3) {
    if (ranksAsc.length === 1) {
      return { type: 'triple', mainRank: ranksAsc[0], length: 3 }
    }
    return null
  }

  // 4. Bomb or Triple+1
  if (n === 4) {
    if (ranksAsc.length === 1) {
      return { type: 'bomb', mainRank: ranksAsc[0], length: 4 }
    }
    if (ranksAsc.length === 2) {
      const tripleRank = ranksAsc.find((r) => counts.get(r) === 3)
      if (tripleRank !== undefined) {
        return { type: 'triple_one', mainRank: tripleRank, length: 4 }
      }
    }
    return null
  }

  // 5. Triple+Pair
  if (n === 5 && ranksAsc.length === 2) {
    const tripleRank = ranksAsc.find((r) => counts.get(r) === 3)
    const pairRank = ranksAsc.find((r) => counts.get(r) === 2)
    if (tripleRank !== undefined && pairRank !== undefined) {
      return { type: 'triple_pair', mainRank: tripleRank, length: 5 }
    }
  }

  // 6. Straight (5..12 consecutive singles, max rank <= 14)
  if (n >= 5 && n <= 12 && ranksAsc.length === n) {
    if (ranksAsc[ranksAsc.length - 1] <= 14 && isConsecutive(ranksAsc)) {
      return { type: 'straight', mainRank: ranksAsc[0], length: n, chainLength: n }
    }
  }

  // 7. Pair straight (3+ consecutive pairs, max rank <= 14)
  if (n >= 6 && n % 2 === 0 && ranksAsc.length === n / 2) {
    if (
      ranksAsc[ranksAsc.length - 1] <= 14 &&
      ranksAsc.every((r) => counts.get(r) === 2) &&
      isConsecutive(ranksAsc)
    ) {
      return { type: 'pair_straight', mainRank: ranksAsc[0], length: n, chainLength: ranksAsc.length }
    }
  }

  // 8. Pure Airplane (2+ consecutive triples, max rank <= 14)
  if (n >= 6 && n % 3 === 0 && ranksAsc.length === n / 3) {
    if (
      ranksAsc[ranksAsc.length - 1] <= 14 &&
      ranksAsc.every((r) => counts.get(r) === 3) &&
      isConsecutive(ranksAsc)
    ) {
      return { type: 'airplane', mainRank: ranksAsc[0], length: n, chainLength: ranksAsc.length }
    }
  }

  // 9. Airplane with single wings (4*k cards, k >= 2)
  if (n >= 8 && n % 4 === 0) {
    const k = n / 4
    const tripleCandidates = ranksAsc.filter((r) => (counts.get(r) ?? 0) >= 3 && r <= 14)
    const runs = findConsecutiveRuns(tripleCandidates, k)
    if (runs.length > 0) {
      // Pick highest mainRank run if multiple (e.g. 333444555666)
      for (let idx = runs.length - 1; idx >= 0; idx--) {
        const run = runs[idx]
        const rem = new Map(counts)
        for (const r of run) {
          const left = (rem.get(r) ?? 0) - 3
          if (left === 0) rem.delete(r)
          else rem.set(r, left)
        }
        // Reject rocket as wings
        if (rem.has(16) && rem.has(17)) continue
        let remTotal = 0
        for (const c of rem.values()) remTotal += c
        if (remTotal === k) {
          return { type: 'airplane_single', mainRank: run[0], length: n, chainLength: k }
        }
      }
    }
  }

  // 10. Airplane with pair wings (5*k cards, k >= 2)
  if (n >= 10 && n % 5 === 0) {
    const k = n / 5
    const tripleCandidates = ranksAsc.filter((r) => (counts.get(r) ?? 0) >= 3 && r <= 14)
    const runs = findConsecutiveRuns(tripleCandidates, k)
    if (runs.length > 0) {
      for (let idx = runs.length - 1; idx >= 0; idx--) {
        const run = runs[idx]
        const rem = new Map(counts)
        for (const r of run) {
          const left = (rem.get(r) ?? 0) - 3
          if (left === 0) rem.delete(r)
          else rem.set(r, left)
        }
        // Remaining must all be pairs (even counts, e.g. 2 or 4)
        let pairCount = 0
        let allEven = true
        for (const [r, c] of rem.entries()) {
          if (c % 2 !== 0 || r >= 16) {
            allEven = false
            break
          }
          pairCount += c / 2
        }
        if (allEven && pairCount === k) {
          return { type: 'airplane_pair', mainRank: run[0], length: n, chainLength: k }
        }
      }
    }
  }

  // 11. Four with two singles (6 cards)
  if (n === 6) {
    const quadRank = ranksAsc.find((r) => counts.get(r) === 4)
    if (quadRank !== undefined) {
      // Disallow rocket as the two kickers
      if (!(counts.has(16) && counts.has(17))) {
        return { type: 'four_two_single', mainRank: quadRank, length: 6 }
      }
    }
  }

  // 12. Four with two pairs (8 cards)
  if (n === 8) {
    const quadRanks = ranksAsc.filter((r) => counts.get(r) === 4)
    if (quadRanks.length === 1) {
      const quadRank = quadRanks[0]
      const others = ranksAsc.filter((r) => r !== quadRank)
      if (others.length === 2 && others.every((r) => counts.get(r) === 2)) {
        return { type: 'four_two_pair', mainRank: quadRank, length: 8 }
      }
    } else if (quadRanks.length === 2) {
      // Two quads can be played as four + two pairs (using higher quad as main)
      return { type: 'four_two_pair', mainRank: quadRanks[1], length: 8 }
    }
  }

  return null
}

/** True if `next` legally beats `prev` (or if `prev === null` on a free lead). */
export function canBeat(next: CardCombo, prev: CardCombo | null): boolean {
  if (!prev) return true
  if (next.type === 'rocket') return true
  if (prev.type === 'rocket') return false
  if (next.type === 'bomb') {
    if (prev.type !== 'bomb') return true
    return next.mainRank > prev.mainRank
  }
  if (prev.type === 'bomb') return false
  return (
    next.type === prev.type &&
    next.length === prev.length &&
    next.mainRank > prev.mainRank
  )
}

function finalizeLandlord(state: DouDizhuState, landlordSeat: number, bid: number): DouDizhuState {
  const nextHands: [Card[], Card[], Card[]] = [
    [...state.hands[0]],
    [...state.hands[1]],
    [...state.hands[2]]
  ]
  nextHands[landlordSeat] = sortCardsDesc([...nextHands[landlordSeat], ...state.bottomCards])

  return {
    ...state,
    phase: 'playing',
    hands: nextHands,
    bottomCardsRevealed: true,
    landlord: landlordSeat,
    baseBid: bid,
    multiplier: bid,
    currentTurn: landlordSeat,
    lastPlay: null,
    lastSeatAction: [null, null, null],
    passCount: 0
  }
}

// ============================================================================
// Hint & Bot Move Generation
// ============================================================================

function groupHandByRankAsc(hand: readonly Card[]): Array<{ rank: number; cards: Card[] }> {
  const map = new Map<number, Card[]>()
  for (const card of hand) {
    const arr = map.get(card.rank)
    if (arr) arr.push(card)
    else map.set(card.rank, [card])
  }
  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([rank, cards]) => ({ rank, cards }))
}

function findLowestKickers(
  groups: Array<{ rank: number; cards: Card[] }>,
  excludeRanks: Set<number>,
  count: number,
  asPairs: boolean
): Card[] | null {
  const picked: Card[] = []
  if (asPairs) {
    // Prefer natural pairs first (count === 2), then triples
    const pairSources = [
      ...groups.filter((g) => !excludeRanks.has(g.rank) && g.cards.length === 2),
      ...groups.filter((g) => !excludeRanks.has(g.rank) && g.cards.length === 3)
    ]
    for (const g of pairSources) {
      if (picked.length / 2 >= count) break
      picked.push(g.cards[0], g.cards[1])
    }
    return picked.length === count * 2 ? picked : null
  } else {
    // Prefer natural singles first, then pairs, then triples (avoid breaking bombs or jokers if possible)
    const ordered = [
      ...groups.filter((g) => !excludeRanks.has(g.rank) && g.cards.length === 1 && g.rank < 16),
      ...groups.filter((g) => !excludeRanks.has(g.rank) && g.cards.length === 2),
      ...groups.filter((g) => !excludeRanks.has(g.rank) && g.cards.length === 3),
      ...groups.filter((g) => !excludeRanks.has(g.rank) && g.cards.length === 1 && g.rank >= 16)
    ]
    for (const g of ordered) {
      for (const card of g.cards) {
        if (picked.length >= count) break
        // Avoid picking both jokers together as wings
        if (card.rank === 17 && picked.some((p) => p.rank === 16)) continue
        picked.push(card)
      }
      if (picked.length >= count) break
    }
    return picked.length === count ? picked : null
  }
}

/**
 * Generate ordered legal beating moves for `hand` against `targetCombo` (or leading plays if null).
 * Used for both UI Hint button and AI bot.
 */
export function findBeatingMoves(hand: readonly Card[], targetCombo: CardCombo | null): Card[][] {
  const groups = groupHandByRankAsc(hand)
  const moves: Card[][] = []

  const addIfValid = (cards: Card[]) => {
    const combo = classifyCombo(cards)
    if (combo && canBeat(combo, targetCombo)) {
      moves.push(cards)
    }
  }

  // Free lead: suggest smart structured leads (straight -> pair_straight -> airplane -> triple+wing -> pair -> single -> bomb -> rocket)
  if (!targetCombo) {
    // Entire hand in one play? Instant win!
    const whole = classifyCombo(hand)
    if (whole) {
      moves.push([...hand])
    }

    // Try straights of length >= 5 using non-bomb cards
    const singleRanks = groups.filter((g) => g.rank <= 14 && g.cards.length < 4)
    for (let i = 0; i < singleRanks.length; i++) {
      const seq: Card[] = [singleRanks[i].cards[0]]
      let prev = singleRanks[i].rank
      for (let j = i + 1; j < singleRanks.length; j++) {
        if (singleRanks[j].rank === prev + 1) {
          seq.push(singleRanks[j].cards[0])
          prev = singleRanks[j].rank
          if (seq.length >= 5) {
            addIfValid([...seq])
          }
        } else {
          break
        }
      }
    }

    // Try pair straights (3+ consecutive pairs)
    const pairRanks = groups.filter((g) => g.rank <= 14 && g.cards.length >= 2 && g.cards.length < 4)
    for (let i = 0; i < pairRanks.length; i++) {
      const seq: Card[] = [pairRanks[i].cards[0], pairRanks[i].cards[1]]
      let prev = pairRanks[i].rank
      for (let j = i + 1; j < pairRanks.length; j++) {
        if (pairRanks[j].rank === prev + 1) {
          seq.push(pairRanks[j].cards[0], pairRanks[j].cards[1])
          prev = pairRanks[j].rank
          if (seq.length >= 6) {
            addIfValid([...seq])
          }
        } else {
          break
        }
      }
    }

    // Triples (with single or pair kicker first)
    for (const g of groups) {
      if (g.cards.length === 3) {
        const exclude = new Set([g.rank])
        const kicker1 = findLowestKickers(groups, exclude, 1, false)
        if (kicker1) addIfValid([...g.cards, ...kicker1])
        const kicker2 = findLowestKickers(groups, exclude, 1, true)
        if (kicker2) addIfValid([...g.cards, ...kicker2])
        addIfValid([...g.cards])
      }
    }

    // Pairs (natural pairs first)
    for (const g of groups) {
      if (g.cards.length === 2) addIfValid([...g.cards])
    }

    // Singles (natural singles first)
    for (const g of groups) {
      if (g.cards.length === 1) addIfValid([g.cards[0]])
    }

    // Fallback: lowest single from any group
    if (groups.length > 0) {
      addIfValid([groups[0].cards[0]])
    }

    // Bombs & Rocket last
    for (const g of groups) {
      if (g.cards.length === 4) addIfValid([...g.cards])
    }
    const sj = hand.find((c) => c.rank === 16)
    const bj = hand.find((c) => c.rank === 17)
    if (sj && bj) addIfValid([sj, bj])

    return deduplicateMoves(moves)
  }

  // Response to an existing play
  if (targetCombo.type === 'rocket') return []

  const t = targetCombo.type
  if (t === 'single') {
    // Prefer exact singles first, then break pairs/triples (avoid breaking bombs)
    for (const preferredLen of [1, 2, 3]) {
      for (const g of groups) {
        if (g.cards.length === preferredLen && g.rank > targetCombo.mainRank) {
          addIfValid([g.cards[0]])
        }
      }
    }
  } else if (t === 'pair') {
    for (const preferredLen of [2, 3]) {
      for (const g of groups) {
        if (g.cards.length === preferredLen && g.rank > targetCombo.mainRank) {
          addIfValid([g.cards[0], g.cards[1]])
        }
      }
    }
  } else if (t === 'triple' || t === 'triple_one' || t === 'triple_pair') {
    for (const g of groups) {
      if (g.cards.length === 3 && g.rank > targetCombo.mainRank) {
        if (t === 'triple') {
          addIfValid([...g.cards])
        } else {
          const kickers = findLowestKickers(groups, new Set([g.rank]), 1, t === 'triple_pair')
          if (kickers) addIfValid([...g.cards, ...kickers])
        }
      }
    }
  } else if (t === 'straight') {
    const needLen = targetCombo.length
    const usable = groups.filter((g) => g.rank > targetCombo.mainRank && g.rank <= 14)
    const runs = findConsecutiveRuns(
      usable.map((g) => g.rank),
      needLen
    )
    const byRank = new Map(usable.map((g) => [g.rank, g.cards]))
    for (const run of runs) {
      addIfValid(run.map((r) => byRank.get(r)![0]))
    }
  } else if (t === 'pair_straight') {
    const needPairs = targetCombo.length / 2
    const usable = groups.filter((g) => g.rank > targetCombo.mainRank && g.rank <= 14 && g.cards.length >= 2)
    const runs = findConsecutiveRuns(
      usable.map((g) => g.rank),
      needPairs
    )
    const byRank = new Map(usable.map((g) => [g.rank, g.cards]))
    for (const run of runs) {
      const cards: Card[] = []
      for (const r of run) {
        const arr = byRank.get(r)!
        cards.push(arr[0], arr[1])
      }
      addIfValid(cards)
    }
  } else if (t === 'airplane' || t === 'airplane_single' || t === 'airplane_pair') {
    const k = targetCombo.chainLength ?? (t === 'airplane' ? targetCombo.length / 3 : t === 'airplane_single' ? targetCombo.length / 4 : targetCombo.length / 5)
    const usable = groups.filter((g) => g.rank > targetCombo.mainRank && g.rank <= 14 && g.cards.length >= 3)
    const runs = findConsecutiveRuns(
      usable.map((g) => g.rank),
      k
    )
    const byRank = new Map(usable.map((g) => [g.rank, g.cards]))
    for (const run of runs) {
      const core: Card[] = []
      for (const r of run) {
        const arr = byRank.get(r)!
        core.push(arr[0], arr[1], arr[2])
      }
      if (t === 'airplane') {
        addIfValid(core)
      } else {
        const kickers = findLowestKickers(groups, new Set(run), k, t === 'airplane_pair')
        if (kickers) addIfValid([...core, ...kickers])
      }
    }
  } else if (t === 'four_two_single' || t === 'four_two_pair') {
    for (const g of groups) {
      if (g.cards.length === 4 && g.rank > targetCombo.mainRank) {
        const kickers = findLowestKickers(groups, new Set([g.rank]), 2, t === 'four_two_pair')
        if (kickers) addIfValid([...g.cards, ...kickers])
      }
    }
  }

  // Bombs (only larger if target is bomb)
  for (const g of groups) {
    if (g.cards.length === 4) {
      if (t !== 'bomb' || g.rank > targetCombo.mainRank) {
        addIfValid([...g.cards])
      }
    }
  }

  // Rocket always beats everything else
  const sj = hand.find((c) => c.rank === 16)
  const bj = hand.find((c) => c.rank === 17)
  if (sj && bj) {
    addIfValid([sj, bj])
  }

  return deduplicateMoves(moves)
}

function deduplicateMoves(moves: Card[][]): Card[][] {
  const seen = new Set<string>()
  const out: Card[][] = []
  for (const m of moves) {
    const key = m
      .map((c) => c.id)
      .sort((a, b) => a - b)
      .join(',')
    if (!seen.has(key)) {
      seen.add(key)
      out.push(sortCardsDesc(m))
    }
  }
  return out
}

function evaluateHandBidStrength(hand: readonly Card[]): number {
  let score = 0
  const counts = countByRank(hand)
  if (counts.has(17)) score += 4
  if (counts.has(16)) score += 3
  score += (counts.get(15) ?? 0) * 2
  score += (counts.get(14) ?? 0) * 1
  for (const [, c] of counts.entries()) {
    if (c === 4) score += 5
  }
  return score
}

export const doudizhuModule: GameModule<DouDizhuState, DouDizhuPublicState, DouDizhuAction> = {
  kind: 'doudizhu',
  displayName: '斗地主',
  minPlayers: 3,
  maxPlayers: 3,
  turnTimeoutMs: 45_000,

  initState(options?: GameInitOptions): DouDizhuState {
    const rng = options?.rng ?? Math.random
    return dealNewRound(0, rng)
  },

  validateAction(state: DouDizhuState, seat: number, action: DouDizhuAction): ActionValidationResult {
    if (state.phase === 'finished') {
      return { ok: false, error: '本局已结束' }
    }
    if (seat < 0 || seat > 2) {
      return { ok: false, error: '无效的座位号' }
    }
    if (state.currentTurn !== seat) {
      return { ok: false, error: '还没轮到你操作' }
    }
    if (!action || typeof action !== 'object') {
      return { ok: false, error: '无效操作' }
    }

    if (state.phase === 'bidding') {
      if (action.type !== 'bid') {
        return { ok: false, error: '当前处于叫地主阶段' }
      }
      if (![0, 1, 2, 3].includes(action.score)) {
        return { ok: false, error: '叫分必须是 0/1/2/3' }
      }
      if (action.score > 0 && action.score <= state.highestBid) {
        return { ok: false, error: `叫分必须高于当前最高分 (${state.highestBid} 分)` }
      }
      return { ok: true }
    }

    // Playing phase
    if (action.type === 'pass') {
      if (!state.lastPlay || state.lastPlay.seat === seat) {
        return { ok: false, error: '你是本轮首出玩家，不能不出' }
      }
      return { ok: true }
    }

    if (action.type !== 'play') {
      return { ok: false, error: '出牌阶段只能选择出牌或不出' }
    }

    if (!Array.isArray(action.cardIds) || action.cardIds.length === 0) {
      return { ok: false, error: '请选择要出的牌' }
    }

    const hand = state.hands[seat]
    const handMap = new Map(hand.map((c) => [c.id, c]))
    const uniqueIds = new Set<number>()
    const chosen: Card[] = []
    for (const id of action.cardIds) {
      if (uniqueIds.has(id)) {
        return { ok: false, error: '包含重复的牌' }
      }
      const card = handMap.get(id)
      if (!card) {
        return { ok: false, error: '你没有这张手牌' }
      }
      uniqueIds.add(id)
      chosen.push(card)
    }

    const combo = classifyCombo(chosen)
    if (!combo) {
      return { ok: false, error: '所选牌型不合法' }
    }

    const targetCombo =
      state.lastPlay && state.lastPlay.seat !== seat ? state.lastPlay.combo : null
    if (!canBeat(combo, targetCombo)) {
      return { ok: false, error: '你的牌型压不过上家的牌' }
    }

    return { ok: true }
  },

  applyAction(state: DouDizhuState, seat: number, action: DouDizhuAction): DouDizhuState {
    const check = this.validateAction(state, seat, action)
    if (!check.ok) {
      throw new Error(check.error ?? '无效操作')
    }

    if (state.phase === 'bidding' && action.type === 'bid') {
      const nextBids = [...state.bids, { seat, score: action.score }]
      const nextSeatAction: [string | null, string | null, string | null] = [...state.lastSeatAction]
      nextSeatAction[seat] = action.score === 0 ? '不叫' : `${action.score}分`

      let highestBid = state.highestBid
      let highestBidder = state.highestBidder
      if (action.score > highestBid) {
        highestBid = action.score
        highestBidder = seat
      }

      const updated: DouDizhuState = {
        ...state,
        bids: nextBids,
        highestBid,
        highestBidder,
        lastSeatAction: nextSeatAction
      }

      // Immediate landlord on 3 points
      if (action.score === 3) {
        return finalizeLandlord(updated, seat, 3)
      }

      // All 3 players have spoken
      if (nextBids.length >= 3) {
        if (highestBidder !== null && highestBid > 0) {
          return finalizeLandlord(updated, highestBidder, highestBid)
        }
        // All passed -> redeal up to 3 times, then assign startingBidder with bid 1
        if (state.redealCount < 3) {
          return dealNewRound(state.redealCount + 1, Math.random)
        }
        return finalizeLandlord(updated, state.startingBidder, 1)
      }

      return {
        ...updated,
        currentTurn: (seat + 1) % 3
      }
    }

    if (action.type === 'pass') {
      const nextPassCount = state.passCount + 1
      const nextSeatAction: [string | null, string | null, string | null] = [...state.lastSeatAction]
      nextSeatAction[seat] = '不出'

      if (nextPassCount >= 2 && state.lastPlay) {
        return {
          ...state,
          currentTurn: state.lastPlay.seat,
          lastPlay: null,
          passCount: 0,
          lastSeatAction: [null, null, null]
        }
      }

      return {
        ...state,
        currentTurn: (seat + 1) % 3,
        passCount: nextPassCount,
        lastSeatAction: nextSeatAction
      }
    }

    // Play cards
    if (action.type !== 'play') {
      throw new Error('无效操作')
    }
    const idSet = new Set(action.cardIds)
    const playedCards = sortCardsDesc(state.hands[seat].filter((c) => idSet.has(c.id)))
    const remainingHand = state.hands[seat].filter((c) => !idSet.has(c.id))
    const combo = classifyCombo(playedCards)!

    const nextHands: [Card[], Card[], Card[]] = [
      seat === 0 ? remainingHand : [...state.hands[0]],
      seat === 1 ? remainingHand : [...state.hands[1]],
      seat === 2 ? remainingHand : [...state.hands[2]]
    ]

    const isBombOrRocket = combo.type === 'bomb' || combo.type === 'rocket'
    const nextBombCount = state.bombCount + (isBombOrRocket ? 1 : 0)
    const nextLandlordPlayCount = state.landlordPlayCount + (seat === state.landlord ? 1 : 0)
    const nextFarmerPlayCount = state.farmerPlayCount + (seat !== state.landlord ? 1 : 0)

    const nextSeatAction: [string | null, string | null, string | null] =
      !state.lastPlay || state.lastPlay.seat === seat
        ? [null, null, null]
        : [...state.lastSeatAction]
    nextSeatAction[seat] = formatComboName(combo.type)

    const nextLastPlay: DouDizhuPlayRecord = {
      seat,
      cards: playedCards,
      combo
    }

    // Win check!
    if (remainingHand.length === 0) {
      const winnerRole: 'landlord' | 'farmers' = seat === state.landlord ? 'landlord' : 'farmers'
      const spring =
        (winnerRole === 'landlord' && nextFarmerPlayCount === 0) ||
        (winnerRole === 'farmers' && nextLandlordPlayCount <= 1)
      const multiplier = state.baseBid * Math.pow(2, nextBombCount) * (spring ? 2 : 1)
      const scoreDeltas: [number, number, number] = [0, 0, 0]
      for (let s = 0; s < 3; s++) {
        if (s === state.landlord) {
          scoreDeltas[s] = winnerRole === 'landlord' ? 2 * multiplier : -2 * multiplier
        } else {
          scoreDeltas[s] = winnerRole === 'farmers' ? multiplier : -multiplier
        }
      }

      return {
        ...state,
        phase: 'finished',
        hands: nextHands,
        bombCount: nextBombCount,
        landlordPlayCount: nextLandlordPlayCount,
        farmerPlayCount: nextFarmerPlayCount,
        lastPlay: nextLastPlay,
        lastSeatAction: nextSeatAction,
        passCount: 0,
        winnerRole,
        winnerSeat: seat,
        spring,
        multiplier,
        scoreDeltas
      }
    }

    return {
      ...state,
      hands: nextHands,
      bombCount: nextBombCount,
      landlordPlayCount: nextLandlordPlayCount,
      farmerPlayCount: nextFarmerPlayCount,
      currentTurn: (seat + 1) % 3,
      lastPlay: nextLastPlay,
      lastSeatAction: nextSeatAction,
      passCount: 0,
      multiplier: state.baseBid * Math.pow(2, nextBombCount)
    }
  },

  maskStateForPlayer(state: DouDizhuState, seat: number): DouDizhuPublicState {
    const isSeatedPlayer = seat >= 0 && seat <= 2
    const isFinished = state.phase === 'finished'

    return {
      kind: 'doudizhu',
      phase: state.phase,
      mySeat: isSeatedPlayer ? seat : -1,
      myHand: isSeatedPlayer ? state.hands[seat].map((c) => ({ ...c })) : [],
      handCounts: [state.hands[0].length, state.hands[1].length, state.hands[2].length],
      bottomCards: state.bottomCardsRevealed ? state.bottomCards.map((c) => ({ ...c })) : [],
      bottomCardsRevealed: state.bottomCardsRevealed,
      currentTurn: state.currentTurn,
      bids: state.bids.map((b) => ({ ...b })),
      highestBid: state.highestBid,
      highestBidder: state.highestBidder,
      redealCount: state.redealCount,
      landlord: state.landlord,
      baseBid: state.baseBid,
      bombCount: state.bombCount,
      lastPlay: state.lastPlay
        ? {
            seat: state.lastPlay.seat,
            cards: state.lastPlay.cards.map((c) => ({ ...c })),
            combo: { ...state.lastPlay.combo }
          }
        : null,
      lastSeatAction: [...state.lastSeatAction] as [string | null, string | null, string | null],
      passCount: state.passCount,
      winnerRole: state.winnerRole,
      winnerSeat: state.winnerSeat,
      spring: state.spring,
      multiplier: state.multiplier,
      scoreDeltas: [...state.scoreDeltas] as [number, number, number],
      revealedHands: isFinished
        ? [
            state.hands[0].map((c) => ({ ...c })),
            state.hands[1].map((c) => ({ ...c })),
            state.hands[2].map((c) => ({ ...c }))
          ]
        : null
    }
  },

  getBotAction(state: DouDizhuState, seat: number): DouDizhuAction | null {
    if (state.phase === 'finished' || state.currentTurn !== seat) return null

    const hand = state.hands[seat]

    if (state.phase === 'bidding') {
      const strength = evaluateHandBidStrength(hand)
      let desired: 0 | 1 | 2 | 3 = 0
      if (strength >= 11) desired = 3
      else if (strength >= 8) desired = 2
      else if (strength >= 5) desired = 1
      if (desired > state.highestBid) {
        return { type: 'bid', score: desired }
      }
      return { type: 'bid', score: 0 }
    }

    const isFreeLead = !state.lastPlay || state.lastPlay.seat === seat
    if (isFreeLead) {
      const candidates = findBeatingMoves(hand, null)
      if (candidates.length === 0) return null
      return { type: 'play', cardIds: candidates[0].map((c) => c.id) }
    }

    // Teammate awareness: if both me and lastPlay.seat are farmers, avoid crushing a strong teammate
    const lastSeat = state.lastPlay!.seat
    const isMyTeam =
      state.landlord !== null && seat !== state.landlord && lastSeat !== state.landlord
    if (isMyTeam) {
      const teammateLeft = state.hands[lastSeat].length
      if (teammateLeft <= 2 || state.lastPlay!.combo.mainRank >= 14) {
        return { type: 'pass' }
      }
    }

    const candidates = findBeatingMoves(hand, state.lastPlay!.combo)
    if (candidates.length === 0) {
      return { type: 'pass' }
    }

    // Avoid wasting a bomb/rocket early unless opponent is low on cards or we can almost win
    const best = candidates[0]
    const bestCombo = classifyCombo(best)!
    const oppCardsLeft = state.hands[lastSeat].length
    if (
      (bestCombo.type === 'bomb' || bestCombo.type === 'rocket') &&
      oppCardsLeft > 4 &&
      hand.length > best.length + 2 &&
      !isMyTeam
    ) {
      return { type: 'pass' }
    }

    return { type: 'play', cardIds: best.map((c) => c.id) }
  },

  getTimeoutAction(state: DouDizhuState, seat: number): DouDizhuAction | null {
    if (state.phase === 'finished' || state.currentTurn !== seat) return null
    if (state.phase === 'bidding') {
      return { type: 'bid', score: 0 }
    }
    const isFreeLead = !state.lastPlay || state.lastPlay.seat === seat
    if (!isFreeLead) {
      return { type: 'pass' }
    }
    // Free lead timeout: play smallest single card
    const hand = state.hands[seat]
    if (hand.length === 0) return null
    const smallest = hand[hand.length - 1]
    return { type: 'play', cardIds: [smallest.id] }
  },

  getCurrentTurn(state: DouDizhuState): number | null {
    return state.phase === 'finished' ? null : state.currentTurn
  },

  isFinished(state: DouDizhuState): boolean {
    return state.phase === 'finished'
  }
}
