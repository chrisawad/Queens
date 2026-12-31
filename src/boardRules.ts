import type { Puzzle } from './puzzle.ts'

export const colors = [
  ['Lilac', 'color-mix(in srgb, var(--violet) 43%, var(--cream))'],
  ['Rose', 'color-mix(in srgb, var(--coral) 55%, var(--cream))'],
  ['Marigold', 'color-mix(in srgb, var(--yellow) 55%, var(--cream))'],
  ['Mint', 'color-mix(in srgb, var(--mint) 48%, var(--cream))'],
  ['Sky', 'color-mix(in srgb, var(--sky) 47%, var(--cream))'],
  ['Apricot', 'color-mix(in srgb, var(--honey) 78%, var(--coral))'],
  ['Pearl', '#d5cbdc'],
] as const
export const regionColors = colors.map(([, color]) => color)

export function regionKey(region: number) { return String.fromCharCode(65 + region) }

export function conflictReason(puzzle: Pick<Puzzle, 'size' | 'regions'>, a: number, b: number): string {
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
