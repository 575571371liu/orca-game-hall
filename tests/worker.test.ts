import { assert, describe, mockHost, mountWorker, test } from 'orca/testing'
import type { GomokuPublicState } from '../src/shared/games/gomoku'
import type { HallUiSnapshot } from '../src/shared/types'
import * as workerMain from '../src/worker/index'

describe('orca worker integration', () => {
  test('activates with strict minimal capabilities, hosts LAN hall, plays vs bot, and stops cleanly', async () => {
    const host = mockHost({
      capabilities: ['storage:own', 'settings:own', 'notifications:show'],
      settings: {
        nickname: 'Tester',
        preferredPort: 0,
        turnNotifications: true,
        compactMode: false
      }
    })

    const worker = await mountWorker(workerMain, {
      host,
      commands: ['game-hall.open', 'game-hall.toggle-compact']
    })

    try {
      const initial = (await worker.request('hall.getState')) as HallUiSnapshot
      assert.equal(initial.mode, 'disconnected')
      assert.equal(initial.nickname, 'Tester')
      assert.equal(initial.settings.compactMode, false)

      // Status bar updated on activation
      assert.ok(worker.host.callsOf('statusBar.update').length >= 1)

      // Public IP join must be rejected cleanly
      await assert.rejects(
        () => worker.request('hall.join', { inviteCode: '8.8.8.8:48291#ABCDEF' }),
        /RFC 1918/
      )

      // Start hosting LAN hall
      const hosted = (await worker.request('hall.hostStart', { port: 0 })) as HallUiSnapshot
      assert.equal(hosted.mode, 'hosting')
      assert.ok(hosted.hostInfo && hosted.hostInfo.running)
      assert.ok(hosted.hostInfo.port >= 1024)
      assert.match(hosted.hostInfo.loopbackInviteCode, /^127\.0\.0\.1:\d+#[A-Z0-9]{6}$/)

      // Command reports active host status
      const cmdResult = await worker.command('game-hall.open')
      assert.equal(typeof cmdResult, 'string')
      assert.match(String(cmdResult), /主机运行中/)

      // Toggle compact mode command updates setting
      const compactRes = await worker.command('game-hall.toggle-compact')
      assert.match(String(compactRes), /极简模式/)
      assert.equal(worker.host.data().settings.compactMode, true)

      // Create a Gomoku room with AI bot and start
      await worker.request('room.create', { game: 'gomoku', name: 'Quick Test', fillBots: true })
      await new Promise((r) => setTimeout(r, 80))
      await worker.request('room.start')
      await new Promise((r) => setTimeout(r, 80))

      const playing = (await worker.request('hall.getState')) as HallUiSnapshot
      assert.equal(playing.currentRoom?.status, 'playing')
      assert.equal(playing.mySeatIndex, 0)

      // Place first stone at center
      await worker.request('game.action', { action: { type: 'place', row: 7, col: 7 } })
      await new Promise((r) => setTimeout(r, 80))

      const afterMove = (await worker.request('hall.getState')) as HallUiSnapshot
      const gomoku = afterMove.currentRoom?.gameState as GomokuPublicState
      assert.ok(gomoku.moveCount >= 1)
      assert.equal(gomoku.board[7][7], 1)

      // Turn notification fired when game started on seat 0's turn
      assert.ok(worker.host.callsOf('notifications.show').length >= 1)

      // Stop host -> clears state cleanly
      const stopped = (await worker.request('hall.hostStop')) as HallUiSnapshot
      assert.equal(stopped.mode, 'disconnected')
      assert.equal(stopped.hostInfo, null)

      // Strict capability discipline: ZERO refused host calls!
      assert.deepEqual(worker.refusals, [])
    } finally {
      await worker.deactivate()
    }
  })
})
