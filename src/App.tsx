import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent } from 'react'
import { Crown, Icon } from './Icons'
import { useCrossOutDrag } from './useCrossOutDrag'
import { GameChrome, WinCelebration, readBoardSide, saveBoardSide } from './GameChrome'
import type { BoardSide } from './GameChrome'
import { generatePuzzle } from './puzzle'
import { checkpointSession, freshSession, hintFor, initSession, inspect, nextSeed, savedElsewhere, saveSession } from './session'
import type { GameSession, Mark } from './session'

const colors = [
  ['Lilac', 'color-mix(in srgb, var(--violet) 43%, var(--cream))'],
  ['Rose', 'color-mix(in srgb, var(--coral) 55%, var(--cream))'],
  ['Marigold', 'color-mix(in srgb, var(--yellow) 55%, var(--cream))'],
  ['Mint', 'color-mix(in srgb, var(--mint) 48%, var(--cream))'],
  ['Sky', 'color-mix(in srgb, var(--sky) 47%, var(--cream))'],
  ['Apricot', 'color-mix(in srgb, var(--honey) 78%, var(--coral))'],
  ['Pearl', '#d5cbdc'],
]
const nextMark: Record<Mark, Mark> = { empty: 'x', x: 'queen', queen: 'empty' }
const rules = [
  { icon: 'lines', title: 'Rows & columns', detail: 'Place one queen in each row and column.' },
  { icon: 'regions', title: 'Color regions', detail: 'Each colored region needs exactly one queen.' },
  { icon: 'space', title: 'Give queens space', detail: 'Queens cannot touch, even at the corners.' },
] as const
type Modal = 'help' | 'reset' | 'new' | null

