import { colors, conflictReason } from './boardRules.ts'
import type { Puzzle } from './puzzle.ts'
import type { Mark } from './session.ts'

// The hint engine sees only the geometry and the player's marks.
type Board = Pick<Puzzle, 'size' | 'regions'>
type Kind = 'row' | 'column' | 'region'
type Unit = { kind: Kind; id: number; cells: number[] }
type Position = Unit[]
type Place = (position: Position, cell: number) => Position

export type Proof = {
  group: string
  choices: { square: string; result: Proof }[]
  length: number
}

export type Hint = {
  rule: 'single' | 'lock' | 'pair' | 'triple' | 'blocked' | 'contradiction' | 'correction'
  action: 'place' | 'exclude' | 'remove'
  cell: number
  targets: number[]
  sources: number[]
  text: string
  proof?: Proof
}

const kinds: Kind[] = ['row', 'column', 'region']

function index(board: Board, kind: Kind, cell: number) {
  if (kind === 'row') return Math.floor(cell / board.size)
  if (kind === 'column') return cell % board.size
  return board.regions[cell]!
}

export function squareName(board: Board, cell: number) {
  return 'row ' + (index(board, 'row', cell) + 1) + ', column ' + (index(board, 'column', cell) + 1)
}

function label(kind: Kind, ids: number[]) {
  const names = ids.map(id => kind === 'region' ? colors[id]![0] : String(id + 1))
  const last = names.pop()
  const list = names.length ? names.join(', ') + ' and ' + last : last
  const noun = kind + (ids.length > 1 ? 's' : '')
  return kind === 'region' ? 'the ' + list + ' ' + noun : noun + ' ' + list
}

function name(unit: Unit) { return label(unit.kind, [unit.id]) }
export function capitalize(s: string) { return s[0]!.toUpperCase() + s.slice(1) }

function exclude(position: Position, cell: number): Position {
  return position.map(unit => unit.cells.includes(cell)
    ? { ...unit, cells: unit.cells.filter(candidate => candidate !== cell) }
    : unit)
}

// An empty group proves a contradiction. Otherwise every choice in the tightest
// group must fail before we can reject the assumption. Stop at the first valid completion.
function contradiction(board: Board, position: Position, place: Place): Proof | null {
  if (!position.length) return null
  const group = position.reduce((best, unit) => unit.cells.length < best.cells.length ? unit : best)
  const choices: Proof['choices'] = []
  let length = 1
  for (const cell of group.cells) {
    const result = contradiction(board, place(position, cell), place)
    if (!result) return null
    choices.push({ square: squareName(board, cell), result })
    length += result.length
  }
  return { group: name(group), choices, length }
}

function explainFailure(cell: number, action: Hint['action'], proof: Proof): Hint {
  const assumption = action === 'remove' ? 'Keeping this queen' : action === 'place' ? 'Keeping this X' : 'A queen here'
  const instruction = action === 'remove' ? 'Remove it.' : action === 'place' ? 'Tap the X to place a queen.' : 'Cross out this square.'
  const first = proof.choices[0]
  const why = !first ? 'leaves no space in ' + proof.group :
    proof.choices.length > 1 ? 'rules out every option in ' + proof.group :
    proof.length === 2 ? 'forces a queen in ' + first.square + ', blocking ' + first.result.group :
    'forces a queen in ' + first.square + ', which leads to a dead end'
  return {
    cell, action, targets: [cell], sources: [],
    rule: action === 'exclude' ? 'contradiction' : 'correction',
    text: assumption + ' ' + why + '. ' + instruction,
    proof: first ? proof : undefined,
  }
}

// Two rows with the same two columns reserve both columns, whichever way
// the queens go. This also works with regions and with groups of three.
function* subsets(units: Unit[], count: number, start = 0): Generator<Unit[]> {
  for (let i = start; i <= units.length - count; i++) {
    const unit = units[i]!
    if (count === 1) yield [unit]
    else for (const rest of subsets(units, count - 1, i + 1)) yield [unit, ...rest]
  }
}

