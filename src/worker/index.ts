import { randomUUID } from 'node:crypto'
import { userInfo } from 'node:os'
import type { OrcaWorkerApi } from 'orca/worker'
import '../protocol'
import { getGameModule } from '../shared/game-module'
import { parseInviteCode } from '../shared/network-policy'
import type {
  ConnectionMode,
  ConnectionStatus,
  HallSettings,
  HallUiSnapshot,
  HostSessionInfo
} from '../shared/types'
import { LanHallClient, type LanHallClientState } from './lan-client'
import { LanHallHost } from './lan-host'

const STORAGE_PLAYER_ID_KEY = 'localPlayerId'
const POST_THROTTLE_MS = 45

class GameHallWorkerController {
  private readonly orca: OrcaWorkerApi
  private host: LanHallHost | null = null
  private client: LanHallClient | null = null
  private mode: ConnectionMode = 'disconnected'
  private settings: HallSettings = {
    nickname: '',
    preferredPort: 0,
    turnNotifications: true,
    compactMode: false
  }
  private playerId = ''
  private lastError: string | null = null
  private lastNotifiedTurnKey: string | null = null

  private postTimer: ReturnType<typeof setTimeout> | null = null
  private lastPostAt = 0
  private pendingPost = false
  private disposed = false

  constructor(orca: OrcaWorkerApi) {
    this.orca = orca
  }

  async init(): Promise<void> {
    await this.loadPlayerId()
    await this.loadSettings()

    this.orca.settings.onDidChange(() => {
      void this.handleSettingsChanged()
    })

    this.registerCommands()
    this.registerPanelHandlers()
    this.updateStatusBar()
  }

  async dispose(): Promise<void> {
    this.disposed = true
    if (this.postTimer) {
      clearTimeout(this.postTimer)
      this.postTimer = null
    }
    await this.stopAll()
  }

  private defaultOsUsername(): string {
    try {
      const name = userInfo().username.trim()
      if (name) return name.slice(0, 24)
    } catch {
      // ignore
    }
    return 'Player'
  }

  private getEffectiveNickname(): string {
    const configured = this.settings.nickname.trim()
    return configured ? configured.slice(0, 24) : this.defaultOsUsername()
  }

  private async loadPlayerId(): Promise<void> {
    try {
      const saved = await this.orca.storage.get(STORAGE_PLAYER_ID_KEY)
      if (typeof saved === 'string' && saved.trim().length > 0) {
        this.playerId = saved.trim()
        return
      }
      this.playerId = randomUUID()
      await this.orca.storage.set(STORAGE_PLAYER_ID_KEY, this.playerId)
    } catch {
      this.playerId = randomUUID()
    }
  }

  private async loadSettings(): Promise<void> {
    try {
      const [nickname, preferredPort, turnNotifications, compactMode] = await Promise.all([
        this.orca.settings.get('nickname'),
        this.orca.settings.get('preferredPort'),
        this.orca.settings.get('turnNotifications'),
        this.orca.settings.get('compactMode')
      ])
      this.settings = {
        nickname: typeof nickname === 'string' ? nickname.trim().slice(0, 24) : '',
        preferredPort:
          typeof preferredPort === 'number' && Number.isInteger(preferredPort) && preferredPort >= 0 && preferredPort <= 65535
            ? preferredPort
            : 0,
        turnNotifications: typeof turnNotifications === 'boolean' ? turnNotifications : true,
        compactMode: typeof compactMode === 'boolean' ? compactMode : false
      }
    } catch {
      // Use defaults when settings capability is not granted in minimal test mocks
    }
  }

  private async handleSettingsChanged(): Promise<void> {
    const prevName = this.getEffectiveNickname()
    await this.loadSettings()
    const nextName = this.getEffectiveNickname()
    if (this.client && nextName !== prevName) {
      this.client.setNickname(nextName)
    }
    this.schedulePushState()
  }

