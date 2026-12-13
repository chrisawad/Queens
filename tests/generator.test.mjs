import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { countSolutions, generatePuzzle } from '../src/puzzle.ts'

// Search by region instead of enumerating row permutations as the game does.
function independentlySolve(groups) {
  const solutions = []
  const queens = []
  groups = groups.toSorted((a, b) => a.length - b.length)
  function visit(nextGroup) {
    if (nextGroup === groups.length) {
      solutions.push(queens.toSorted((a, b) => a - b))
      return
    }
    for (const cell of groups[nextGroup]) {
      const row = Math.floor(cell / 7)
      const col = cell % 7
      if (queens.some(other => {
        const dy = Math.abs(Math.floor(other / 7) - row)
        const dx = Math.abs(other % 7 - col)
        return dx === 0 || dy === 0 || (dx === 1 && dy === 1)
      })) continue
      queens.push(cell)
      visit(nextGroup + 1)
      queens.pop()
      if (solutions.length >= 2) return
    }
  }
  visit(0)
  return solutions
}

function checkConnected(cells) {
  const group = new Set(cells)
  const reached = new Set([cells[0]])
  for (const cell of reached) {
    for (const next of [cell - 7, cell + 7, cell - 1, cell + 1]) {
      const distance = Math.abs(Math.floor(cell / 7) - Math.floor(next / 7)) + Math.abs(cell % 7 - next % 7)
      if (distance === 1 && group.has(next)) reached.add(next)
    }
  }
  assert.equal(reached.size, cells.length)
}

test('512 seeds cover the board with seven connected regions and exactly one legal solution', () => {
  const layouts = new Set()
  const placements = new Set()
  for (let seed = 0; seed < 512; seed++) {
    const { size, regions, solution } = generatePuzzle(seed)
    assert.equal(size, 7)
    assert.equal(regions.length, 49)
    const groups = Array.from({ length: 7 }, () => [])
    regions.forEach((id, cell) => {
      assert.ok(Number.isInteger(id) && id >= 0 && id < 7)
      groups[id].push(cell)
    })
    for (const cells of groups) {
      assert.ok(cells.length > 0)
      checkConnected(cells)
    }
    assert.deepEqual(independentlySolve(groups), [solution], 'seed ' + seed)
    // Canonicalize IDs so shuffling colors cannot inflate the variety count.
    layouts.add(groups.map(cells => cells.join(',')).sort().join('/'))
    placements.add(solution.join(','))
  }
  assert.equal(layouts.size, 512)
  assert.ok(placements.size > 250)
})

test('32-bit seeds are reproducible and each caller owns its board arrays', () => {
  for (const seed of [0, 1, 73, 2147483648, 4294967295]) {
    const first = generatePuzzle(seed)
    const second = generatePuzzle(seed)
    assert.deepEqual(first, second)
    first.regions.fill(-1)
    first.solution.fill(-1)
    assert.deepEqual(generatePuzzle(seed), second)
  }
})

test('version 1 keeps published board layouts and solutions stable', () => {
  // Recorded before optimizing region growth. Older saves and shared boards only store a seed.
  const digest = createHash('sha256')
  const seeds = [...Array.from({ length: 512 }, (_, i) => i), 83471, 0x80000000, 0xffffffff]
  for (const seed of seeds) {
    const { regions, solution } = generatePuzzle(seed)
    digest.update(Uint8Array.from(regions))
    digest.update(Uint8Array.from(solution))
  }
  assert.equal(digest.digest('hex'), '0b2610a007a50a53a14b463a94e2aa4219677c4e5ed0aa51ae78a5cb2ae7f825')
})

test('solver distinguishes a unique supplied example from impossible and ambiguous boards', () => {
  const example = [
    '0111111',
    '0123411',
    '0222441',
    '0254461',
    '0556661',
    '0055611',
    '0000000',
  ].join('').split('').map(Number)
  assert.equal(countSolutions(example), 1)
  assert.equal(countSolutions(Array(49).fill(0)), 0)
  assert.equal(countSolutions(Array.from({ length: 49 }, (_, cell) => cell % 7)), 2)
})
