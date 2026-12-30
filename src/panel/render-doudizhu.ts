import {
  canBeat,
  classifyCombo,
  findBeatingMoves,
  formatCardRank,
  formatCardSuit,
  formatComboName,
  type Card,
  type DouDizhuAction,
  type DouDizhuPublicState
} from '../shared/games/doudizhu'
import type { RoomDetail } from '../shared/types'

export interface DouDizhuViewState {
  selectedIds: Set<number>
  hintIndex: number
}

export interface DouDizhuViewActions {
  onSelectionChange(): void
  onAction(action: DouDizhuAction): void
  onRematch(): void
}

function isRedCard(card: Card): boolean {
  return card.suit === 'H' || card.suit === 'D' || card.rank === 17
}

function renderMiniCard(card: Card): HTMLElement {
  const el = document.createElement('span')
  el.className = `gh-mini-card ${isRedCard(card) ? 'red' : ''}`
  if (card.rank >= 16) {
    el.textContent = formatCardRank(card.rank)
  } else {
    el.textContent = `${formatCardSuit(card.suit)}${formatCardRank(card.rank)}`
  }
  return el
}

function renderBackCard(): HTMLElement {
  const el = document.createElement('span')
  el.className = 'gh-mini-card back'
  el.textContent = '?'
  return el
}