  private registerCommands(): void {
    this.orca.commands.register('game-hall.open', () => {
      this.orca.panels.post('hall.focus', { reason: 'command' })
      const snap = this.buildSnapshot()
      if (snap.mode === 'hosting' && snap.hostInfo) {
        const primary =
          snap.hostInfo.inviteEndpoints[0]?.inviteCode ?? snap.hostInfo.loopbackInviteCode
        return `Orca Game Hall 主机运行中 (${primary}) · 请点击右侧边栏 Game Hall 面板进行对战`
      }
      if (snap.mode === 'joined' && snap.connectedTarget) {
        return `Orca Game Hall 已连接 (${snap.connectedTarget.inviteCode}) · 请点击右侧边栏 Game Hall 面板`
      }
      return 'Orca Game Hall 未连接 · 点击右侧边栏 Game Hall 面板开启内网大厅或输入短码加入'
    })

    this.orca.commands.register('game-hall.toggle-compact', async () => {
      const next = !this.settings.compactMode
      this.settings = { ...this.settings, compactMode: next }
      try {
        await this.orca.settings.set('compactMode', next)
      } catch {
        // ignore if settings write unavailable
      }
      this.schedulePushState()
      return next ? 'Orca Game Hall: 已切换至极简模式' : 'Orca Game Hall: 已切换至标准模式'
    })
  }

  private registerPanelHandlers(): void {
    this.orca.panels.handle('hall.getState', async () => this.buildSnapshot())

    this.orca.panels.handle('hall.setNickname', async (input) => {
      const cleaned = (input?.nickname ?? '').trim().slice(0, 24)
      this.settings = { ...this.settings, nickname: cleaned }
      try {
        await this.orca.settings.set('nickname', cleaned)
      } catch {
        // ignore
      }
      if (this.client) {
        this.client.setNickname(this.getEffectiveNickname())
      }
      this.schedulePushState()
      return this.buildSnapshot()
    })

    this.orca.panels.handle('hall.setCompactMode', async (input) => {
      const compactMode = Boolean(input?.compactMode)
      this.settings = { ...this.settings, compactMode }
      try {
        await this.orca.settings.set('compactMode', compactMode)
      } catch {
        // ignore
      }
      this.schedulePushState()
      return this.buildSnapshot()
    })

    this.orca.panels.handle('hall.hostStart', async (input) => {
      await this.startHosting(input?.port)
      return this.buildSnapshot()
    })

    this.orca.panels.handle('hall.hostStop', async () => {
      await this.stopAll()
      this.schedulePushState()
      this.updateStatusBar()
      return this.buildSnapshot()
    })

    this.orca.panels.handle('hall.join', async (input) => {
      await this.joinHall(input?.inviteCode ?? '')
      return this.buildSnapshot()
    })

    this.orca.panels.handle('hall.disconnect', async () => {
      await this.stopAll()
      this.schedulePushState()
      this.updateStatusBar()
      return this.buildSnapshot()
    })

    this.orca.panels.handle('room.create', async (input) => {
      this.requireClient().send({
        type: 'room_create',
        game: input.game,
        name: input.name,
        fillBots: input.fillBots
      })
      return this.buildSnapshot()
    })

    this.orca.panels.handle('room.join', async (input) => {
      this.requireClient().send({
        type: 'room_join',
        roomId: input.roomId,
        spectate: input.spectate
      })
      return this.buildSnapshot()
    })

    this.orca.panels.handle('room.leave', async () => {
      this.requireClient().send({ type: 'room_leave' })
      return this.buildSnapshot()
    })

    this.orca.panels.handle('room.ready', async (input) => {
      this.requireClient().send({ type: 'room_ready', ready: Boolean(input?.ready) })
      return this.buildSnapshot()
    })

    this.orca.panels.handle('room.addBot', async (input) => {
      this.requireClient().send({ type: 'room_add_bot', seatIndex: input?.seatIndex })
      return this.buildSnapshot()
    })

    this.orca.panels.handle('room.removeBot', async (input) => {
      this.requireClient().send({ type: 'room_remove_bot', seatIndex: input.seatIndex })
      return this.buildSnapshot()
    })

    this.orca.panels.handle('room.start', async () => {
      this.requireClient().send({ type: 'room_start' })
      return this.buildSnapshot()
    })

    this.orca.panels.handle('room.rematch', async () => {
      this.requireClient().send({ type: 'room_rematch' })
      return this.buildSnapshot()
    })

    this.orca.panels.handle('game.action', async (input) => {
      this.requireClient().send({ type: 'game_action', action: input.action })
      return this.buildSnapshot()
    })

    this.orca.panels.handle('chat.send', async (input) => {
      this.requireClient().send({ type: 'chat_send', text: input.text })
      return this.buildSnapshot()
    })
  }

  private requireClient(): LanHallClient {
    if (!this.client) {
      throw new Error('请先开启内网大厅或加入同事的大厅')
    }
    return this.client
  }

