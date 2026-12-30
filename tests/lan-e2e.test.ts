import { assert, describe, test } from 'orca/testing'
import { doudizhuModule, findBeatingMoves, type DouDizhuPublicState } from '../src/shared/games/doudizhu'
import type { GomokuPublicState } from '../src/shared/games/gomoku'
import { LanHallClient, type LanHallClientState } from '../src/worker/lan-client'
import { LanHallHost } from '../src/worker/lan-host'

async function waitForState(
  client: LanHallClient,
  predicate: (state: LanHallClientState) => boolean,
  timeoutMs = 5_000
): Promise<LanHallClientState> {
  const current = client.getState()
  if (predicate(current)) return current

  return await new Promise<LanHallClientState>((resolve, reject) => {
    const timer = setTimeout(() => {
      client.off('update', onUpdate)
      reject(new Error('Timed out waiting for LanHallClient state condition'))
    }, timeoutMs)

    const onUpdate = (next: LanHallClientState) => {
      if (predicate(next)) {
        clearTimeout(timer)
        client.off('update', onUpdate)
        resolve(next)
      }
    }
    client.on('update', onUpdate)
  })
}

function deterministicRng(seed = 1234): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 0x100000000
  }
}

describe('live LAN WebSocket end-to-end integration', () => {
  test('rejects wrong PIN during WS handshake and blocks public IP dials', async () => {
    const host = new LanHallHost({ bindHost: '127.0.0.1', port: 0, pin: 'K9M4P2' })
    const info = await host.start()

    try {
      const badPinClient = new LanHallClient('Intruder', { autoReconnect: false })
      await assert.rejects(
        () => badPinClient.connect('127.0.0.1', info.port, 'WRONG1'),
        /PIN/
      )

      const publicClient = new LanHallClient('PublicAttempt', { autoReconnect: false })
      await assert.rejects(
        () => publicClient.connectWithInviteCode('8.8.8.8:48291#K9M4P2'),
        /RFC 1918/
      )
    } finally {
      await host.stop()
    }
  })

  test('2 real WebSocket clients play a full Gomoku game to victory + chat + rematch', async () => {
    const host = new LanHallHost({ bindHost: '127.0.0.1', port: 0, pin: 'GMK123' })
    const info = await host.start()
    const alice = new LanHallClient('Alice', { autoReconnect: false })
    const bob = new LanHallClient('Bob', { autoReconnect: false })

    try {
      await alice.connectWithInviteCode(info.loopbackInviteCode)
      await bob.connectWithInviteCode(info.loopbackInviteCode)

      alice.send({ type: 'room_create', game: 'gomoku', name: 'Office Gomoku' })
      const aliceRoomState = await waitForState(alice, (s) => s.currentRoom !== null)
      const roomId = aliceRoomState.currentRoom!.id

      bob.send({ type: 'room_join', roomId })
      await waitForState(
        alice,
        (s) => s.currentRoom?.seats.every((seat) => seat.playerId !== null) === true
      )
      await waitForState(bob, (s) => s.currentRoom?.id === roomId && s.mySeatIndex === 1)

      // Ephemeral room chat round-trip
      alice.send({ type: 'chat_send', text: 'glhf!' })
      await waitForState(bob, (s) => (s.currentRoom?.chat.length ?? 0) === 1)
      assert.equal(bob.getState().currentRoom?.chat[0].text, 'glhf!')

      // Start match
      alice.send({ type: 'room_start' })
      await waitForState(alice, (s) => s.currentRoom?.status === 'playing')
      await waitForState(bob, (s) => s.currentRoom?.status === 'playing')

      // Play 5-in-a-row for Alice (seat 0, Black)
      const moves: Array<[LanHallClient, number, number]> = [
        [alice, 7, 3],
        [bob, 0, 0],
        [alice, 7, 4],
        [bob, 0, 1],
        [alice, 7, 5],
        [bob, 0, 2],
        [alice, 7, 6],
        [bob, 0, 3],
        [alice, 7, 7]
      ]

      for (let i = 0; i < moves.length; i++) {
        const [player, row, col] = moves[i]
        player.send({ type: 'game_action', action: { type: 'place', row, col } })
        await waitForState(alice, (s) => {
          const g = s.currentRoom?.gameState as GomokuPublicState | null
          return g !== null && g.moveCount === i + 1
        })
      }

      const finalBob = await waitForState(bob, (s) => s.currentRoom?.status === 'finished')
      const finalGame = finalBob.currentRoom!.gameState as GomokuPublicState
      assert.equal(finalGame.winner, 0)
      assert.equal(finalGame.winReason, 'five_in_a_row')
      assert.equal(finalGame.winningLine.length, 5)

      // Rematch
      bob.send({ type: 'room_rematch' })
      const restarted = await waitForState(
        alice,
        (s) =>
          s.currentRoom?.status === 'playing' &&
          (s.currentRoom.gameState as GomokuPublicState).moveCount === 0
      )
      assert.equal(restarted.currentRoom?.status, 'playing')
    } finally {
      alice.disconnect()
      bob.disconnect()
      await host.stop()
    }
  })

  test('3 real WebSocket clients play a full Dou Dizhu game with strict wire-level card masking', async () => {
    const host = new LanHallHost({
      bindHost: '127.0.0.1',
      port: 0,
      pin: 'DDZ888',
      rng: deterministicRng(202601)
    })
    const info = await host.start()
    const clients = [
      new LanHallClient('P1', { autoReconnect: false }),
      new LanHallClient('P2', { autoReconnect: false }),
      new LanHallClient('P3', { autoReconnect: false })
    ]

    try {
      for (const c of clients) {
        await c.connectWithInviteCode(info.loopbackInviteCode)
      }

      clients[0].send({ type: 'room_create', game: 'doudizhu', name: 'Office DDZ' })
      const created = await waitForState(clients[0], (s) => s.currentRoom !== null)
      const roomId = created.currentRoom!.id

      clients[1].send({ type: 'room_join', roomId })
      clients[2].send({ type: 'room_join', roomId })
      await waitForState(
        clients[0],
        (s) => s.currentRoom?.seats.every((seat) => seat.playerId !== null) === true
      )
      await waitForState(clients[1], (s) => s.mySeatIndex === 1)
      await waitForState(clients[2], (s) => s.mySeatIndex === 2)

      // Start match -> enters bidding phase
      clients[0].send({ type: 'room_start' })
      const bidStates = await Promise.all(
        clients.map((c) => waitForState(c, (s) => s.currentRoom?.status === 'playing'))
      )

      // WIRE-LEVEL HIDDEN-CARD ISOLATION ASSERTION during bidding:
      const handIdSets = bidStates.map((st, idx) => {
        const g = st.currentRoom!.gameState as DouDizhuPublicState
        assert.equal(g.phase, 'bidding')
        assert.equal(g.mySeat, idx)
        assert.equal(g.myHand.length, 17)
        assert.equal(g.bottomCards.length, 0, 'unrevealed bottom cards must NOT be sent over wire')
        assert.equal(g.revealedHands, null)
        assert.equal('hands' in g, false, 'raw hands array must NEVER exist on wire payload')
        return new Set(g.myHand.map((card) => card.id))
      })

      // Assert all 3 hands are pairwise disjoint (51 unique cards across the 3 players)
      const union = new Set<number>([...handIdSets[0], ...handIdSets[1], ...handIdSets[2]])
      assert.equal(union.size, 51, 'all 3 wire hands must be strictly disjoint')

      // Starting bidder bids 3 -> immediately becomes landlord and gets bottom cards
      const firstBidder = (bidStates[0].currentRoom!.gameState as DouDizhuPublicState).currentTurn
      clients[firstBidder].send({ type: 'game_action', action: { type: 'bid', score: 3 } })

      const playStates = await Promise.all(
        clients.map((c) =>
          waitForState(
            c,
            (s) => (s.currentRoom?.gameState as DouDizhuPublicState | null)?.phase === 'playing'
          )
        )
      )

      // WIRE-LEVEL ASSERTION during playing: landlord has 20 cards, farmers have 17, still disjoint!
      const playHands = playStates.map((st, idx) => {
        const g = st.currentRoom!.gameState as DouDizhuPublicState
        assert.equal(g.landlord, firstBidder)
        assert.equal(g.bottomCards.length, 3)
        assert.equal(g.bottomCardsRevealed, true)
        assert.equal(g.myHand.length, idx === firstBidder ? 20 : 17)
        return new Set(g.myHand.map((card) => card.id))
      })
      const playUnion = new Set<number>([...playHands[0], ...playHands[1], ...playHands[2]])
      assert.equal(playUnion.size, 54, 'after bottom cards dealt, 3 disjoint wire hands must cover all 54 cards')

      // Play turns over real WebSockets until victory!
      let guard = 0
      while (guard < 300) {
        const snap0 = clients[0].getState()
        const g0 = snap0.currentRoom!.gameState as DouDizhuPublicState
        if (g0.phase === 'finished') break

        const turnSeat = g0.currentTurn
        const actor = clients[turnSeat]
        const actorGame = actor.getState().currentRoom!.gameState as DouDizhuPublicState

        const targetCombo =
          actorGame.lastPlay && actorGame.lastPlay.seat !== turnSeat
            ? actorGame.lastPlay.combo
            : null
        const candidates = findBeatingMoves(actorGame.myHand, targetCombo)
        const prevCountsKey = actorGame.handCounts.join(',')
        const prevPass = actorGame.passCount
        const prevTurn = actorGame.currentTurn

        if (candidates.length > 0) {
          actor.send({
            type: 'game_action',
            action: { type: 'play', cardIds: candidates[0].map((c) => c.id) }
          })
        } else {
          actor.send({ type: 'game_action', action: { type: 'pass' } })
        }

        // Wait until all 3 clients observe the state advance
        await Promise.all(
          clients.map((c) =>
            waitForState(c, (s) => {
              const g = s.currentRoom?.gameState as DouDizhuPublicState | null
              if (!g) return false
              return (
                g.phase === 'finished' ||
                g.currentTurn !== prevTurn ||
                g.passCount !== prevPass ||
                g.handCounts.join(',') !== prevCountsKey
              )
            })
          )
        )
        guard++
      }

      const finalStates = clients.map((c) => c.getState().currentRoom!.gameState as DouDizhuPublicState)
      for (const fg of finalStates) {
        assert.equal(fg.phase, 'finished', 'Dou Dizhu match must reach finished phase over live WS')
        assert.ok(fg.winnerRole === 'landlord' || fg.winnerRole === 'farmers')
        assert.equal(fg.scoreDeltas[0] + fg.scoreDeltas[1] + fg.scoreDeltas[2], 0)
        assert.ok(fg.revealedHands !== null)
      }
      assert.equal(doudizhuModule.kind, 'doudizhu')
    } finally {
      for (const c of clients) c.disconnect()
      await host.stop()
    }
  })
})
