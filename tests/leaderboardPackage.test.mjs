import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  applyLeaderboardAction, createLeaderboardClient, createScoring, usedHint, validLeaderboardRun,
} from '@chrisawad/leaderboard'
import { createLeaderboardWorker, InvalidSolution } from '@chrisawad/leaderboard/worker'
import { createTestDatabase } from './testDatabase.mjs'

const rules = { version: 3, namespace: 'trail', isSeed: value => typeof value === 'string' && /^path-\d+$/.test(value) }
const schema = readFileSync(new URL(import.meta.resolve('@chrisawad/leaderboard/schema.sql')), 'utf8')
const requestId = 'b'.repeat(64)

function browserStorage(t) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const items = new Map()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
  } })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  })
  return items
}

test('two games on one origin keep names and first runs separate, including numeric and string IDs', async t => {
  const storage = browserStorage(t)
  const client = namespace => createLeaderboardClient({
    ...rules, namespace, baseUrl: '/api', token: async () => requestId,
    fetch: async () => Response.json({ version: 3, board: 1, seed: 'path-1', elapsedMs: 0, name: 'Sky', id: requestId }),
  })
  await client('trail').startRanked(requestId, 'Sky')
  assert.equal(client('trail').savedName(), 'Sky')
  assert.equal(client('queens').savedName(), '')
  for (const [namespace, seed] of [['queens', 1], ['trail', 1], ['trail', '1']]) {
    const scoring = createScoring({ namespace, version: 1 })
    const game = { seed, finished: false, elapsedMs: 0 }
    scoring.startStandard(game, requestId)
    Object.assign(game, { finished: true, elapsedMs: 123.7 })
    assert.equal(scoring.openingSolve(game, () => ({ answer: 42 })).elapsedMs, 124)
    const replay = { seed, finished: false, elapsedMs: 0 }
    scoring.startStandard(replay, 'a'.repeat(64))
    assert.equal(replay.openingSkipped, 'replay')
    assert.equal(scoring.eligibleOpening(game), true)
  }
  assert.equal(storage.get('queens.standard.firstRun.v1.1'), requestId)
})

test('a second game owns its proof format, queue, version and public standings', async t => {
  browserStorage(t)
  const { env, sqlite } = createTestDatabase(t, schema)
  const worker = createLeaderboardWorker({
    ...rules, gameName: 'Trail',
    validateSolution(seed, { answer }) {
      if (answer !== seed.slice(5)) throw new InvalidSolution('Incorrect answer')
      return { answer }
    },
  })
  const client = key => createLeaderboardClient({
    ...rules, baseUrl: 'https://trail.test/', token: async () => key.repeat(64),
    fetch: (url, init) => worker.fetch(new Request(url, init), env),
  })
  const publisher = client('a')
  const player = client('b')
  const opening = { elapsedMs: 90000, firstRun: true, hintsUsed: false, proof: { answer: '7' } }
  await assert.rejects(publisher.promote('path-8', opening, 'Sky'), /Incorrect answer/)
  assert.equal(await player.available(requestId), false)
  const board = await publisher.promote('path-7')
  assert.equal((await player.checkQueue(requestId, false)).kind, 'choose')
  assert.equal((await player.checkQueue(requestId, true)).kind, 'name')
  const { seed, attempt } = await player.startRanked(requestId, 'Blue')
  const retry = await player.checkQueue(requestId, true)
  assert.equal(retry.kind, 'ranked')
  assert.equal(retry.start.attempt.id, attempt.id)
  assert.equal(retry.start.seed, 'path-7')
  assert.equal(attempt.board, board.id)
  assert.ok(validLeaderboardRun({ seed, ranked: attempt, finished: false, elapsedMs: 0 }, rules))
  assert.equal(validLeaderboardRun({ seed, ranked: attempt, finished: false, elapsedMs: 0 }, { ...rules, version: 4 }), false)
  await assert.rejects(player.submit({ ...attempt, version: 1 }, seed, opening.proof, 1), /different board version/)
  await assert.rejects(player.submit(attempt, seed, { answer: '8' }, 1), /Incorrect answer/)
  await player.submit(attempt, seed, opening.proof, 1)
  assert.deepEqual(JSON.parse(sqlite.prepare('SELECT proof FROM attempts').get().proof), opening.proof)
  assert.equal((await player.checkQueue('c'.repeat(64), true)).kind, 'caught_up')
  const publicScores = await client('c').boardStandings(board.id, 0, false)
  assert.equal(publicScores.entries[0].name, 'Blue')
  assert.equal(publicScores.entries[0].mine, 0)
  const [entry] = (await player.leaderboardHistory({ filter: 'ranked', sort: 'newest' })).boards
  assert.deepEqual([entry.seed, entry.rank], [seed, 1])
})

test('a connection failure does not silently select Standard or create an opening time', async t => {
  browserStorage(t)
  const client = createLeaderboardClient({
    ...rules, baseUrl: 'https://trail.test', token: async () => requestId,
    fetch: async () => { throw new Error('Timed out') },
  })
  await assert.rejects(client.checkQueue(requestId, true), /connection/)
  const scoring = createScoring(rules)
  const game = { seed: 'path-1', elapsedMs: 0, finished: false }
  scoring.startStandard(game, requestId)
  const hinted = { ...usedHint(game, false), finished: true, elapsedMs: 2000 }
  scoring.saveSkippedOpening(hinted)
  assert.equal(scoring.openingSolve(hinted, () => assert.fail('Unexpected proof')), undefined)
  assert.equal(scoring.eligibleOpening({ ...game, finished: true }), false)
  assert.equal(scoring.scoreStatus(hinted, false, client.savedName).autoPromote, true)
  const promoted = applyLeaderboardAction(hinted, { type: 'promoted', board: 42, opening: false, elapsedMs: 3000 }, false)
  assert.equal(promoted.elapsedMs, 2000)
  assert.equal(scoring.scoreStatus(promoted, false, client.savedName).autoPromote, false)
})
