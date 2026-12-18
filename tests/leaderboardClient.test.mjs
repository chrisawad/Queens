import assert from 'node:assert/strict'
import test from 'node:test'
import { isAvailable, isHistory, isPublished, isRankedStart, isStandings } from '@chrisawad/leaderboard/responses'
import { queensRules } from '../src/queensRules.ts'

test('availability, opening and ranked starts reject malformed data before saving it', () => {
  const id = 'a'.repeat(64)
  const start = { id, name: 'Rose', seed: 0, version: 1, elapsedMs: 15, board: 1 }
  assert.ok(isRankedStart(queensRules, id)(start))
  for (const patch of [{ id: 'another' }, { seed: -1 }, { version: 2 }, { elapsedMs: '0' }, { name: null }]) {
    assert.equal(isRankedStart(queensRules, id)({ ...start, ...patch }), false)
  }
  assert.ok(isAvailable({ available: false }))
  assert.equal(isAvailable({ available: 1 }), false)
  assert.ok(isPublished({ id: 1 }))
  assert.ok(isPublished({ id: 2, openingPosted: false, name: 'Rose' }))
  assert.equal(isPublished({ id: 0 }), false)
})

test('standings require the right board and well-formed score rows', () => {
  const valid = isStandings(1)
  const row = { name: 'Rose', rank: 1, total: 1, elapsedMs: 900, mine: 1, opening: 0 }
  assert.ok(valid({ board: 1, total: 1, entries: [row] }))
  assert.ok(valid({ board: 1, total: 0, entries: [] }))
  assert.equal(valid({ board: 2, total: 1, entries: [row] }), false)
  for (const entry of [null, { ...row, rank: 2 }, { ...row, mine: 42 }, { ...row, elapsedMs: -1 }]) {
    assert.equal(valid({ board: 1, total: 1, entries: [entry] }), false)
  }
})

test('history accepts unscored boards and rejects dates outside the browser date range', () => {
  const board = { board: 2, seed: 7, elapsedMs: null, rank: null, total: 0, activity: 1666666666666,
    promoted: 1, publisherName: null, hasPublisher: 1 }
  assert.ok(isHistory(queensRules)({ boards: [board], next: board }))
  assert.ok(isHistory(queensRules)({ boards: [], next: null }))
  assert.equal(isHistory(queensRules)({ boards: [{ ...board, activity: Number.MAX_SAFE_INTEGER }], next: null }), false)
  assert.equal(isHistory(queensRules)({ boards: [board], next: {} }), false)
})