  private async startHosting(requestedPort?: number): Promise<void> {
    await this.stopAll()
    this.lastError = null

    const rawPort = requestedPort ?? this.settings.preferredPort
    const port = rawPort >= 1024 && rawPort <= 65535 ? rawPort : 0

    const host = new LanHallHost({
      port,
      bindHost: '0.0.0.0',
      hostPlayerId: this.playerId
    })

    try {
      const info = await host.start()
      this.host = host
      this.mode = 'hosting'
      this.orca.log(
        `LAN Game Hall host started on port ${info.port} (${info.inviteEndpoints.length} private LAN interface(s))`
      )

      const client = this.createClient()
      this.client = client
      await client.connect('127.0.0.1', info.port, info.pin)
      this.schedulePushState()
      this.updateStatusBar()
    } catch (err) {
      await this.stopAll()
      this.lastError = err instanceof Error ? err.message : String(err)
      this.schedulePushState()
      this.updateStatusBar()
      throw err
    }
  }

  private async joinHall(inviteCode: string): Promise<void> {
    // Validate invite code and strict RFC 1918 / loopback allowlist BEFORE tearing down anything
    const parsed = parseInviteCode(inviteCode)

    await this.stopAll()
    this.lastError = null

    const client = this.createClient()
    this.client = client
    this.mode = 'joined'

    try {
      await client.connect(parsed.host, parsed.port, parsed.pin)
      this.orca.log(`Connected to LAN Game Hall at ${parsed.host}:${parsed.port}`)
      this.schedulePushState()
      this.updateStatusBar()
    } catch (err) {
      this.client?.disconnect()
      this.client = null
      this.mode = 'disconnected'
      this.lastError = err instanceof Error ? err.message : String(err)
      this.schedulePushState()
      this.updateStatusBar()
      throw err
    }
  }

  private createClient(): LanHallClient {
    const client = new LanHallClient(this.getEffectiveNickname(), {
      playerId: this.playerId,
      autoReconnect: true
    })

    client.on('update', (state: LanHallClientState) => {
      if (state.lastError) {
        this.lastError = state.lastError
      } else if (state.status === 'connected') {
        this.lastError = null
      }
      this.maybeNotifyMyTurn(state)
      this.updateStatusBar()
      this.schedulePushState()
    })

    client.on('server_error', (err: { code: string; message: string }) => {
      this.lastError = err.message
      this.orca.panels.post('hall.error', err)
      this.schedulePushState()
    })

    client.on('error', (err: { code: string; message: string }) => {
      this.lastError = err.message
      this.orca.panels.post('hall.error', err)
      this.schedulePushState()
    })

    return client
  }

  private async stopAll(): Promise<void> {
    this.lastNotifiedTurnKey = null
    if (this.client) {
      const c = this.client
      this.client = null
      c.removeAllListeners()
      c.disconnect()
    }
    if (this.host) {
      const h = this.host
      this.host = null
      await h.stop()
      this.orca.log('LAN Game Hall host stopped and ephemeral memory cleared')
    }
    this.mode = 'disconnected'
  }

  private maybeNotifyMyTurn(clientState: LanHallClientState): void {
    const room = clientState.currentRoom
    if (!room || room.status !== 'playing' || !room.gameState || clientState.mySeatIndex === null) {
      this.lastNotifiedTurnKey = null
      return
    }
    const mod = getGameModule(room.game)
    const turnSeat = mod.getCurrentTurn(room.gameState)
    if (turnSeat !== clientState.mySeatIndex) {
      this.lastNotifiedTurnKey = null
      return
    }

    const stepMarker =
      room.gameState.kind === 'gomoku'
        ? `g-${room.gameState.moveCount}`
        : `d-${room.gameState.phase}-${room.gameState.bids.length}-${room.gameState.lastPlay?.seat ?? 'n'}-${room.gameState.passCount}-${room.gameState.handCounts.join(',')}`
    const key = `${room.id}:${turnSeat}:${stepMarker}`
    if (key === this.lastNotifiedTurnKey) return
    this.lastNotifiedTurnKey = key

    if (!this.settings.turnNotifications) return
    void this.orca.host
      .call('notifications.show', {
        title: `轮到你了 · ${mod.displayName}`,
        body: `房间「${room.name}」正在等待你的操作`
      })
      .catch(() => {
        // Ignore notification permission / headless errors
      })
  }