function lockedGroups(board: Board, position: Position, count: 1 | 2 | 3): Hint | undefined {
  for (const from of kinds) {
    const groups = position.filter(unit => unit.kind === from)
    for (const subset of subsets(groups, count)) {
      const sources = subset.flatMap(unit => unit.cells)
      for (const to of kinds) {
        if (from === to) continue
        const ids = [...new Set(sources.map(cell => index(board, to, cell)))]
        if (ids.length !== count) continue
        const targets = groups.filter(unit => !subset.includes(unit))
          .flatMap(unit => unit.cells.filter(cell => ids.includes(index(board, to, cell))))
        if (!targets.length) continue
        const origin = capitalize(label(from, subset.map(unit => unit.id)))
        const reserved = label(to, ids.sort((a, b) => a - b))
        const reason = count === 1 ? origin + ' needs its queen in ' + reserved :
          origin + ' can only use ' + reserved + '. They need one each'
        return {
          rule: count === 1 ? 'lock' : count === 2 ? 'pair' : 'triple',
          action: 'exclude', cell: targets[0]!, targets, sources,
          text: reason + '. Cross out the ' + (targets.length === 1 ? 'dashed square.' : 'dashed squares.'),
        }
      }
    }
  }
}

export function hintFor(board: Board, marks: readonly Mark[]): Hint | null {
  const cells = board.regions.map((_, cell) => cell)
  // Precompute the attacks once per request. Distant diagonals are legal.
  const attacks = cells.map(a => cells.map(b => Boolean(conflictReason(board, a, b))))
  const place: Place = (position, cell) => position.filter(unit => !unit.cells.includes(cell))
    .map(unit => ({ ...unit, cells: unit.cells.filter(candidate => !attacks[cell]![candidate]) }))
  const initial: Position = kinds.flatMap(kind => Array.from({ length: board.size }, (_, id) => ({
    kind, id, cells: cells.filter(cell => index(board, kind, cell) === id),
  })))

  // Keep only consistent assumptions. This prevents a bad X from making an
  // unrelated queen look forced, even when there are several mistakes.
  const queens: number[] = []
  let position = initial
  let mistake: number | undefined
  for (const mark of ['queen', 'x'] as const) {
    for (const cell of cells) {
      if (marks[cell] !== mark) continue
      if (queens.some(q => attacks[q]![cell])) {
        if (mark === 'queen') mistake ??= cell
        continue
      }
      const next = mark === 'queen' ? place(position, cell) : exclude(position, cell)
      if (contradiction(board, next, place)) {
        mistake ??= cell
      } else {
        if (mark === 'queen') queens.push(cell)
        position = next
      }
    }
  }
  if (mistake !== undefined) {
    const queen = marks[mistake] === 'queen'
    const other = queen ? queens.find(q => attacks[q]![mistake]) : undefined
    if (other !== undefined) {
      // The conflict explains why both cannot stay. Prove which queen to
      // remove using the board alone, without assuming either queen is right.
      const proof = contradiction(board, place(initial, mistake), place)
      return { rule: 'correction', action: 'remove', cell: mistake, targets: [mistake], sources: [other],
        text: conflictReason(board, mistake, other) + ' Remove the queen in the dashed square.', proof: proof ?? undefined }
    }
    const failed = queen ? place(position, mistake) : exclude(position, mistake)
    return explainFailure(mistake, queen ? 'remove' : 'place', contradiction(board, failed, place)!)
  }
  if (!position.length) return null

  const single = position.find(unit => unit.cells.length === 1)
  if (single) {
    const cell = single.cells[0]!
    return { rule: 'single', action: 'place', cell, targets: [cell], sources: [],
      text: 'Only the highlighted square can hold the queen in ' + name(single) + '.' }
  }

  const locked = lockedGroups(board, position, 1) ?? lockedGroups(board, position, 2) ?? lockedGroups(board, position, 3)
  if (locked) return locked

  const candidates = position.filter(unit => unit.kind === 'row').flatMap(unit => unit.cells)
  for (const cell of candidates) {
    const blocked = position.find(unit => !unit.cells.includes(cell) && unit.cells.every(c => attacks[cell]![c]))
    if (blocked) {
      return { rule: 'blocked', action: 'exclude', cell, targets: [cell], sources: blocked.cells,
        text: 'A queen here would block every option in ' + name(blocked) + '. Cross out the dashed square.' }
    }
  }

  // Prefer the shortest demonstration, never an arbitrary answer from the key.
  let best: Hint | null = null
  for (const cell of candidates) {
    const proof = contradiction(board, place(position, cell), place)
    if (proof && (!best || proof.length < best.proof!.length)) {
      best = explainFailure(cell, 'exclude', proof)
      if (proof.length === 2) break
    }
  }
  return best
}