export function renderDouDizhuView(
  room: RoomDetail,
  state: DouDizhuPublicState,
  mySeatIndex: number | null,
  viewState: DouDizhuViewState,
  actions: DouDizhuViewActions
): HTMLElement {
  const root = document.createElement('div')
  root.className = 'gh-ddz-table'

  // Prune any selected card IDs no longer present in myHand
  const myCardIdSet = new Set(state.myHand.map((c) => c.id))
  for (const id of [...viewState.selectedIds]) {
    if (!myCardIdSet.has(id)) {
      viewState.selectedIds.delete(id)
    }
  }

  const isSeated = mySeatIndex !== null && mySeatIndex >= 0 && mySeatIndex <= 2
  const isMyTurn = state.phase !== 'finished' && isSeated && state.currentTurn === mySeatIndex

  // 1. Top Info Bar: Bottom Cards + Multiplier + Phase
  const topCard = document.createElement('div')
  topCard.className = 'gh-card'

  const metaRow = document.createElement('div')
  metaRow.className = 'gh-card-header'

  const phaseBadge = document.createElement('span')
  phaseBadge.className = isMyTurn ? 'gh-badge warn' : 'gh-badge accent'
  if (state.phase === 'bidding') {
    phaseBadge.textContent = isMyTurn ? '轮到你叫地主' : '叫地主阶段'
  } else if (state.phase === 'playing') {
    phaseBadge.textContent = isMyTurn ? '轮到你出牌' : '对局进行中'
  } else {
    phaseBadge.textContent = '本局已结算'
  }

  const multBadge = document.createElement('span')
  multBadge.className = 'gh-badge'
  multBadge.textContent =
    state.baseBid > 0
      ? `底分 ${state.baseBid} · ×${state.multiplier}${state.bombCount > 0 ? ` · 炸弹×${state.bombCount}` : ''}`
      : `当前最高叫分 ${state.highestBid}`

  metaRow.append(phaseBadge, multBadge)

  const bottomRow = document.createElement('div')
  bottomRow.className = 'gh-row'
  const bottomLabel = document.createElement('span')
  bottomLabel.className = 'gh-muted'
  bottomLabel.textContent = '底牌:'
  bottomRow.append(bottomLabel)

  const bottomCardsWrap = document.createElement('div')
  bottomCardsWrap.className = 'gh-cards-inline'
  if (state.bottomCardsRevealed && state.bottomCards.length === 3) {
    for (const c of state.bottomCards) {
      bottomCardsWrap.append(renderMiniCard(c))
    }
  } else {
    bottomCardsWrap.append(renderBackCard(), renderBackCard(), renderBackCard())
  }
  bottomRow.append(bottomCardsWrap)

  topCard.append(metaRow, bottomRow)
  root.append(topCard)

  // 2. Opponents Row (relative to mySeat, or seats 0/1/2 if spectating)
  const oppSeats = isSeated
    ? [(mySeatIndex + 2) % 3, (mySeatIndex + 1) % 3] // Left = previous player, Right = next player
    : [0, 1, 2]

  const oppGrid = document.createElement('div')
  oppGrid.className = 'gh-ddz-opponents'
  if (!isSeated) {
    oppGrid.style.gridTemplateColumns = 'repeat(3, 1fr)'
  }

  for (const sIdx of oppSeats) {
    const seat = room.seats[sIdx]
    const isTurn = state.phase !== 'finished' && state.currentTurn === sIdx
    const card = document.createElement('div')
    card.className = `gh-seat-card ${isTurn ? 'turn' : ''}`

    const head = document.createElement('div')
    head.className = 'gh-card-header'
    const nameEl = document.createElement('strong')
    nameEl.style.overflow = 'hidden'
    nameEl.style.textOverflow = 'ellipsis'
    nameEl.style.whiteSpace = 'nowrap'
    nameEl.textContent = seat?.nickname ?? `座位 ${sIdx + 1}`

    const roleEl = document.createElement('span')
    if (state.landlord === sIdx) {
      roleEl.className = 'gh-badge warn'
      roleEl.textContent = '地主'
    } else if (state.landlord !== null) {
      roleEl.className = 'gh-badge'
      roleEl.textContent = '农民'
    } else {
      roleEl.className = 'gh-badge'
      roleEl.textContent = seat?.isBot ? 'AI' : `座${sIdx + 1}`
    }
    head.append(nameEl, roleEl)

    const info = document.createElement('div')
    info.className = 'gh-row'
    const countBadge = document.createElement('span')
    countBadge.className = state.handCounts[sIdx] <= 2 ? 'gh-badge warn' : 'gh-badge'
    countBadge.textContent = `剩 ${state.handCounts[sIdx]} 张`
    info.append(countBadge)

    const actText = state.lastSeatAction[sIdx]
    if (actText) {
      const actBadge = document.createElement('span')
      actBadge.className = 'gh-muted'
      actBadge.textContent = actText
      info.append(actBadge)
    }

    card.append(head, info)
    oppGrid.append(card)
  }
  root.append(oppGrid)

  // 3. Center Trick Stage (or Settlement Banner)
  if (state.phase === 'finished') {
    const settle = document.createElement('div')
    settle.className = 'gh-settlement'

    const didIWin =
      isSeated &&
      ((state.winnerRole === 'landlord' && mySeatIndex === state.landlord) ||
        (state.winnerRole === 'farmers' && mySeatIndex !== state.landlord))

    const headline = document.createElement('strong')
    headline.style.fontSize = '13px'
    const roleLabel = state.winnerRole === 'landlord' ? '地主获胜！' : '农民获胜！'
    headline.textContent = isSeated
      ? `${didIWin ? '胜利' : '惜败'} · ${roleLabel}${state.spring ? ' (春天 ×2!)' : ''}`
      : `${roleLabel}${state.spring ? ' (春天 ×2!)' : ''}`

    const scoreList = document.createElement('div')
    scoreList.className = 'gh-list'
    for (let s = 0; s < 3; s++) {
      const row = document.createElement('div')
      row.className = 'gh-card-header'
      const label = document.createElement('span')
      label.textContent = `${room.seats[s]?.nickname ?? `座${s + 1}`} (${s === state.landlord ? '地主' : '农民'})`
      const delta = state.scoreDeltas[s]
      const deltaBadge = document.createElement('span')
      deltaBadge.className = delta >= 0 ? 'gh-badge success' : 'gh-badge'
      deltaBadge.textContent = delta >= 0 ? `+${delta}` : `${delta}`
      row.append(label, deltaBadge)
      scoreList.append(row)
    }

    settle.append(headline, scoreList)

    if (isSeated) {
      const rematchBtn = document.createElement('button')
      rematchBtn.type = 'button'
      rematchBtn.className = 'gh-btn primary'
      rematchBtn.textContent = '再来一局'
      rematchBtn.addEventListener('click', () => {
        viewState.selectedIds.clear()
        viewState.hintIndex = 0
        actions.onRematch()
      })
      settle.append(rematchBtn)
    }

    root.append(settle)
  } else {
    const stage = document.createElement('div')
    stage.className = 'gh-ddz-stage'

    if (state.phase === 'bidding') {
      const turnSeat = room.seats[state.currentTurn]
      const text = document.createElement('div')
      text.className = 'gh-muted'
      text.textContent = isMyTurn
        ? '请选择叫分（叫分最高者成为地主并获得 3 张底牌）'
        : `等待 ${turnSeat?.nickname ?? '玩家'} 叫地主…`
      stage.append(text)
      if (state.bids.length > 0) {
        const bidsRow = document.createElement('div')
        bidsRow.className = 'gh-row'
        for (const b of state.bids) {
          const bName = room.seats[b.seat]?.nickname ?? `座${b.seat + 1}`
          const chip = document.createElement('span')
          chip.className = 'gh-badge'
          chip.textContent = `${bName}: ${b.score === 0 ? '不叫' : `${b.score}分`}`
          bidsRow.append(chip)
        }
        stage.append(bidsRow)
      }
    } else if (state.lastPlay) {
      const ownerName = room.seats[state.lastPlay.seat]?.nickname ?? `座${state.lastPlay.seat + 1}`
      const caption = document.createElement('div')
      caption.className = 'gh-muted'
      caption.textContent = `${ownerName}${state.lastPlay.seat === mySeatIndex ? ' (我)' : ''} 出牌 · ${formatComboName(state.lastPlay.combo.type)}`
      const cardsRow = document.createElement('div')
      cardsRow.className = 'gh-cards-inline'
      for (const c of state.lastPlay.cards) {
        cardsRow.append(renderMiniCard(c))
      }
      stage.append(caption, cardsRow)
    } else {
      const turnSeat = room.seats[state.currentTurn]
      const text = document.createElement('div')
      text.className = 'gh-muted'
      text.textContent = isMyTurn
        ? '本轮你先出牌，可出任意合法牌型'
        : `等待 ${turnSeat?.nickname ?? '玩家'} 首出…`
      stage.append(text)
    }

    root.append(stage)
  }

  // 4. Action Controls for Seated Player
  if (isSeated && state.phase === 'bidding') {
    const bidBar = document.createElement('div')
    bidBar.className = 'gh-row'
    bidBar.style.justifyContent = 'center'

    const options: Array<{ score: 0 | 1 | 2 | 3; label: string }> = [
      { score: 0, label: '不叫' },
      { score: 1, label: '1分' },
      { score: 2, label: '2分' },
      { score: 3, label: '3分' }
    ]

    for (const opt of options) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `gh-btn ${opt.score === 3 ? 'primary' : ''}`
      btn.textContent = opt.label
      btn.disabled = !isMyTurn || (opt.score > 0 && opt.score <= state.highestBid)
      btn.addEventListener('click', () => {
        actions.onAction({ type: 'bid', score: opt.score })
      })
      bidBar.append(btn)
    }
    root.append(bidBar)
  } else if (isSeated && state.phase === 'playing') {
    const targetCombo =
      state.lastPlay && state.lastPlay.seat !== mySeatIndex ? state.lastPlay.combo : null
    const selectedCards = state.myHand.filter((c) => viewState.selectedIds.has(c.id))
    const selectedCombo = selectedCards.length > 0 ? classifyCombo(selectedCards) : null
    const canPlaySelected = Boolean(isMyTurn && selectedCombo && canBeat(selectedCombo, targetCombo))

    const actBar = document.createElement('div')
    actBar.className = 'gh-row'
    actBar.style.justifyContent = 'center'

    const playBtn = document.createElement('button')
    playBtn.type = 'button'
    playBtn.className = 'gh-btn primary'
    playBtn.disabled = !canPlaySelected
    playBtn.textContent = selectedCombo ? `出牌 · ${formatComboName(selectedCombo.type)}` : '出牌'
    playBtn.addEventListener('click', () => {
      const ids = selectedCards.map((c) => c.id)
      viewState.selectedIds.clear()
      viewState.hintIndex = 0
      actions.onAction({ type: 'play', cardIds: ids })
    })

    const hintBtn = document.createElement('button')
    hintBtn.type = 'button'
    hintBtn.className = 'gh-btn'
    hintBtn.disabled = !isMyTurn
    hintBtn.textContent = '提示'
    hintBtn.addEventListener('click', () => {
      const candidates = findBeatingMoves(state.myHand, targetCombo)
      if (candidates.length === 0) {
        if (targetCombo) {
          actions.onAction({ type: 'pass' })
        }
        return
      }
      const chosen = candidates[viewState.hintIndex % candidates.length]
      viewState.hintIndex = (viewState.hintIndex + 1) % candidates.length
      viewState.selectedIds.clear()
      for (const c of chosen) viewState.selectedIds.add(c.id)
      actions.onSelectionChange()
    })

    const clearBtn = document.createElement('button')
    clearBtn.type = 'button'
    clearBtn.className = 'gh-btn sm'
    clearBtn.disabled = viewState.selectedIds.size === 0
    clearBtn.textContent = '重选'
    clearBtn.addEventListener('click', () => {
      viewState.selectedIds.clear()
      actions.onSelectionChange()
    })

    const passBtn = document.createElement('button')
    passBtn.type = 'button'
    passBtn.className = 'gh-btn'
    passBtn.disabled = !isMyTurn || targetCombo === null
    passBtn.textContent = '不出'
    passBtn.addEventListener('click', () => {
      viewState.selectedIds.clear()
      viewState.hintIndex = 0
      actions.onAction({ type: 'pass' })
    })

    actBar.append(playBtn, hintBtn, clearBtn, passBtn)
    root.append(actBar)
  }

  // 5. My Hand Section
  if (isSeated) {
    const handHeader = document.createElement('div')
    handHeader.className = 'gh-card-header'
    const myRole =
      state.landlord === null
        ? '待定'
        : state.landlord === mySeatIndex
          ? '地主'
          : '农民'
    const leftTitle = document.createElement('span')
    leftTitle.className = 'gh-section-title'
    leftTitle.textContent = `我的手牌 (${state.myHand.length} 张 · ${myRole})`
    handHeader.append(leftTitle)

    if (isMyTurn) {
      const turnChip = document.createElement('span')
      turnChip.className = 'gh-badge warn'
      turnChip.textContent = '你的回合'
      handHeader.append(turnChip)
    }

    const handWrap = document.createElement('div')
    handWrap.className = 'gh-hand-wrap'

    const cardsRow = document.createElement('div')
    cardsRow.className = 'gh-hand-cards'

    for (const card of state.myHand) {
      const btn = document.createElement('button')
      btn.type = 'button'
      const isSelected = viewState.selectedIds.has(card.id)
      btn.className = `gh-card-btn ${isRedCard(card) ? 'red' : ''} ${isSelected ? 'selected' : ''}`

      if (card.rank >= 16) {
        const jText = document.createElement('span')
        jText.className = 'gh-card-joker'
        jText.textContent = formatCardRank(card.rank)
        btn.append(jText)
      } else {
        const rankSpan = document.createElement('span')
        rankSpan.textContent = formatCardRank(card.rank)
        const suitSpan = document.createElement('span')
        suitSpan.className = 'gh-card-suit'
        suitSpan.textContent = formatCardSuit(card.suit)
        btn.append(rankSpan, suitSpan)
      }

      btn.addEventListener('click', () => {
        if (viewState.selectedIds.has(card.id)) {
          viewState.selectedIds.delete(card.id)
        } else {
          viewState.selectedIds.add(card.id)
        }
        actions.onSelectionChange()
      })
      cardsRow.append(btn)
    }

    handWrap.append(cardsRow)
    root.append(handHeader, handWrap)
  }

  return root
}