  private updateStatusBar(): void {
    if (this.disposed) return
    const snap = this.buildSnapshot()
    let text = 'Game Hall'
    let tone: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' = 'neutral'
    let tooltip = 'Orca Game Hall — 纯内网零外网联机大厅'

    if (snap.connectionStatus === 'error') {
      text = 'Hall · 断开'
      tone = 'danger'
      tooltip = snap.lastError ?? '连接错误'
    } else if (snap.connectionStatus === 'reconnecting') {
      text = 'Hall · 重连中'
      tone = 'warning'
      tooltip = '正在尝试重连内网大厅…'
    } else if (snap.currentRoom) {
      const mod = getGameModule(snap.currentRoom.game)
      if (snap.currentRoom.status === 'playing' && snap.currentRoom.gameState) {
        const turnSeat = mod.getCurrentTurn(snap.currentRoom.gameState)
        if (snap.mySeatIndex !== null && turnSeat === snap.mySeatIndex) {
          text = `轮到你 · ${mod.displayName}`
          tone = 'warning'
        } else {
          text = `${mod.displayName} · 对局中`
          tone = 'success'
        }
      } else if (snap.currentRoom.status === 'finished') {
        text = `${mod.displayName} · 已结束`
        tone = 'accent'
      } else {
        const occupied = snap.currentRoom.seats.filter((s) => s.playerId !== null).length
        text = `${mod.displayName} ${occupied}/${snap.currentRoom.seats.length}`
        tone = 'accent'
      }
      tooltip = `房间: ${snap.currentRoom.name}`
    } else if (snap.mode === 'hosting' && snap.hostInfo) {
      text = `内网大厅 · ${snap.players.length}人`
      tone = 'accent'
      const primary =
        snap.hostInfo.inviteEndpoints[0]?.inviteCode ?? snap.hostInfo.loopbackInviteCode
      tooltip = `主机运行中 · 邀请短码: ${primary}`
    } else if (snap.mode === 'joined' && snap.connectedTarget) {
      text = `已连大厅 · ${snap.players.length}人`
      tone = 'success'
      tooltip = `已连接到 ${snap.connectedTarget.host}:${snap.connectedTarget.port}`
    }

    if (this.orca.host.has('statusBar.update')) {
      void this.orca.host
        .call('statusBar.update', {
          id: 'hall-status',
          text: text.slice(0, 64),
          icon: 'blocks',
          tone,
          tooltip: tooltip.slice(0, 256)
        })
        .catch(() => {
          // Ignore if unavailable in headless test environments
        })
    }
  }

  private schedulePushState(): void {
    if (this.disposed) return
    const now = Date.now()
    const elapsed = now - this.lastPostAt
    if (elapsed >= POST_THROTTLE_MS && !this.postTimer) {
      this.lastPostAt = now
      this.orca.panels.post('hall.state', this.buildSnapshot())
      return
    }
    this.pendingPost = true
    if (!this.postTimer) {
      this.postTimer = setTimeout(() => {
        this.postTimer = null
        if (this.disposed || !this.pendingPost) return
        this.pendingPost = false
        this.lastPostAt = Date.now()
        this.orca.panels.post('hall.state', this.buildSnapshot())
      }, Math.max(10, POST_THROTTLE_MS - elapsed))
    ;(this.postTimer as unknown as { unref?: () => void }).unref?.()
    }
  }

  private buildSnapshot(): HallUiSnapshot {
    const clientState = this.client?.getState() ?? null
    const hostInfo: HostSessionInfo | null = this.host ? this.host.getHostInfo() : null
    const connectionStatus: ConnectionStatus = clientState
      ? clientState.status
      : this.lastError
        ? 'error'
        : 'idle'

    return {
      mode: this.mode,
      connectionStatus,
      lastError: this.lastError,
      myPlayerId: clientState?.playerId ?? this.playerId,
      nickname: this.getEffectiveNickname(),
      settings: { ...this.settings },
      hostInfo,
      connectedTarget: clientState?.target ?? null,
      players: clientState?.players ?? [],
      rooms: clientState?.rooms ?? [],
      currentRoom: clientState?.currentRoom ?? null,
      mySeatIndex: clientState?.mySeatIndex ?? null
    }
  }
}

let activeController: GameHallWorkerController | null = null

export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  if (activeController) {
    await activeController.dispose()
  }
  const controller = new GameHallWorkerController(orca)
  activeController = controller
  await controller.init()
}

export async function deactivate(): Promise<void> {
  if (!activeController) return
  const controller = activeController
  activeController = null
  await controller.dispose()
}
