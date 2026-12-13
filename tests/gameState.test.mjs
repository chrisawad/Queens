import assert from 'node:assert/strict'
import test from 'node:test'
import { gameReducer, modeFor } from '../src/gameState.ts'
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

test('forfeit reason survives reset, while practice stays separate from first-run scoring', () => {
  const ranked = fixture({ ranked: attempt })
  const hint = gameReducer(ranked, { type: 'hint', elapsedMs: 5500 })
  const reset = gameReducer(hint, { type: 'reset' })
  assert.equal(reset.game.rankedForfeit, 'hint')
  assert.equal(reset.game.ranked, attempt)
  assert.equal(ranked.game.rankedForfeit, undefined)
  assert.equal(gameReducer(fixture({}, true), { type: 'reset' }).game.openingSkipped, undefined)
  const opening = fixture({ promoted: 2, standardRun: 'b'.repeat(64) })
  const restarted = gameReducer(opening, { type: 'reset' })
  assert.equal(restarted.game.promoted, 2)
  assert.equal(restarted.game.openingSkipped, 'reset')
  assert.equal(restarted.game.standardRun, undefined)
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
  const practice = { ...state, game: { ...state.game, rankedForfeit: 'hint' } }
  assert.equal(gameReducer(practice, verify), practice)
})
