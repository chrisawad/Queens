import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { createLeaderboardClient } from '@chrisawad/leaderboard'
import { createLeaderboardWorker, InvalidSolution } from '@chrisawad/leaderboard/worker'
import { createTestDatabase } from './testDatabase.mjs'

const root = process.env.GLOW_TRAIL_DIR

test('Glow Trail ranks fixed and generated puzzles using its own movement rules', {
  skip: !root && 'Set GLOW_TRAIL_DIR to a Glow Trail checkout',
}, async t => {
  const source = file => import(pathToFileURL(resolve(root, 'src', file)).href)
  const { fixedIds, isGeneratedId, puzzleById } = await source('puzzleBook.ts')
  const { generatedId } = await source('randomPuzzle.ts')
  const { attemptMove, finished, fresh } = await source('game/engine.ts')
  const schema = new URL(import.meta.resolve('@chrisawad/leaderboard/schema.sql'))
  const { env } = createTestDatabase(t, readFileSync(schema, 'utf8'))
  const isSeed = id => fixedIds.includes(id) || isGeneratedId(id)
  const worker = createLeaderboardWorker({
    gameName: 'Glow Trail', version: 1, isSeed,
    validateSolution(seed, { path }) {
      const puzzle = puzzleById(seed)
      let trail = fresh(puzzle).path
      if (!Array.isArray(path) || path.length !== puzzle.size ** 2 || path[0] !== trail[0]) {
        throw new InvalidSolution('Invalid trail')
      }
      for (const cell of path.slice(1)) {
        const move = attemptMove(puzzle, trail, cell)
        // Retracing is legal during play, but a submitted path must only extend.
        if (move.kind === 'rejected' || move.path.length !== trail.length + 1) throw new InvalidSolution('Invalid trail')
        trail = move.path
      }
      if (!finished(puzzle, trail)) throw new InvalidSolution('Incomplete trail')
      return trail
    },
  })
  const client = key => createLeaderboardClient({
    namespace: 'glow-trail', version: 1, isSeed, baseUrl: 'https://trail.test',
    token: async () => key.repeat(64),
    fetch: (url, init) => worker.fetch(new Request(url, init), env),
  })
  const publisher = client('a')
  const player = client('b')
  const ids = [...fixedIds, ...[0, 0xc0ffee, 0xffffffff].map(generatedId)]
  for (const [index, id] of ids.entries()) {
    const { solution: path } = puzzleById(id)
    const opening = { elapsedMs: 60000, firstRun: true, hintsUsed: false, proof: { path } }
    const board = await publisher.promote(id, opening, 'Ruby')
    assert.equal(board.openingPosted, true)
    const { seed, attempt } = await player.startRanked(index.toString(16).padStart(64, '0'), 'Sage')
    assert.equal(seed, id)
    assert.equal(attempt.board, board.id)
    const backtrack = path.with(2, path[0])
    await assert.rejects(player.submit(attempt, seed, { path: backtrack }, 1), /Invalid trail/)
    const scores = await player.submit(attempt, seed, { path }, 1)
    assert.deepEqual(scores.entries.map(row => [row.name, row.rank, row.opening]), [['Sage', 1, 0], ['Ruby', 2, 1]])
  }
  const query = { filter: 'ranked', sort: 'oldest' }
  const first = await player.leaderboardHistory(query)
  assert.ok(first.next)
  const second = await player.leaderboardHistory(query, undefined, first.next)
  assert.equal(second.next, null)
  assert.deepEqual([...first.boards, ...second.boards].map(board => board.seed), ids)
})
