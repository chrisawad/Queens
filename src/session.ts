import { generatePuzzle, type Puzzle } from './puzzle.ts'

export type Mark = 'empty' | 'x' | 'queen'

export interface GameSession {
  seed: number
  number: number
  marks: Mark[]
  history: { cell: number; previous: Mark; continuesStroke?: boolean }[]
  elapsedMs: number
  finished: boolean
}

const storageKey = 'queens.session.v1'
const markCount = 49
let lastSnapshot: string | null = null
let currentMarks: Mark[] | undefined

export function freshSession(seed: number, number: number): GameSession {
  return { seed, number, marks: Array<Mark>(markCount).fill('empty'), history: [], elapsedMs: 0, finished: false }
}

export function nextSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]
}

function isMark(value: unknown): value is Mark {
  return value === 'empty' || value === 'queen' || value === 'x'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

function validSession(data: unknown): data is GameSession {
  if (!isRecord(data)) return false
  return isIntegerInRange(data.seed, 0, 0xffffffff)
    && isIntegerInRange(data.number, 1, Number.MAX_SAFE_INTEGER)
    && Array.isArray(data.marks) && data.marks.length === markCount && data.marks.every(isMark)
    && Array.isArray(data.history) && data.history.every(change =>
      isRecord(change) && isIntegerInRange(change.cell, 0, markCount - 1) && isMark(change.previous)
      && (change.continuesStroke === undefined || typeof change.continuesStroke === 'boolean'))
    && typeof data.elapsedMs === 'number' && Number.isFinite(data.elapsedMs) && data.elapsedMs >= 0
    && typeof data.finished === 'boolean'
}

export function initSession(): GameSession {
  try {
    const saved = localStorage.getItem(storageKey)
    lastSnapshot = saved
    if (saved) {
      const data: unknown = JSON.parse(saved)
      if (validSession(data)) {
        data.finished = inspect(generatePuzzle(data.seed), data.marks).won
        currentMarks = data.marks
        return data
      }
    }
  } catch {
    // Private browsing, unavailable storage, or invalid JSON can still start a game.
  }
  const first = freshSession(10, 1)
  currentMarks = first.marks
  return first
}

export function saveSession(game: GameSession): void {
  try {
    const json = JSON.stringify(game)
    localStorage.setItem(storageKey, json)
    lastSnapshot = json
    currentMarks = game.marks
  } catch {
    // The in-memory session remains playable if storage is unavailable or full.
  }
}

export function savedElsewhere(): boolean {
  try { return localStorage.getItem(storageKey) !== lastSnapshot }
  catch { return false }
}

// A timer tick or a closing tab may arrive after a move in the installed app.
// Only an explicit gameplay action may replace another window's latest save.
export function checkpointSession(game: GameSession): void {
  if (currentMarks === game.marks && !savedElsewhere()) saveSession(game)
}

function conflictReason(puzzle: Puzzle, a: number, b: number): string {
  const rowA = Math.floor(a / puzzle.size)
  const rowB = Math.floor(b / puzzle.size)
  const colA = a % puzzle.size
  const colB = b % puzzle.size
  if (rowA === rowB) return 'Two queens share a row.'
  if (colA === colB) return 'Two queens share a column.'
  if (puzzle.regions[a] === puzzle.regions[b]) return 'Two queens share a color region.'
  if (Math.abs(rowA - rowB) === 1 && Math.abs(colA - colB) === 1) {
    return 'Two queens touch at a corner.'
  }
  return ''
}

export function inspect(puzzle: Puzzle, marks: Mark[]) {
  const queens: number[] = []
  const conflicts = new Set<number>()
  let reason = ''
  marks.forEach((mark, cell) => {
    if (mark !== 'queen') return
    for (const other of queens) {
      const issue = conflictReason(puzzle, cell, other)
      if (issue) {
        conflicts.add(cell)
        conflicts.add(other)
        reason ||= issue
      }
    }
    queens.push(cell)
  })
  return { queens, conflicts, reason, won: queens.length === puzzle.size && conflicts.size === 0 }
}

export function hintFor(puzzle: Puzzle, marks: Mark[]): { cell: number; text: string } | null {
  const { queens, conflicts } = inspect(puzzle, marks)
  const solution = new Set(puzzle.solution)
  const misplaced = queens.find(cell => conflicts.has(cell) && !solution.has(cell))
    ?? queens.find(cell => !solution.has(cell))
  if (misplaced !== undefined) {
    const partner = queens.find(cell => cell !== misplaced && conflictReason(puzzle, cell, misplaced))
    const explanation = partner === undefined
      ? 'This queen leaves the puzzle without a solution.'
      : conflictReason(puzzle, partner, misplaced)
    return { cell: misplaced, text: explanation + ' Clear the highlighted queen.' }
  }
  const crossed = puzzle.solution.find(cell => marks[cell] === 'x')
  if (crossed !== undefined) {
    return { cell: crossed, text: 'The highlighted X rules out a square needed for a queen. Tap it to place her.' }
  }
  const remaining = puzzle.solution.filter(cell => marks[cell] !== 'queen')
  if (!remaining.length) return null
  const candidates = marks.flatMap((mark, cell) =>
    mark === 'empty' && queens.every(other => !conflictReason(puzzle, cell, other)) ? [cell] : [])
  const groups: { name: string; id: (cell: number) => number }[] = [
    { name: 'region', id: cell => puzzle.regions[cell] },
    { name: 'row', id: cell => Math.floor(cell / puzzle.size) },
    { name: 'column', id: cell => cell % puzzle.size },
  ]
  for (const { name, id } of groups) {
    const counts = Array<number>(puzzle.size).fill(0)
    candidates.forEach(cell => { counts[id(cell)]++ })
    const forced = remaining.find(cell => counts[id(cell)] === 1)
    if (forced !== undefined) {
      return { cell: forced, text: 'Only the highlighted square is available for a queen in this ' + name + '.' }
    }
  }
  return { cell: remaining[0], text: 'A queen belongs in the highlighted square. Once placed, she rules out the rest of her row, column, and region.' }
}
