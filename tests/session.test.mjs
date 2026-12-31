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

test('hints explain mistakes before suggesting new moves', () => {
  for (let seed = 0; seed < 20; seed++) {
    const puzzle = generatePuzzle(seed)
    const [first] = puzzle.solution
    const wrong = Math.floor(first / 7) * 7 + (first + 1) % 7
    const mistakes = markQueens(first, wrong)
    mistakes[puzzle.solution[1]] = 'x'
    const conflict = hintFor(puzzle, mistakes)
    assert.equal(conflict.action, 'remove')
    assert.equal(conflict.cell, wrong)
    assert.match(conflict.text, /share a row/)
    mistakes[wrong] = 'empty'
    const correction = hintFor(puzzle, mistakes)
    assert.equal(correction.action, 'place')
    assert.equal(correction.cell, puzzle.solution[1])
    assert.match(correction.text, /Keeping this X/)
  }
})

test('Board 2440 reserves two columns without giving away either queen', () => {
  const puzzle = generatePuzzle(1472222626)
  const rows = ['.....x.', '.x...x.', '.xx.xxx', 'xxxxxQx', '....xxx', '.xx.xxx', '.....xx']
  const marks = Array.from(rows.join(''), c => c === 'Q' ? 'queen' : c === 'x' ? 'x' : 'empty')
  const hint = hintFor(puzzle, marks)
  assert.equal(hint.rule, 'pair')
  assert.equal(hint.action, 'exclude')
  assert.match(hint.text, /Rows 3 and 6 can only use columns 1 and 4/)
  assert.deepEqual(hint.sources, [14, 17, 35, 38])
  assert.deepEqual(hint.targets, [0, 3, 7, 10, 28, 31, 42, 45])
})

test('a triple reserves three columns even when there are no placed queens', () => {
  const hint = hintFor(generatePuzzle(7), markQueens())
  assert.equal(hint.rule, 'triple')
  assert.match(hint.text, /Lilac, Rose and Marigold regions can only use columns 5, 6 and 7/)
  assert.deepEqual(hint.targets, [4, 5, 12, 39])
})

test('a contradiction explains both choices before ruling out a queen', () => {
  const { size, regions } = generatePuzzle(3)
  const hint = hintFor({ size, regions }, markQueens(2))
  assert.equal(hint.action, 'remove')
  assert.equal(hint.proof.group, 'the Marigold region')
  const [top, bottom] = hint.proof.choices
  assert.equal(top.square, 'row 4, column 7')
  assert.equal(top.result.group, 'the Sky region')
  assert.equal(top.result.choices.length, 0)
  assert.equal(bottom.square, 'row 5, column 7')
  assert.equal(bottom.result.choices[0].square, 'row 3, column 6')
  assert.equal(bottom.result.choices[0].result.group, 'row 2')
  assert.equal(bottom.result.choices[0].result.choices.length, 0)
})

test('when two arrangements still work, the solver never picks an arbitrary queen', () => {
  // A small practice layout with two complete, equally valid permutations.
  const regions = Array.from({ length: 16 }, (_, i) => Math.floor(i / 4))
  const marks = Array.from({ length: 16 }, (_, i) => [1, 2, 4, 7, 8, 11, 13, 14].includes(i) ? 'empty' : 'x')
  assert.equal(hintFor({ size: 4, regions }, marks), null)
})

test('every hint leads to a win without consulting the answer key', () => {
  const rules = new Set()
  for (let seed = 0; seed < 128; seed++) {
    const puzzle = generatePuzzle(seed)
    const { size, regions } = puzzle
    const marks = markQueens()
    for (let i = 0; i < marks.length && !inspect(puzzle, marks).won; i++) {
      const before = marks.slice()
      const hint = hintFor({ size, regions }, marks)
      assert.ok(hint, 'no deduction on seed ' + seed)
      assert.deepEqual(marks, before)
      assert.equal(hint.cell, hint.targets[0])
      assert.ok(['place', 'exclude'].includes(hint.action))
      rules.add(hint.rule)
      for (const cell of hint.targets) {
        assert.equal(marks[cell], 'empty')
        assert.equal(puzzle.solution.includes(cell), hint.action === 'place', 'seed ' + seed + ' — ' + hint.text)
        marks[cell] = hint.action === 'place' ? 'queen' : 'x'
      }
      if (hint.rule === 'contradiction') assert.ok(hint.proof?.choices.length)
    }
    assert.ok(inspect(puzzle, marks).won)
    assert.equal(hintFor(puzzle, marks), null)
    marks.forEach((value, i) => { if (value === 'empty') marks[i] = 'x' })
    assert.ok(inspect(puzzle, marks).won)
  }
  assert.deepEqual(rules, new Set(['single', 'lock', 'pair', 'triple', 'blocked', 'contradiction']))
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
