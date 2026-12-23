import { useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent } from 'react'
import { Crown, Icon } from './Icons'
import type { Puzzle } from './puzzle'
import type { Mark } from './session'
import { useCrossOutDrag } from './useCrossOutDrag'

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

interface GameBoardProps {
  showLetters: boolean
  puzzle: Puzzle
  marks: readonly Mark[]
  conflicts: ReadonlySet<number>
  hintedCell?: number
  finished: boolean
  choosing: boolean
  disabled: boolean
  label: string
  onCycle: (cell: number) => void
  onCrossOut: (cells: Set<number>) => void
}

// Region borders and locations are constant throughout a game, including during drag previews.
function boardRows({ size, regions }: Puzzle) {
  return Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, col) => {
    const cell = row * size + col
    const region = regions[cell]!
    const [name, color] = colors[region]!
    const sameAbove = regions[cell - size] === region
    const sameLeft = regions[cell - 1] === region
    const style = {
      '--region': color,
      '--top': row ? (sameAbove ? 'var(--thin)' : 'var(--thick)') : '0px',
      '--left': col ? (sameLeft ? 'var(--thin)' : 'var(--thick)') : '0px',
      '--top-line': sameAbove ? 'var(--cell-line)' : 'var(--ink)',
      '--left-line': sameLeft ? 'var(--cell-line)' : 'var(--ink)',
    } as CSSProperties
    return { cell, region, first: regions.indexOf(region) === cell, style, location: `Row ${row + 1}, column ${col + 1}, ${name} region ${regionKey(region)}` }
  }))
}

export function GameBoard({ puzzle, showLetters, marks, conflicts, hintedCell, finished, choosing, disabled,
  label, onCycle, onCrossOut }: GameBoardProps) {
  const board = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(0)
  const rows = useMemo(() => boardRows(puzzle), [puzzle])
  const locked = finished || choosing || disabled
  const { preview, handlers } = useCrossOutDrag(board, marks, locked, onCrossOut)

  function navigate(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const cell = Number(event.currentTarget.dataset.index)
    const size = puzzle.size
    const col = cell % size
    let next: number
    switch (event.key) {
      case 'ArrowRight': next = col < size - 1 ? cell + 1 : cell; break
      case 'ArrowLeft': next = col ? cell - 1 : cell; break
      case 'ArrowUp': next = cell - size; break
      case 'ArrowDown': next = cell + size; break
      case 'Home': next = cell - col; break
      case 'End': next = cell - col + size - 1; break
      default: return
    }
    if (next === cell) return
    const target = board.current?.querySelector<HTMLButtonElement>(`[data-index="${next}"]`)
    if (!target) return
    event.preventDefault()
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  return <div className="board-grid" inert={choosing} ref={board} {...handlers} role="grid"
    aria-label={`${label}, ${puzzle.size} rows and ${puzzle.size} columns`}>
    {rows.map((row, index) => <div key={index} role="row" style={{ display: 'contents' }}>
      {row.map(({ cell, region, first, location, style }) => {
        const mark = marks[cell] === 'empty' && preview?.has(cell) ? 'x' : marks[cell]
        const conflict = conflicts.has(cell)
        return <div key={cell} role="gridcell" style={{ display: 'contents' }}>
          <button type="button" className="cell" style={style} tabIndex={active === cell ? 0 : -1}
            data-index={cell} data-region={region} data-mark={mark} data-hinted={cell === hintedCell || undefined}
            aria-invalid={conflict || undefined} aria-disabled={finished || undefined}
            aria-label={`${location}, ${mark === 'x' ? 'X mark' : mark}${conflict ? ', conflict' : ''}`}
            onFocus={() => setActive(cell)} onKeyDown={navigate} onClick={() => { if (!locked) onCycle(cell) }}>
            {showLetters && first && <span className="region-key" aria-hidden="true">{regionKey(region)}</span>}
            {mark === 'queen' ? <Crown /> : mark === 'x' ? <Icon name="cross" /> : null}
          </button>
        </div>
      })}
    </div>)}
  </div>
}
