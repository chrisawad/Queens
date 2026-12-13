import assert from 'node:assert/strict'
import test from 'node:test'
import { generatePuzzle } from '../src/puzzle.ts'
import { checkpointSession, freshSession, hintFor, initSession, inspect, nextSeed, savedElsewhere, saveSession } from '../src/session.ts'

const example = {
  size: 7,
  regions: ['0111111', '0123411', '0222441', '0254461', '0556661', '0055611', '0000000'].join('').split('').map(Number),
}

function markQueens(...queens) {
  const marks = Array(49).fill('empty')
  queens.forEach(cell => { marks[cell] = 'queen' })
  return marks
}

test('inspection distinguishes row, column, region, and touching violations', () => {
  for (const [a, b, message] of [[0, 1, /row/], [0, 14, /column/], [1, 20, /region/], [2, 10, /corner/]]) {
    const status = inspect(example, markQueens(a, b))
    assert.deepEqual(status.conflicts, new Set([a, b]))
    assert.match(status.reason, message)
    assert.equal(status.won, false)
  }
  const legal = inspect(example, markQueens(10, 26))
  assert.equal(legal.conflicts.size, 0)
  assert.equal(legal.reason, '')
  assert.equal(legal.won, false)
  const combined = inspect(example, markQueens(0, 1, 14))
  assert.deepEqual(combined.conflicts, new Set([0, 1, 14]))
})

test('hints correct mistakes before placement and lead a player to a valid win', () => {
  for (let seed = 0; seed < 20; seed++) {
    const puzzle = generatePuzzle(seed)
    const [first] = puzzle.solution
    const wrong = Math.floor(first / 7) * 7 + (first + 1) % 7
    const mistakes = markQueens(first, wrong)
    mistakes[puzzle.solution[1]] = 'x'
    assert.equal(hintFor(puzzle, mistakes).cell, wrong)
    mistakes[wrong] = 'empty'
    assert.equal(hintFor(puzzle, mistakes).cell, puzzle.solution[1])
    const marks = markQueens()
    for (let i = 0; i < 7; i++) {
      const before = marks.slice()
      const hint = hintFor(puzzle, marks)
      assert.deepEqual(marks, before)
      assert.ok(puzzle.solution.includes(hint.cell))
      assert.equal(marks[hint.cell], 'empty')
      marks[hint.cell] = 'queen'
    }
    assert.ok(inspect(puzzle, marks).won)
    assert.equal(hintFor(puzzle, marks), null)
    marks.forEach((value, i) => { if (value === 'empty') marks[i] = 'x' })
    assert.ok(inspect(puzzle, marks).won)
  }
})

test('saved play resumes, malformed data starts fresh, and storage failures preserve play', t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
    else delete globalThis.localStorage
  })
  const storage = new Map()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: key => storage.get(key) ?? null, setItem: (key, data) => storage.set(key, data) },
  })
  function assertFresh() {
    const { choosing, ...initial } = initSession()
    assert.match(choosing, /^[a-f0-9]{64}$/)
    assert.deepEqual(initial, freshSession(10, 1))
  }
  assertFresh()
  const seed = nextSeed()
  assert.ok(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff)
  const game = freshSession(seed, 20)
  game.marks[4] = 'queen'
  game.marks[13] = 'x'
  game.history = [{ cell: 4, previous: 'x' }, { cell: 13, previous: 'empty' }]
  game.elapsedMs = 14253.5
  saveSession(game)
  assert.deepEqual(initSession(), game)
  const [key] = storage.keys()
  const ticking = initSession()
  const newerTime = JSON.stringify({ ...ticking, elapsedMs: ticking.elapsedMs + 1 })
  storage.set(key, newerTime)
  assert.equal(savedElsewhere(), false, 'clock-only updates keep the current move valid')
  assert.equal(savedElsewhere('snapshot'), true)
  checkpointSession(ticking, 14000)
  assert.equal(storage.get(key), newerTime, 'the older window cannot rewind the newer clock')
  storage.set(key, JSON.stringify({ ...ticking, openingSkipped: 'hint' }))
  assert.equal(savedElsewhere(), true, 'metadata changes require a restore even with identical marks')
  for (const corrupt of ['{', 'null', '42', JSON.stringify({ ...game, marks: [] }),
    JSON.stringify({ ...game, history: [{ cell: 49, previous: 'x' }] }),
    JSON.stringify({ ...game, marks: Array(49).fill('rook') })]) {
    storage.set(key, corrupt)
    assertFresh()
  }
  const puzzle = generatePuzzle(seed)
  saveSession({ ...game, marks: markQueens(...puzzle.solution), finished: false })
  assert.ok(initSession().finished)
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, get() { throw new Error('Unavailable') },
  })
  assertFresh()
  assert.doesNotThrow(() => saveSession(game))
})
