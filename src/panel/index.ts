import '../protocol'
import type { GameAction, GameKind, HallUiSnapshot, RoomDetail } from '../shared/types'
import { renderChatDrawer, type ChatDrawerState } from './render-chat'
import { renderDouDizhuView, type DouDizhuViewState } from './render-doudizhu'
import { renderGomokuView } from './render-gomoku'
import { renderLobbyView, type LobbyDraftState } from './render-lobby'
import { PANEL_CSS } from './styles'

// Inject self-contained styles (uses Orca's live --orca-* CSS variables; zero external requests).
const styleEl = document.createElement('style')
styleEl.textContent = PANEL_CSS
document.head.append(styleEl)

const rootShell = document.createElement('div')
rootShell.className = 'gh-shell'
document.body.append(rootShell)

let snapshot: HallUiSnapshot | null = null
let transientError: string | null = null
let toastTimer: ReturnType<typeof setTimeout> | null = null
let toastEl: HTMLElement | null = null

const lobbyDraft: LobbyDraftState = {
  nicknameInput: '',
  inviteInput: '',
  createGame: 'gomoku',
  roomNameInput: '',
  fillBots: false
}

const ddzViewState: DouDizhuViewState = {
  selectedIds: new Set<number>(),
  hintIndex: 0
}

const chatDrawer: ChatDrawerState = {
  open: false,
  draft: '',
  lastSeenCount: 0
}

let lastRoomId: string | null = null

function showToast(message: string): void {
  if (toastTimer) {
    clearTimeout(toastTimer)
    toastTimer = null
  }
  if (toastEl) {
    toastEl.remove()
    toastEl = null
  }
  const node = document.createElement('div')
  node.className = 'gh-toast'
  node.textContent = message
  document.body.append(node)
  toastEl = node
  toastTimer = setTimeout(() => {
    node.remove()
    if (toastEl === node) toastEl = null
  }, 2200)
}

async function copyText(text: string): Promise<void> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text)
      showToast(`已复制短码: ${text}`)
      return
    }
  } catch {
    // Fallback below
  }
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.append(ta)
  ta.select()
  document.execCommand('copy')
  ta.remove()
  showToast(`已复制短码: ${text}`)
}

async function callWorker<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    transientError = null
    const result = await fn()
    return result
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    transientError = message
    render()
    return null
  }
}

function applySnapshot(next: HallUiSnapshot): void {
  const prevNick = snapshot?.nickname ?? ''
  snapshot = next
  if (!lobbyDraft.nicknameInput || lobbyDraft.nicknameInput === prevNick) {
    lobbyDraft.nicknameInput = next.nickname
  }

  const nextRoomId = next.currentRoom?.id ?? null
  if (nextRoomId !== lastRoomId) {
    lastRoomId = nextRoomId
    ddzViewState.selectedIds.clear()
    ddzViewState.hintIndex = 0
    chatDrawer.lastSeenCount = next.currentRoom?.chat.length ?? 0
  }

  document.documentElement.dataset.compact = next.settings.compactMode ? 'true' : 'false'
  render()
}

