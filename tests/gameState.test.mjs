import assert from 'node:assert/strict'
import test from 'node:test'
import { modeFor } from '@chrisawad/leaderboard'
import { gameReducer } from '../src/gameState.ts'
import { generatePuzzle } from '../src/puzzle.ts'
import { freshSession, inspect } from '../src/session.ts'

const attempt = { id: 'c'.repeat(64), board: 1, version: 1, localStart: 123456 }
function fixture(properties = {}, replay = false) {
  const game = { ...freshSession(10, 1), ...properties }
  const puzzle = generatePuzzle(game.seed)
  return { game, puzzle, position: inspect(puzzle, game.marks), hint: null, queueCaughtUp: false, replay }
}

test('the four modes use the existing save format and only a fresh session changes the board', () => {
  const state = fixture({ choosing: 'f'.repeat(64) })
  assert.equal(modeFor(state.game, false).kind, 'choosing')
  assert.equal(gameReducer(state, { type: 'cycle', cell: 1, elapsedMs: 400 }), state)
  const standard = gameReducer(state, { type: 'start', game: freshSession(10, 1), caughtUp: true })
  assert.equal(standard.puzzle, state.puzzle)
  assert.equal(standard.queueCaughtUp, true)
  assert.equal(modeFor(standard.game, false).kind, 'standard')
  assert.equal(modeFor(standard.game, true).kind, 'replay')
  assert.equal(modeFor(fixture({ ranked: attempt }).game, false).kind, 'ranked')
})

test('a stroke stays immutable and undo leaves earlier marks intact', () => {
  const initial = fixture()
  const mark = gameReducer(initial, { type: 'cycle', cell: 1, elapsedMs: 100 })
  const stroke = gameReducer(mark, { type: 'crossOut', cells: new Set([0, 1, 2, 3]), elapsedMs: 230 })
  const undo = gameReducer(stroke, { type: 'undo', elapsedMs: 670 })
  assert.deepEqual(stroke.game.marks.slice(0, 4), ['x','x','x','x'])
  assert.deepEqual(undo.game.marks, mark.game.marks)
  assert.deepEqual(undo.game.history, mark.game.history)
  assert.equal(undo.game.elapsedMs, 670)
  assert.equal(initial.game.marks[1], 'empty')
})

test('repeated resets clear the board and keep the live time and original attempt', () => {
  for (const initial of [fixture({ promoted: 2, standardRun: 'b'.repeat(64) }), fixture({ ranked: attempt }), fixture({}, true)]) {
    let state = initial
    for (const elapsedMs of [5500.5, 12689]) {
      for (const cell of [0, 0, 1, 1, 2]) {
        state = gameReducer(state, { type: 'cycle', cell, elapsedMs: elapsedMs - 250 })
      }
      assert.ok(state.position.conflicts.size)
      state = gameReducer(state, { type: 'reset', elapsedMs })
      assert.deepEqual(state.game, { ...initial.game, elapsedMs })
      assert.equal(state.puzzle, initial.puzzle)
      assert.deepEqual(state.position, initial.position)
      assert.equal(gameReducer(state, { type: 'undo', elapsedMs }), state)
    }
  }
})

test('reset removes the visible hint without restoring eligibility', () => {
  for (const game of [{ ranked: attempt }, { standardRun: 'b'.repeat(64) }]) {
    const marked = gameReducer(fixture(game), { type: 'cycle', cell: 0, elapsedMs: 4000 })
    const hint = gameReducer(marked, { type: 'hint', elapsedMs: 5500 })
    assert.ok(hint.hint)
    const reset = gameReducer(hint, { type: 'reset', elapsedMs: 6700 })
    assert.equal(reset.hint, null)
    assert.equal(reset.game.standardRun, undefined)
    assert.equal(game.ranked ? reset.game.rankedForfeit : reset.game.openingSkipped, 'hint')
  }
})

test('clearing a solved Standard board cannot earn a second opening time', () => {
  let state = fixture({ standardRun: 'b'.repeat(64) })
  for (const cell of state.puzzle.solution) {
    const mark = { type: 'cycle', cell, elapsedMs: 8000 }
    state = gameReducer(gameReducer(state, mark), mark)
  }
  assert.ok(state.game.finished)
  const reset = gameReducer(state, { type: 'reset', elapsedMs: 8000 })
  assert.equal(reset.game.standardRun, undefined)
  assert.equal(reset.game.openingSkipped, 'replay')
  assert.equal(reset.game.elapsedMs, 8000)
})

test('only an eligible completed attempt accepts its own verification', () => {
  let state = fixture({ ranked: attempt })
  const verify = { type: 'verified', attempt: attempt.id }
  assert.equal(gameReducer(state, verify), state)
  for (const cell of state.puzzle.solution) {
    const move = { type: 'cycle', cell, elapsedMs: 10000 }
    state = gameReducer(gameReducer(state, move), move)
  }
  assert.ok(state.game.finished)
  assert.equal(gameReducer(state, { ...verify, attempt: 'other' }), state)
  assert.equal(gameReducer(state, verify).game.rankedVerified, true)
  assert.equal(gameReducer(state, { type: 'undo', elapsedMs: 11000 }), state)
  assert.equal(gameReducer(state, { type: 'reset', elapsedMs: 11000 }), state)
  const practice = { ...state, game: { ...state.game, rankedForfeit: 'hint' } }
  assert.equal(gameReducer(practice, verify), practice)
})
