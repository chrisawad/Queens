export interface Puzzle {
  readonly size: number
  readonly regions: readonly number[]
  /** Flat indices, one per row, ordered from top to bottom. */
  readonly solution: readonly number[]
}

const size = 7
const area = size * size
const empty = -1
const neighbors = Array.from({ length: area }, (_, cell) => {
  const adjacent: number[] = []
  if (cell >= size) adjacent.push(cell - size)
  if (cell < area - size) adjacent.push(cell + size)
  if (cell % size > 0) adjacent.push(cell - 1)
  if (cell % size < size - 1) adjacent.push(cell + 1)
  return adjacent
})

function seededRandom(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = Math.imul(state ^ (state >>> 15), state | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function shuffledRegions(random: () => number) {
  const result = Array.from({ length: size }, (_, id) => id)
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const value = result[i]!
    result[i] = result[j]!
    result[j] = value
  }
  return result
}

// These are all placements satisfying the row, column, and touching rules,
// before taking region boundaries into account. Building the list once also
// lets each seed select its starting placement uniformly.
function enumeratePlacements(): number[][] {
  const placements: number[][] = []
  const cells: number[] = []
  function visit(row: number, usedColumns: number, previousColumn: number) {
    if (row === size) {
      placements.push(cells.slice())
      return
    }
    for (let col = 0; col < size; col++) {
      const bit = 1 << col
      if (usedColumns & bit || Math.abs(previousColumn - col) <= 1) continue
      cells.push(row * size + col)
      visit(row + 1, usedColumns | bit, col)
      cells.pop()
    }
  }
  visit(0, 0, -size)
  return placements
}

const placements = enumeratePlacements()
const placementsUsing = Array.from({ length: area }, (_, cell) =>
  placements.filter(placement => placement.includes(cell)),
)

function fitsRegions(placement: readonly number[], regions: readonly number[]): boolean {
  let used = 0
  for (const cell of placement) {
    const region = regions[cell]
    if (region === undefined || region === empty || (used & (1 << region))) return false
    used |= 1 << region
  }
  return true
}

// A count capped at two distinguishes impossible, unique, and ambiguous boards.
export function countSolutions(regions: readonly number[]): number {
  let count = 0
  for (const placement of placements) {
    if (fitsRegions(placement, regions) && ++count === 2) break
  }
  return count
}

function seedRegions(solution: readonly number[], regionOrder: readonly number[]) {
  const regions = Array<number>(area).fill(empty)
  solution.forEach((cell, row) => { regions[cell] = regionOrder[row]! })
  return regions
}

function createsSolution(cell: number, regions: readonly number[]) {
  for (const placement of placementsUsing[cell]!) {
    if (fitsRegions(placement, regions)) return true
  }
  return false
}

function growRegions(solution: readonly number[], regionOrder: readonly number[], random: () => number): number[] | undefined {
  const regions = seedRegions(solution, regionOrder)
  const sizes = Array<number>(size).fill(1)
  const growth = Array.from({ length: size }, () => 0.65 + random())
  // Vary the outlines while allowing some small, approachable starting regions.
  const firstRegion = regionOrder[0]!
  growth[firstRegion] = growth[firstRegion]! * 0.4
  const rejected = Array<number>(area).fill(0)
  for (let filled = size; filled < area; filled++) {
    let chosenCell = -1
    let chosenRegion = -1
    let best = Infinity
    for (let cell = 0; cell < area; cell++) {
      if (regions[cell] !== empty) continue
      const adjacent = neighbors[cell]!
      let tried = rejected[cell]!
      for (const neighbor of adjacent) {
        const region = regions[neighbor]!
        if (region === empty || (tried & (1 << region))) continue
        tried |= 1 << region
        // Count in place. The neighbor order determines which candidate receives each seeded draw.
        let sharedEdges = 0
        for (const index of adjacent) if (regions[index] === region) sharedEdges++
        const weight = growth[region]! * sharedEdges ** 2 / Math.sqrt(sizes[region]!)
        // An exponential race chooses each frontier entry in proportion to its weight.
        const score = -Math.log(1 - random()) / weight
        if (score >= best) continue
        best = score
        chosenCell = cell
        chosenRegion = region
      }
    }
    if (chosenCell === -1) return undefined
    regions[chosenCell] = chosenRegion
    // Only a placement using the new square can become possible in this step.
    // Once possible, it would survive all subsequent growth on this attempt.
    if (createsSolution(chosenCell, regions)) {
      regions[chosenCell] = empty
      rejected[chosenCell] = rejected[chosenCell]! | (1 << chosenRegion)
      filled--
    } else {
      sizes[chosenRegion] = sizes[chosenRegion]! + 1
    }
  }
  return regions
}

function growFallback(solution: readonly number[], regionOrder: readonly number[]): number[] {
  // Six singleton regions force their queens, and the remaining column forces
  // the seventh. Non-touching seed squares leave their complement connected.
  const regions = seedRegions(solution, regionOrder)
  const frontier = [solution[0]!]
  for (const cell of frontier) {
    for (const neighbor of neighbors[cell]!) {
      if (regions[neighbor] !== empty) continue
      regions[neighbor] = regionOrder[0]!
      frontier.push(neighbor)
    }
  }
  return regions
}

export function generatePuzzle(seed: number): Puzzle {
  const random = seededRandom(seed)
  const order = shuffledRegions(random)
  const solution = placements[Math.floor(random() * placements.length)]!
  for (let attempt = 0; attempt < 24; attempt++) {
    const regions = growRegions(solution, order, random)
    if (regions && countSolutions(regions) === 1) {
      return { size, regions, solution: solution.slice() }
    }
  }
  const regions = growFallback(solution, order)
  if (regions.includes(empty) || countSolutions(regions) !== 1) throw new Error('Invalid fallback puzzle')
  return { size, regions, solution: solution.slice() }
}
