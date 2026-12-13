import { useCallback, useEffect, useRef, useState } from 'react'
import type { MouseEvent, PointerEvent, RefObject } from 'react'
import type { Mark } from './session'

type BoardPointer = PointerEvent<HTMLDivElement>
type Stroke = {
  pointerId: number
  button: HTMLElement
  cells: Set<number>
  x: number
  y: number
  sampleDistance: number
}

function cellAt(grid: HTMLElement, x: number, y: number) {
  const button = document.elementFromPoint(x, y)?.closest<HTMLElement>('.cell[data-index]')
  return button && grid.contains(button) ? Number(button.dataset.index) : null
}

export function useCrossOutDrag(board: RefObject<HTMLDivElement | null>, marks: readonly Mark[], disabled: boolean, crossOut: (cells: Set<number>) => void) {
  const stroke = useRef<Stroke | null>(null)
  const suppressClick = useRef(false)
  const [preview, setPreview] = useState<Set<number> | null>(null)

  const cancel = useCallback(() => {
    if (!stroke.current) return
    stroke.current = null
    suppressClick.current = true
    setPreview(null)
  }, [])

  // Discard unfinished strokes when a move or dialog replaces the current position.
  useEffect(() => cancel, [cancel, marks, disabled])

  useEffect(() => {
    const grid = board.current
    function preventFling(event: TouchEvent) {
      // A fast swipe can otherwise start a fling that consumes the next tap on Undo.
      if (event.cancelable && stroke.current && stroke.current.cells.size > 1) event.preventDefault()
    }
    grid?.addEventListener('touchmove', preventFling, { passive: false })
    window.addEventListener('blur', cancel)
    return () => {
      grid?.removeEventListener('touchmove', preventFling)
      window.removeEventListener('blur', cancel)
    }
  }, [board, cancel])

  function start(event: BoardPointer) {
    if (disabled || !event.isPrimary || event.button !== 0 || stroke.current) return
    const button = (event.target as Element).closest<HTMLElement>('.cell[data-index]')
    if (!button) return
    suppressClick.current = false
    stroke.current = {
      pointerId: event.pointerId, button, cells: new Set([Number(button.dataset.index)]),
      x: event.clientX, y: event.clientY, sampleDistance: Math.max(1, button.clientWidth / 4),
    }
    button.setPointerCapture(event.pointerId)
  }

  function trace(event: BoardPointer) {
    const path = stroke.current
    if (!path || path.pointerId !== event.pointerId || disabled) return
    const previousSize = path.cells.size
    const dx = event.clientX - path.x
    const dy = event.clientY - path.y
    // Interpolate between events so fast sweeps also reach the intervening squares.
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / path.sampleDistance))
    for (let i = 1; i <= steps; i++) {
      const cell = cellAt(event.currentTarget, path.x + dx * i / steps, path.y + dy * i / steps)
      if (cell !== null) path.cells.add(cell)
    }
    path.x = event.clientX
    path.y = event.clientY
    if (path.cells.size !== previousSize) setPreview(new Set(path.cells))
  }

  function finish(event: BoardPointer) {
    const path = stroke.current
    if (!path || path.pointerId !== event.pointerId) return
    trace(event)
    stroke.current = null
    setPreview(null)
    const dragged = path.cells.size > 1
    suppressClick.current = dragged || cellAt(event.currentTarget, event.clientX, event.clientY) === null
    if (dragged && !disabled) crossOut(path.cells)
  }

  function click(event: MouseEvent) {
    // Keyboard and assistive-technology activation still use the cell's native click.
    if (event.detail && suppressClick.current) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  return {
    preview,
    handlers: {
      onPointerDown: start, onPointerMove: trace, onPointerUp: finish, onClickCapture: click,
      onPointerCancel(event: BoardPointer) {
        if (stroke.current?.pointerId === event.pointerId) cancel()
      },
      onLostPointerCapture(event: BoardPointer) {
        if (stroke.current?.pointerId === event.pointerId && event.target === stroke.current.button) cancel()
      },
    },
  }
}