function formatTime(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

// A checkpoint belongs to one position. Background tabs and open dialogs pause the clock.
function useClock(game: GameSession, paused: boolean) {
  const [display, setDisplay] = useState(game.elapsedMs)
  const currentTime = useRef(() => game.elapsedMs)
  const lastPosition = useRef({ game, elapsedMs: game.elapsedMs })
  useEffect(() => {
    let bank = lastPosition.current.game === game ? lastPosition.current.elapsedMs : game.elapsedMs
    let started: number | null = null
    const read = () => bank + (started === null ? 0 : performance.now() - started)
    currentTime.current = read
    const checkpoint = () => {
      const elapsedMs = read()
      setDisplay(elapsedMs)
      checkpointSession({ ...game, elapsedMs })
    }
    const visibility = () => {
      bank = read()
      started = document.hidden || game.finished || paused ? null : performance.now()
      checkpoint()
    }
    visibility()
    const interval = window.setInterval(() => { if (started !== null) checkpoint() }, 1000)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', checkpoint)
    return () => {
      lastPosition.current = { game, elapsedMs: read() }
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', checkpoint)
    }
  }, [game, paused])
  return { display, currentTime }
}

function RuleList() {
  return <ul className="rule-list">{rules.map(({ icon, title, detail }) =>
    <li key={icon}><span className={'rule-icon ' + icon}><Icon name={icon} /></span>
      <div><strong>{title}</strong><p>{detail}</p></div></li>)}</ul>
}

export default function App() {
  const [game, setGame] = useState(initSession)
  const [boardSide, setBoardSide] = useState(readBoardSide)
  const puzzle = useMemo(() => generatePuzzle(game.seed), [game.seed])
  const position = useMemo(() => inspect(puzzle, game.marks), [puzzle, game.marks])
  const [hint, setHint] = useState<ReturnType<typeof hintFor>>(null)
  const [modal, setModal] = useState<Modal>(null)
  const [chromeOpen, setChromeOpen] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const [active, setActive] = useState(0)
  const board = useRef<HTMLDivElement>(null)
  const { display, currentTime } = useClock(game, Boolean(modal) || chromeOpen)
  const boardNumber = String(game.number).padStart(3, '0')
  function changeBoardSide(side: BoardSide) {
    setBoardSide(side)
    saveBoardSide(side)
  }
  useEffect(() => {
    function resume() {
      if (document.hidden || !savedElsewhere()) return
      setHint(null)
      setGame(initSession())
    }
    window.addEventListener('focus', resume)
    window.addEventListener('pageshow', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.removeEventListener('focus', resume)
      window.removeEventListener('pageshow', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [])
  useEffect(() => {
    if (modal && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [modal])

  function updateMarks(marks: Mark[], history: GameSession['history']) {
    setHint(null)
    const next = { ...game, marks, history, finished: inspect(puzzle, marks).won, elapsedMs: currentTime.current() }
    saveSession(next)
    setGame(next)
  }
  function cycle(cell: number) {
    if (game.finished) return
    const marks = [...game.marks]
    const previous = marks[cell]
    marks[cell] = nextMark[previous]
    updateMarks(marks, [...game.history, { cell, previous }])
  }
  const { preview, handlers } = useCrossOutDrag(board, game.marks, game.finished || Boolean(modal) || chromeOpen, cells => {
    const marks = [...game.marks]
    const history = [...game.history]
    for (const cell of cells) {
      if (marks[cell] !== 'empty') continue
      marks[cell] = 'x'
      history.push({ cell, previous: 'empty', continuesStroke: history.length > game.history.length })
    }
    if (history.length > game.history.length) updateMarks(marks, history)
  })
  function undo() {
    let start = game.history.length
    if (!start) return
    const marks = [...game.marks]
    do {
      const change = game.history[--start]
      marks[change.cell] = change.previous
    } while (start > 0 && game.history[start].continuesStroke)
    updateMarks(marks, game.history.slice(0, start))
  }
  function startBoard(replace: boolean) {
    let seed = game.seed
    if (replace) {
      do { seed = nextSeed() } while (seed === game.seed)
    }
    setHint(null)
    setActive(0)
    const next = freshSession(seed, game.number + (replace ? 1 : 0))
    saveSession(next)
    setGame(next)
  }
  function open(action: Exclude<Modal, null>) {
    if (action === 'new' && (game.finished || game.marks.every(mark => mark === 'empty'))) {
      startBoard(true)
      return
    }
    setGame({ ...game, elapsedMs: currentTime.current() })
    setModal(action)
  }
  function close() {
    const confirmed = dialog.current?.returnValue === 'confirm'
    if (dialog.current) dialog.current.returnValue = ''
    if (confirmed && (modal === 'new' || modal === 'reset')) startBoard(modal === 'new')
    setModal(null)
  }
  function navigate(event: KeyboardEvent<HTMLButtonElement>, cell: number) {
    const side = puzzle.size
    const col = cell % side
    const row = Math.floor(cell / side)
    const directions: Record<string, number> = {
      ArrowRight: col < side - 1 ? cell + 1 : cell,
      ArrowLeft: col ? cell - 1 : cell,
      ArrowUp: row ? cell - side : cell,
      ArrowDown: row < side - 1 ? cell + side : cell,
      Home: cell - col, End: cell - col + side - 1,
    }
    if (!(event.key in directions)) return
    event.preventDefault()
    board.current?.querySelector<HTMLButtonElement>('[data-index="' + directions[event.key] + '"]')?.focus()
  }

  return <div className="app-shell" data-board-side={boardSide}><div className="game-workspace">
    <header className="masthead"><div className="masthead-inner">
      <div className="brand"><span className="brand-seal"><Crown gold /></span><h1>Queens</h1></div>
      <nav aria-label="Game controls">
        <button className="help-button" aria-label="How to play" onClick={() => open('help')}><Icon name="help" /><span>How to play</span></button>
        <button className="primary" aria-label="New board" onClick={() => open('new')}><Icon name="plus" /><span className="new-label">New board</span></button>
        <GameChrome boardSide={boardSide} onBoardSideChange={changeBoardSide}
          beforeUpdate={() => checkpointSession({ ...game, elapsedMs: currentTime.current() })} onDialogChange={setChromeOpen} />
      </nav>
    </div></header>

    <main className="game-layout" aria-labelledby="board-title">
      <div className="play-area">
        <div className="board-heading">
          <div><div className="board-size"><Icon name="grid" />7 × 7 logic puzzle</div>
            <h2 id="board-title">Board <span>{boardNumber}</span></h2></div>
          <div className="timer" role="timer" aria-label="Elapsed time"><Icon name="time" />{formatTime(display)}</div>
        </div>
        <div className={'board-frame' + (position.won ? ' complete' : '')}>
          <div className="board-grid" ref={board} {...handlers} role="group" aria-label={'Board ' + boardNumber + ', 7 rows and 7 columns'}>{puzzle.regions.map((region, cell) => {
            const mark = game.marks[cell] === 'empty' && preview?.has(cell) ? 'x' : game.marks[cell]
            const col = cell % puzzle.size
            const row = Math.floor(cell / puzzle.size)
            const isConflict = position.conflicts.has(cell)
            const hinted = cell === hint?.cell
            const style = {
              '--region': colors[region][1],
              '--top': row ? (puzzle.regions[cell - puzzle.size] === region ? 'var(--thin)' : 'var(--thick)') : '0px',
              '--left': col ? (puzzle.regions[cell - 1] === region ? 'var(--thin)' : 'var(--thick)') : '0px',
              '--top-line': puzzle.regions[cell - puzzle.size] === region ? 'var(--cell-line)' : 'var(--ink)',
              '--left-line': puzzle.regions[cell - 1] === region ? 'var(--cell-line)' : 'var(--ink)',
            } as CSSProperties
            return <button type="button" key={cell} className="cell" style={style} tabIndex={active === cell ? 0 : -1}
              data-index={cell} data-region={region} data-mark={mark} data-hinted={hinted || undefined}
              aria-invalid={isConflict || undefined} aria-disabled={game.finished || undefined}
              aria-label={`Row ${row + 1}, column ${col + 1}, ${colors[region][0]} region, ${mark === 'x' ? 'X mark' : mark}${isConflict ? ', conflict' : ''}`}
              onFocus={() => setActive(cell)} onKeyDown={event => navigate(event, cell)} onClick={() => cycle(cell)}>
              {mark === 'queen' ? <Crown /> : mark === 'x' ? <Icon name="cross" /> : null}
            </button>
          })}</div>
        </div>
        <div className={'board-note' + (hint ? ' hint-note' : position.reason ? ' conflict-note' : '')} role="status">
          {hint ? <><Icon name="hint" /><span>{hint.text}</span></> : position.reason ? <><Icon name="help" /><span>{position.reason}</span></> :
            position.won ? <><Icon name="check" /><span>All seven queens are in place.</span></> :
            <><Icon name="tap" /><span>Tap or drag for <b>×</b>, tap twice for <span className="tap-crown"><Crown />.</span></span></>}
        </div>
        <div className="board-tools" role="group" aria-label="Board controls">
          <button disabled={!game.history.length} onClick={undo}><Icon name="undo" />Undo</button>
          <button className="hint-button" disabled={game.finished} onClick={() => setHint(hintFor(puzzle, game.marks))}><Icon name="hint" />Hint</button>
          <button disabled={!game.history.length && game.marks.every(mark => mark === 'empty')} onClick={() => open('reset')}><Icon name="reset" />Reset</button>
        </div>
      </div>

      <aside className="side-rail" aria-label="Puzzle progress and rules">
        <section className={'court-card' + (position.won ? ' won' : '')} aria-labelledby="court-title">
          <div className="court-art" aria-hidden="true" />
          <div className="court-body">
            <div className="court-heading"><h2 id="court-title">{position.won ? 'Court complete!' : 'Your court'}</h2>
              <span className="court-count"><b>{position.queens.length}</b> / 7</span></div>
            <p>{position.won ? 'Seven queens, perfectly placed.' : 'Queens placed'}</p>
            <div className="crown-track" aria-label="Region progress">
              {colors.map(([name, color], i) => {
                const occupied = position.queens.filter(cell => puzzle.regions[cell] === i)
                return <span key={name} className={'crown-slot' + (occupied.length ? ' occupied' : '')}
                  style={{ '--region': color } as CSSProperties} role="img" aria-label={name + ' region: ' + occupied.length + ' queens'}>
                  <Crown outline={!occupied.length} /></span>
              })}
            </div>
            {position.won && <button className="primary play-again" onClick={() => open('new')}><Icon name="plus" />Play another board</button>}
          </div>
        </section>
        <section className="rules-card" aria-labelledby="quick-rules"><h2 id="quick-rules">Quick rules</h2><RuleList /></section>
      </aside>
    </main></div>
    <WinCelebration won={position.won} />
    <dialog ref={dialog} aria-labelledby="dialog-title" onClose={close}>
      {modal === 'help' ? <>
        <span className="dialog-seal"><Crown gold /></span><h1 id="dialog-title">How to play</h1><RuleList />
        <h2>Mark a square</h2>
        <div className="tap-sequence">
          <span><i><Icon name="cross" /></i>First tap</span>
          <span><i><Crown /></i>Second tap</span>
          <span><i></i>Third tap</span>
        </div>
        <p>Drag across empty squares to mark them with Xs. Undo removes the whole stroke. Tap an X for a queen, then tap again to clear. Queens may share a longer diagonal.</p>
        <p className="keyboard-tip">Use the arrow keys to move and Enter or Space to mark a square.</p>
        <form method="dialog"><button className="primary" autoFocus>Got it</button></form>
      </> : <>
        <span className="dialog-seal"><Icon name={modal === 'reset' ? 'reset' : 'grid'} /></span>
        <h1 id="dialog-title">{modal === 'reset' ? 'Reset this board?' : 'Start a new board?'}</h1>
        <p>{modal === 'reset' ? 'Clear your marks and restart the timer on this puzzle.' : 'Your current board and its marks will be replaced by a fresh puzzle.'}</p>
        <form method="dialog"><button value="cancel" autoFocus>Cancel</button>
          <button className="primary" value="confirm">{modal === 'reset' ? 'Reset' : 'New board'}</button></form>
      </>}
    </dialog>
  </div>
}