function renderRoomStaging(room: RoomDetail, snap: HallUiSnapshot): HTMLElement {
  const card = document.createElement('div')
  card.className = 'gh-card'

  const header = document.createElement('div')
  header.className = 'gh-card-header'
  const title = document.createElement('strong')
  title.textContent = `${room.name} · ${room.game === 'gomoku' ? '五子棋' : '斗地主'}`
  const status = document.createElement('span')
  status.className = 'gh-badge warn'
  status.textContent = '等待开始'
  header.append(title, status)
  card.append(header)

  const isHost = room.hostPlayerId === snap.myPlayerId
  const grid = document.createElement('div')
  grid.className = 'gh-seat-grid'

  for (const seat of room.seats) {
    const sCard = document.createElement('div')
    const isMe = seat.playerId === snap.myPlayerId
    sCard.className = `gh-seat-card ${isMe ? 'me' : ''}`

    const sTop = document.createElement('div')
    sTop.className = 'gh-card-header'
    const label = document.createElement('span')
    label.className = 'gh-muted'
    label.textContent =
      room.game === 'gomoku'
        ? seat.seatIndex === 0
          ? '黑棋 · 座1'
          : '白棋 · 座2'
        : `座位 ${seat.seatIndex + 1}`

    const stateBadge = document.createElement('span')
    stateBadge.className = seat.playerId ? (seat.ready ? 'gh-badge success' : 'gh-badge') : 'gh-badge'
    stateBadge.textContent = seat.playerId ? (seat.isBot ? 'AI 就绪' : seat.ready ? '已准备' : '未准备') : '空位'
    sTop.append(label, stateBadge)

    const name = document.createElement('strong')
    name.textContent = seat.nickname ? `${seat.nickname}${isMe ? ' (我)' : ''}` : '等待加入…'
    sCard.append(sTop, name)

    if (isHost && seat.playerId === null) {
      const addBotBtn = document.createElement('button')
      addBotBtn.type = 'button'
      addBotBtn.className = 'gh-btn sm'
      addBotBtn.textContent = '+ 填充 AI'
      addBotBtn.addEventListener('click', () => {
        void callWorker(() => orca.plugin.request('room.addBot', { seatIndex: seat.seatIndex })).then(
          (res) => res && applySnapshot(res)
        )
      })
      sCard.append(addBotBtn)
    } else if (isHost && seat.isBot) {
      const rmBotBtn = document.createElement('button')
      rmBotBtn.type = 'button'
      rmBotBtn.className = 'gh-btn ghost sm'
      rmBotBtn.textContent = '移除 AI'
      rmBotBtn.addEventListener('click', () => {
        void callWorker(() => orca.plugin.request('room.removeBot', { seatIndex: seat.seatIndex })).then(
          (res) => res && applySnapshot(res)
        )
      })
      sCard.append(rmBotBtn)
    }

    grid.append(sCard)
  }
  card.append(grid)

  const ctrlRow = document.createElement('div')
  ctrlRow.className = 'gh-row'
  const mySeat = room.seats.find((s) => s.playerId === snap.myPlayerId)

  if (mySeat) {
    const readyBtn = document.createElement('button')
    readyBtn.type = 'button'
    readyBtn.className = 'gh-btn'
    readyBtn.textContent = mySeat.ready ? '取消准备' : '准备'
    readyBtn.addEventListener('click', () => {
      void callWorker(() => orca.plugin.request('room.ready', { ready: !mySeat.ready })).then(
        (res) => res && applySnapshot(res)
      )
    })
    ctrlRow.append(readyBtn)
  }

  if (isHost) {
    const allFilled = room.seats.every((s) => s.playerId !== null)
    const allReady = room.seats.every((s) => s.isBot || s.ready)
    const startBtn = document.createElement('button')
    startBtn.type = 'button'
    startBtn.className = 'gh-btn primary gh-grow'
    startBtn.disabled = !allFilled || !allReady
    startBtn.textContent = allFilled ? '开始对局' : '等待坐满或填充 AI'
    startBtn.addEventListener('click', () => {
      void callWorker(() => orca.plugin.request('room.start', undefined)).then(
        (res) => res && applySnapshot(res)
      )
    })
    ctrlRow.append(startBtn)
  }

  card.append(ctrlRow)
  return card
}

