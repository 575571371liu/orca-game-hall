import type { GameKind, HallUiSnapshot, RoomSummary } from '../shared/types'

export interface LobbyActions {
  onSetNickname(nickname: string): void
  onStartHost(): void
  onStopHost(): void
  onJoinInvite(inviteCode: string): void
  onDisconnect(): void
  onCopyInvite(code: string): void
  onCreateRoom(game: GameKind, name: string, fillBots: boolean): void
  onJoinRoom(roomId: string, spectate: boolean): void
}

export interface LobbyDraftState {
  nicknameInput: string
  inviteInput: string
  createGame: GameKind
  roomNameInput: string
  fillBots: boolean
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function formatGameLabel(game: GameKind): string {
  return game === 'gomoku' ? '五子棋' : '斗地主'
}

function formatRoomStatus(status: RoomSummary['status']): { text: string; tone: string } {
  if (status === 'playing') return { text: '对局中', tone: 'success' }
  if (status === 'finished') return { text: '已结算', tone: 'accent' }
  return { text: '等待中', tone: 'warn' }
}

export function renderLobbyView(
  snapshot: HallUiSnapshot,
  draft: LobbyDraftState,
  actions: LobbyActions
): HTMLElement {
  const root = el('div', 'gh-list')

  // 1. Nickname + LAN Security Identity Card
  const identityCard = el('div', 'gh-card')
  const idHeader = el('div', 'gh-card-header')
  idHeader.append(
    el('span', 'gh-section-title', '玩家昵称 & 内网安全模式'),
    el('span', 'gh-badge', '仅内网 · 零外网')
  )

  const nickRow = el('div', 'gh-row-nowrap')
  const nickInput = el('input', 'gh-input gh-grow')
  nickInput.dataset.field = 'nickname'
  nickInput.type = 'text'
  nickInput.maxLength = 24
  nickInput.placeholder = '输入你的显示昵称'
  nickInput.value = draft.nicknameInput
  nickInput.addEventListener('input', () => {
    draft.nicknameInput = nickInput.value
  })
  nickInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') actions.onSetNickname(draft.nicknameInput)
  })

  const saveNickBtn = el('button', 'gh-btn sm', '保存')
  saveNickBtn.type = 'button'
  saveNickBtn.addEventListener('click', () => actions.onSetNickname(draft.nicknameInput))
  nickRow.append(nickInput, saveNickBtn)

  identityCard.append(idHeader, nickRow)
  root.append(identityCard)

  // 2. Connection / Host Card
  const netCard = el('div', 'gh-card')
  const netHeader = el('div', 'gh-card-header')
  netHeader.append(el('span', 'gh-section-title', '内网直连大厅'))

  if (snapshot.mode === 'disconnected') {
    netHeader.append(el('span', 'gh-badge', '未连接'))
    netCard.append(netHeader)

    const hostRow = el('div', 'gh-row')
    const startHostBtn = el('button', 'gh-btn primary gh-grow', '开启内网大厅 (当房主)')
    startHostBtn.type = 'button'
    startHostBtn.addEventListener('click', () => actions.onStartHost())
    hostRow.append(startHostBtn)

    const joinLabel = el('div', 'gh-muted', '或输入同事发来的邀请短码 (IP:端口#PIN)：')
    const joinRow = el('div', 'gh-row-nowrap')
    const inviteInput = el('input', 'gh-input gh-grow gh-mono')
    inviteInput.dataset.field = 'invite'
    inviteInput.type = 'text'
    inviteInput.placeholder = '192.168.x.x:48291#A7K9M2'
    inviteInput.value = draft.inviteInput
    inviteInput.addEventListener('input', () => {
      draft.inviteInput = inviteInput.value
    })
    inviteInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') actions.onJoinInvite(draft.inviteInput)
    })

    const joinBtn = el('button', 'gh-btn sm', '加入')
    joinBtn.type = 'button'
    joinBtn.addEventListener('click', () => actions.onJoinInvite(draft.inviteInput))
    joinRow.append(inviteInput, joinBtn)

    const policyNote = el(
      'div',
      'gh-muted',
      '仅允许 RFC 1918 内网地址 (10/172.16-31/192.168) 与本机环回，默认关闭广播扫描，房间和聊天仅存内存。'
    )

    netCard.append(hostRow, joinLabel, joinRow, policyNote)
    root.append(netCard)
    return root
  }

  // Hosting or Joined state
  if (snapshot.mode === 'hosting' && snapshot.hostInfo) {
    netHeader.append(el('span', 'gh-badge accent', `主机 :${snapshot.hostInfo.port}`))
    netCard.append(netHeader)

    const endpoints = snapshot.hostInfo.inviteEndpoints
    const tip = el(
      'div',
      'gh-muted',
      endpoints.length > 0
        ? '复制以下内网短码发给同局域网同事（需校验 PIN）：'
        : '未检测到局域网私有网卡，可使用本机环回短码本地测试：'
    )
    netCard.append(tip)

    const codesToShow =
      endpoints.length > 0
        ? endpoints.map((ep) => ({
            label: `${ep.interfaceName}`,
            code: ep.inviteCode
          }))
        : [{ label: 'loopback', code: snapshot.hostInfo.loopbackInviteCode }]

    for (const item of codesToShow) {
      const row = el('div', 'gh-invite-row')
      const left = el('div', 'gh-row-nowrap gh-grow')
      left.style.minWidth = '0'
      left.append(el('span', 'gh-badge', item.label), el('span', 'gh-invite-code', item.code))

      const copyBtn = el('button', 'gh-btn sm', '复制短码')
      copyBtn.type = 'button'
      copyBtn.addEventListener('click', () => actions.onCopyInvite(item.code))
      row.append(left, copyBtn)
      netCard.append(row)
    }

    const ctrlRow = el('div', 'gh-row')
    const stopBtn = el('button', 'gh-btn danger sm', '关闭内网大厅 (清空内存)')
    stopBtn.type = 'button'
    stopBtn.addEventListener('click', () => actions.onStopHost())
    ctrlRow.append(
      stopBtn,
      el('span', 'gh-muted', `在线 ${snapshot.players.length} 人`)
    )
    netCard.append(ctrlRow)
  } else if (snapshot.connectedTarget) {
    netHeader.append(el('span', 'gh-badge success', '已连大厅'))
    netCard.append(netHeader)

    const infoRow = el('div', 'gh-invite-row')
    infoRow.append(
      el('span', 'gh-invite-code', snapshot.connectedTarget.inviteCode),
      el('span', 'gh-muted', `在线 ${snapshot.players.length} 人`)
    )
    const leaveBtn = el('button', 'gh-btn danger sm', '断开连接')
    leaveBtn.type = 'button'
    leaveBtn.addEventListener('click', () => actions.onDisconnect())
    netCard.append(infoRow, leaveBtn)
  }
  root.append(netCard)

  // 3. Create Room Card
  const createCard = el('div', 'gh-card')
  const createHeader = el('div', 'gh-card-header')
  createHeader.append(el('span', 'gh-section-title', '创建对局房间'))

  const gameRow = el('div', 'gh-row-nowrap')
  const gomokuBtn = el(
    'button',
    `gh-btn gh-grow ${draft.createGame === 'gomoku' ? 'primary' : ''}`,
    '五子棋 (2人)'
  )
  gomokuBtn.type = 'button'
  gomokuBtn.addEventListener('click', () => {
    draft.createGame = 'gomoku'
    actions.onCreateRoom('gomoku', draft.roomNameInput, draft.fillBots)
  })

  const ddzBtn = el(
    'button',
    `gh-btn gh-grow ${draft.createGame === 'doudizhu' ? 'primary' : ''}`,
    '斗地主 (3人)'
  )
  ddzBtn.type = 'button'
  ddzBtn.addEventListener('click', () => {
    draft.createGame = 'doudizhu'
    actions.onCreateRoom('doudizhu', draft.roomNameInput, draft.fillBots)
  })
  gameRow.append(gomokuBtn, ddzBtn)

  const optRow = el('div', 'gh-row-nowrap')
  const roomInput = el('input', 'gh-input gh-grow')
  roomInput.dataset.field = 'roomName'
  roomInput.type = 'text'
  roomInput.maxLength = 32
  roomInput.placeholder = '房间名（可选，留空自动命名）'
  roomInput.value = draft.roomNameInput
  roomInput.addEventListener('input', () => {
    draft.roomNameInput = roomInput.value
  })

  const botLabel = el('label', 'gh-row-nowrap gh-muted')
  botLabel.style.cursor = 'pointer'
  botLabel.style.whiteSpace = 'nowrap'
  const botCheck = el('input')
  botCheck.type = 'checkbox'
  botCheck.checked = draft.fillBots
  botCheck.addEventListener('change', () => {
    draft.fillBots = botCheck.checked
  })
  botLabel.append(botCheck, document.createTextNode('AI 补位'))
  optRow.append(roomInput, botLabel)

  createCard.append(createHeader, optRow, gameRow)
  root.append(createCard)

  // 4. Live Room List Card
  const roomsCard = el('div', 'gh-card')
  const roomsHeader = el('div', 'gh-card-header')
  roomsHeader.append(
    el('span', 'gh-section-title', `房间列表 (${snapshot.rooms.length})`)
  )
  roomsCard.append(roomsHeader)

  if (snapshot.rooms.length === 0) {
    roomsCard.append(el('div', 'gh-muted', '暂无房间，点击上方按钮开一桌五子棋或斗地主吧。'))
  } else {
    const list = el('div', 'gh-list')
    for (const room of snapshot.rooms) {
      const item = el('div', 'gh-room-item')
      const left = el('div', 'gh-grow')
      left.style.minWidth = '0'

      const topLine = el('div', 'gh-row')
      const st = formatRoomStatus(room.status)
      topLine.append(
        el('strong', '', room.name),
        el('span', 'gh-badge accent', formatGameLabel(room.game)),
        el('span', `gh-badge ${st.tone}`, st.text)
      )

      const filled = room.seats.filter((s) => s.playerId !== null).length
      const subLine = el(
        'div',
        'gh-muted',
        `座位 ${filled}/${room.seats.length}${room.spectatorCount > 0 ? ` · 观战 ${room.spectatorCount}` : ''}`
      )
      left.append(topLine, subLine)

      const right = el('div', 'gh-row-nowrap')
      const hasOpenSeat = room.status !== 'playing' && filled < room.seats.length
      if (hasOpenSeat) {
        const joinBtn = el('button', 'gh-btn primary sm', '入座')
        joinBtn.type = 'button'
        joinBtn.addEventListener('click', () => actions.onJoinRoom(room.id, false))
        right.append(joinBtn)
      }
      const watchBtn = el('button', 'gh-btn sm', '观战')
      watchBtn.type = 'button'
      watchBtn.addEventListener('click', () => actions.onJoinRoom(room.id, true))
      right.append(watchBtn)

      item.append(left, right)
      list.append(item)
    }
    roomsCard.append(list)
  }
  root.append(roomsCard)

  // 5. Online Players Card
  const playersCard = el('div', 'gh-card')
  const pHeader = el('div', 'gh-card-header')
  pHeader.append(el('span', 'gh-section-title', `在线同事 (${snapshot.players.length})`))
  const pList = el('div', 'gh-row')
  for (const p of snapshot.players) {
    const label = `${p.nickname}${p.id === snapshot.myPlayerId ? ' (我)' : ''}${p.isHost ? ' · 主机' : ''}`
    pList.append(el('span', `gh-badge ${p.id === snapshot.myPlayerId ? 'accent' : ''}`, label))
  }
  playersCard.append(pHeader, pList)
  root.append(playersCard)

  return root
}