function render(): void {
  // Preserve input focus & caret position across live LAN state pushes
  const activeEl = document.activeElement
  const focusedField =
    activeEl instanceof HTMLInputElement && activeEl.dataset.field
      ? {
          field: activeEl.dataset.field,
          start: activeEl.selectionStart,
          end: activeEl.selectionEnd
        }
      : null

  rootShell.innerHTML = ''
  const snap = snapshot

  // 1. Topbar
  const topbar = document.createElement('div')
  topbar.className = 'gh-topbar'

  const titleGroup = document.createElement('div')
  titleGroup.className = 'gh-title-group'
  const dot = document.createElement('span')
  let dotClass = 'gh-dot'
  if (snap?.connectionStatus === 'error') dotClass += ' error'
  else if (snap?.connectionStatus === 'reconnecting') dotClass += ' warning'
  else if (snap?.mode === 'hosting') dotClass += ' hosting'
  else if (snap?.mode === 'joined') dotClass += ' connected'
  dot.className = dotClass

  const title = document.createElement('span')
  title.className = 'gh-title'
  title.textContent = snap?.settings.compactMode
    ? 'lan-hall'
    : snap?.currentRoom
      ? snap.currentRoom.name
      : 'Orca Game Hall'
  titleGroup.append(dot, title)

  const topActions = document.createElement('div')
  topActions.className = 'gh-topbar-actions'

  if (snap?.currentRoom) {
    const backBtn = document.createElement('button')
    backBtn.type = 'button'
    backBtn.className = 'gh-btn ghost sm'
    backBtn.textContent = '退出房间'
    backBtn.addEventListener('click', () => {
      void callWorker(() => orca.plugin.request('room.leave', undefined)).then(
        (res) => res && applySnapshot(res)
      )
    })
    topActions.append(backBtn)
  }

  const compactBtn = document.createElement('button')
  compactBtn.type = 'button'
  compactBtn.className = `gh-btn sm ${snap?.settings.compactMode ? 'primary' : 'ghost'}`
  compactBtn.title = '一键切换低存在感极简界面模式'
  compactBtn.textContent = snap?.settings.compactMode ? '标准' : '极简'
  compactBtn.addEventListener('click', () => {
    const nextCompact = !(snap?.settings.compactMode ?? false)
    void callWorker(() =>
      orca.plugin.request('hall.setCompactMode', { compactMode: nextCompact })
    ).then((res) => res && applySnapshot(res))
  })
  topActions.append(compactBtn)

  topbar.append(titleGroup, topActions)
  rootShell.append(topbar)

  // 2. Main Scroll Area
  const main = document.createElement('div')
  main.className = 'gh-main'

  const errorMessage = transientError || snap?.lastError || null
  if (errorMessage) {
    const banner = document.createElement('div')
    banner.className = 'gh-error-banner'
    const text = document.createElement('span')
    text.textContent = errorMessage
    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'gh-btn ghost sm'
    closeBtn.textContent = '×'
    closeBtn.addEventListener('click', () => {
      transientError = null
      if (snapshot) snapshot = { ...snapshot, lastError: null }
      render()
    })
    banner.append(text, closeBtn)
    main.append(banner)
  }

  if (!snap) {
    const loading = document.createElement('div')
    loading.className = 'gh-muted'
    loading.textContent = '正在连接本地 Game Hall Worker…'
    main.append(loading)
    rootShell.append(main)
    restoreFocus(focusedField)
    return
  }

  if (!snap.currentRoom) {
    main.append(
      renderLobbyView(snap, lobbyDraft, {
        onSetNickname(nickname) {
          void callWorker(() => orca.plugin.request('hall.setNickname', { nickname })).then((res) => {
            if (res) {
              applySnapshot(res)
              showToast(`昵称已更新为 ${res.nickname}`)
            }
          })
        },
        onStartHost() {
          void callWorker(() => orca.plugin.request('hall.hostStart', {})).then((res) => {
            if (res) {
              applySnapshot(res)
              showToast('内网大厅已开启')
            }
          })
        },
        onStopHost() {
          void callWorker(() => orca.plugin.request('hall.hostStop', undefined)).then((res) => {
            if (res) {
              applySnapshot(res)
              showToast('内网大厅已关闭')
            }
          })
        },
        onJoinInvite(inviteCode) {
          void callWorker(() => orca.plugin.request('hall.join', { inviteCode })).then((res) => {
            if (res) {
              applySnapshot(res)
              showToast('已加入内网大厅')
            }
          })
        },
        onDisconnect() {
          void callWorker(() => orca.plugin.request('hall.disconnect', undefined)).then((res) => {
            if (res) {
              applySnapshot(res)
              showToast('已断开连接')
            }
          })
        },
        onCopyInvite(code) {
          void copyText(code)
        },
        onCreateRoom(game: GameKind, name: string, fillBots: boolean) {
          void callWorker(() =>
            orca.plugin.request('room.create', {
              game,
              name: name.trim() || undefined,
              fillBots
            })
          ).then((res) => res && applySnapshot(res))
        },
        onJoinRoom(roomId: string, spectate: boolean) {
          void callWorker(() => orca.plugin.request('room.join', { roomId, spectate })).then(
            (res) => res && applySnapshot(res)
          )
        }
      })
    )
    rootShell.append(main)
    restoreFocus(focusedField)
    return
  }

  // Inside a room
  const room = snap.currentRoom
  if (room.status === 'waiting' || !room.gameState) {
    main.append(renderRoomStaging(room, snap))
  } else if (room.gameState.kind === 'gomoku') {
    main.append(
      renderGomokuView(room, room.gameState, snap.mySeatIndex, {
        onAction(action: GameAction) {
          void callWorker(() => orca.plugin.request('game.action', { action })).then(
            (res) => res && applySnapshot(res)
          )
        },
        onRematch() {
          void callWorker(() => orca.plugin.request('room.rematch', undefined)).then(
            (res) => res && applySnapshot(res)
          )
        }
      })
    )
  } else if (room.gameState.kind === 'doudizhu') {
    main.append(
      renderDouDizhuView(room, room.gameState, snap.mySeatIndex, ddzViewState, {
        onSelectionChange() {
          render()
        },
        onAction(action: GameAction) {
          void callWorker(() => orca.plugin.request('game.action', { action })).then(
            (res) => res && applySnapshot(res)
          )
        },
        onRematch() {
          void callWorker(() => orca.plugin.request('room.rematch', undefined)).then(
            (res) => res && applySnapshot(res)
          )
        }
      })
    )
  }

  rootShell.append(main)

  // 3. Ephemeral Room Chat Drawer
  rootShell.append(
    renderChatDrawer(
      room.chat,
      snap.myPlayerId,
      chatDrawer,
      () => {
        chatDrawer.open = !chatDrawer.open
        if (chatDrawer.open) {
          chatDrawer.lastSeenCount = room.chat.length
        }
        render()
      },
      (text) => {
        void callWorker(() => orca.plugin.request('chat.send', { text })).then(
          (res) => res && applySnapshot(res)
        )
      }
    )
  )

  restoreFocus(focusedField)
}

function restoreFocus(
  focused: { field: string; start: number | null; end: number | null } | null
): void {
  if (!focused) return
  const next = rootShell.querySelector<HTMLInputElement>(
    `input[data-field="${focused.field}"]`
  )
  if (!next) return
  next.focus()
  if (focused.start !== null && focused.end !== null) {
    try {
      next.setSelectionRange(focused.start, focused.end)
    } catch {
      // Ignore if input type does not support selection range
    }
  }
}

// Subscribe to worker push events & theme changes
orca.plugin.on('hall.state', (next) => {
  applySnapshot(next)
})

orca.plugin.on('hall.error', (err) => {
  transientError = err.message
  render()
})

orca.plugin.on('hall.focus', () => {
  showToast('Orca Game Hall 已就绪')
})

orca.on('theme', () => {
  render()
})

// Initial bootstrap
render()
void callWorker(() => orca.plugin.request('hall.getState', undefined)).then((res) => {
  if (res) applySnapshot(res)
})
