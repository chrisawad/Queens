import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent } from 'react'
import { Crown, Icon } from './Icons'
import { useCrossOutDrag } from './useCrossOutDrag'
import { GameChrome, WinCelebration, readBoardSide, saveBoardSide } from './GameChrome'
import type { BoardSide } from './GameChrome'
import { generatePuzzle } from './puzzle'
import { checkpointSession, eligibleOpening, endOpeningEligibility, freshSession, hintFor, initSession, inspect, nextSeed, randomKey, replaySeed, savedElsewhere, saveSession, startStandard } from './session'
import type { GameSession, Mark } from './session'
import { linkedLeaderboard, promote, submit } from './leaderboard'
import type { RankedAttempt } from './leaderboard'
import { formatTime, HistoryDialog, messageFor, ModePicker, OpeningScoreDialog, openingSkipExplanation, PromotionDialog, ScoreDialog } from './RankedPlay'
import type { HistoryBoard } from './RankedPlay'

const colors = [
  ['Lilac', 'color-mix(in srgb, var(--violet) 43%, var(--cream))'],
  ['Rose', 'color-mix(in srgb, var(--coral) 55%, var(--cream))'],
  ['Marigold', 'color-mix(in srgb, var(--yellow) 55%, var(--cream))'],
  ['Mint', 'color-mix(in srgb, var(--mint) 48%, var(--cream))'],
  ['Sky', 'color-mix(in srgb, var(--sky) 47%, var(--cream))'],
  ['Apricot', 'color-mix(in srgb, var(--honey) 78%, var(--coral))'],
  ['Pearl', '#d5cbdc'],
]
const regionColors = colors.map(([, color]) => color)
const isReplay = replaySeed !== null
const nextMark: Record<Mark, Mark> = { empty: 'x', x: 'queen', queen: 'empty' }
const rules = [
  { icon: 'lines', title: 'Rows & columns', detail: 'Place one queen in each row and column.' },
  { icon: 'regions', title: 'Color regions', detail: 'Each colored region needs exactly one queen.' },
  { icon: 'space', title: 'Give queens space', detail: 'Queens cannot touch, even at the corners.' },
] as const
type Modal = 'help' | 'reset' | 'new' | null

// Only standard games pause when the document is hidden or a dialog opens.
function useClock(game: GameSession, paused: boolean) {
  const [display, setDisplay] = useState(game.elapsedMs)
  const currentTime = useRef(() => game.elapsedMs)
  const lastPosition = useRef({ game, elapsedMs: game.elapsedMs })
  useEffect(() => {
    let bank = lastPosition.current.game === game ? lastPosition.current.elapsedMs : game.elapsedMs
    let started: number | null = null
    const read = () => game.ranked
      ? (game.finished ? game.elapsedMs : Math.max(0, Date.now() - game.ranked.localStart))
      : bank + (started === null ? 0 : performance.now() - started)
    currentTime.current = read
    const checkpoint = () => {
      const elapsedMs = read()
      setDisplay(elapsedMs)
      checkpointSession({ ...game, elapsedMs })
    }
    const visibility = () => {
      bank = read()
      started = document.hidden || game.finished || game.choosing || (paused && !game.ranked) ? null : performance.now()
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
  const [showScores, setShowScores] = useState(false)
  const [sharedBoard, setSharedBoard] = useState(linkedLeaderboard)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyBoard, setHistoryBoard] = useState<HistoryBoard | null>(null)
  const [dismissedScore, setDismissedScore] = useState('')
  const [verifiedAttempt, setVerifiedAttempt] = useState('')
  const [promotion, setPromotion] = useState('')
  const [promoting, setPromoting] = useState(false)
  const [queueCaughtUp, setQueueCaughtUp] = useState(false)
  const [scoreNotice, setScoreNotice] = useState('')
  const currentGame = useRef(game)
  currentGame.current = game
  const canPostOpening = eligibleOpening(game)
  const canPromoteWin = game.finished && !isReplay && !game.ranked && (!game.promoted || canPostOpening)
  const board = useRef<HTMLDivElement>(null)
  const { display, currentTime } = useClock(game, Boolean(modal || sharedBoard) || chromeOpen || showScores || historyOpen)
  const boardNumber = String(game.ranked?.board ?? game.number).padStart(3, '0')
  const { ranked, seed, elapsedMs } = game
  const verifyScore = useCallback(async () => {
    const scores = await submit(ranked!, seed, puzzle.regions, position.queens, elapsedMs)
    setVerifiedAttempt(ranked!.id)
    return scores
  }, [ranked, seed, puzzle, position.queens, elapsedMs])
  const activeScores = showScores || Boolean(ranked && game.finished && dismissedScore !== ranked.id)
  const scoreBoard = sharedBoard ?? historyBoard?.board ?? (!historyOpen && activeScores ? ranked?.board ?? game.promoted : undefined)
  const isGameStandings = !sharedBoard && !historyOpen
  const standardScoreNotice = !ranked && game.finished && game.promoted && !game.openingHandled && !canPostOpening
    ? `This board is on the leaderboard. Your time wasn’t posted because ${openingSkipExplanation(game)}.`
    : ''
  const chooseMode = useCallback((start?: { seed: number; attempt: RankedAttempt } | null) => {
    setQueueCaughtUp(start === null)
    setGame(previous => {
      if (!previous.choosing) return previous
      const next = freshSession(start?.seed ?? previous.seed, previous.number)
      if (start) next.ranked = start.attempt
      else startStandard(next, previous.choosing)
      saveSession(next)
      return next
    })
  }, [])
  async function promoteBoard(session: GameSession, fromWin = false, name?: string) {
    if (isReplay || promoting) return
    setPromoting(true)
    setPromotion('')
    try {
      const opening = fromWin && eligibleOpening(session) ? {
        elapsedMs: Math.max(1, Math.round(session.elapsedMs)), regions: puzzle.regions,
        queens: inspect(puzzle, session.marks).queens, firstRun: true as const, hintsUsed: false as const,
      } : undefined
      const result = await promote(session.seed, opening, opening ? name : undefined)
      const current = currentGame.current
      if (current.seed !== session.seed || current.number !== session.number || current.ranked || current.choosing || savedElsewhere()) return
      setGame(previous => {
        if (previous.seed !== session.seed || previous.ranked || previous.choosing || previous.number !== session.number) return previous
        const next = { ...previous, promoted: result.id, elapsedMs: previous.finished ? previous.elapsedMs : currentTime.current() }
        if (fromWin) {
          next.dismissedPromotion = true
          next.openingHandled = Boolean(opening)
        }
        saveSession(next)
        return next
      })
      if (current.finished && (fromWin || !eligibleOpening(current))) {
        if (!opening) {
          setScoreNotice(`Board added to the leaderboard. Your time wasn’t posted because ${openingSkipExplanation(current)}.`)
        } else {
          setScoreNotice(result.openingPosted
            ? (session.promoted ? 'Opening time posted.' : 'Board added to the leaderboard.')
            : 'This board is already on the leaderboard. Your time wasn’t posted because another player promoted it first.')
        }
        setShowScores(true)
      }
    } catch (error) { setPromotion(messageFor(error)) }
    finally { setPromoting(false) }
  }
  function setPromotionDismissed(dismissed: boolean) {
    const next = { ...game, dismissedPromotion: dismissed }
    saveSession(next)
    setGame(next)
    setPromotion('')
  }
  function showHint() {
    const clue = hintFor(puzzle, game.marks)
    if (!clue) return
    const next = { ...game, elapsedMs: currentTime.current() }
    if (!isReplay) endOpeningEligibility(next, 'hint')
    saveSession(next)
    setGame(next)
    setHint(clue)
  }
  function changeBoardSide(side: BoardSide) {
    setBoardSide(side)
    saveBoardSide(side)
  }
  useEffect(() => {
    function resume() {
      if (document.hidden || !savedElsewhere()) return
      setHint(null)
      setShowScores(false)
      setPromotion('')
      setScoreNotice('')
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
  useEffect(() => {
    const sync = () => setSharedBoard(linkedLeaderboard())
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])

  function closeScores() {
    if (sharedBoard) {
      if (linkedLeaderboard() === sharedBoard) window.history.replaceState(window.history.state, '', location.pathname + location.search)
      setSharedBoard(null)
      return
    }
    if (historyBoard) {
      setHistoryBoard(null)
      return
    }
    setShowScores(false)
    setScoreNotice('')
    setDismissedScore(ranked?.id ?? '')
  }

  function showScoreHistory() {
    closeScores()
    setHistoryOpen(true)
  }

  function updateMarks(marks: Mark[], history: GameSession['history']) {
    setHint(null)
    const next = { ...game, marks, history, finished: inspect(puzzle, marks).won, elapsedMs: currentTime.current() }
    if (game.finished && !isReplay && !game.ranked && !next.finished) {
      endOpeningEligibility(next, 'replay')
      next.dismissedPromotion = false
    }
    saveSession(next)
    setGame(next)
    if (next.finished && !game.finished) {
      setPromotion('')
      if (next.promoted && !next.openingHandled && !eligibleOpening(next)) setShowScores(true)
    }
  }
  function cycle(cell: number) {
    if (game.finished || game.choosing) return
    const marks = [...game.marks]
    const previous = marks[cell]
    marks[cell] = nextMark[previous]
    updateMarks(marks, [...game.history, { cell, previous }])
  }
  const { preview, handlers } = useCrossOutDrag(board, game.marks, game.finished || Boolean(game.choosing) || Boolean(modal) || chromeOpen, cells => {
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
    setQueueCaughtUp(false)
    const next = freshSession(seed, game.number + (replace ? 1 : 0))
    if (replace && navigator.onLine) next.choosing = randomKey()
    if (replace && !next.choosing) startStandard(next, randomKey())
    if (!replace && !game.ranked && !isReplay) endOpeningEligibility(next, 'reset')
    if (!replace && game.ranked) next.ranked = game.ranked
    if (!replace && game.promoted) {
      next.promoted = game.promoted
      next.openingHandled = game.openingHandled
    }
    setShowScores(false)
    setPromotion('')
    setScoreNotice('')
    saveSession(next)
    setGame(next)
  }
  function open(action: Exclude<Modal, null>) {
    const scored = !game.ranked || verifiedAttempt === game.ranked.id
    if (action === 'new' && ((game.finished && scored) || (!game.ranked && game.marks.every(mark => mark === 'empty')))) {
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
        <button className="primary" aria-label={isReplay ? 'Restart replay' : 'New board'} onClick={() => open(isReplay ? 'reset' : 'new')}>
          <Icon name={isReplay ? 'reset' : 'plus'} /><span className="new-label">{isReplay ? 'Restart' : 'New board'}</span></button>
        <GameChrome boardSide={boardSide} onBoardSideChange={changeBoardSide}
          beforeUpdate={() => checkpointSession({ ...game, elapsedMs: currentTime.current() })} onDialogChange={setChromeOpen}
          onLeaderboardHistory={() => setHistoryOpen(true)}
          boardAction={!isReplay && !game.choosing && !game.ranked && !game.finished && (
            game.promoted ? <p role="status">Board added to the leaderboard.</p> : <>
              <button type="button" className="chrome-full" disabled={promoting} onClick={() => void promoteBoard(game)}>
                <Crown gold />{promoting ? 'Promoting…' : 'Promote board'}</button>
              {promotion && <p role="alert">{promotion}</p>}
            </>
          )} />
      </nav>
    </div></header>

    <main className="game-layout" aria-labelledby="board-title">
      <div className="play-area">
        <div className="board-heading">
          <div><div className="board-size"><Icon name="grid" />7 × 7 logic puzzle</div>
            <h2 id="board-title">{isReplay ? 'Practice replay' : <>Board <span>{boardNumber}</span></>}</h2></div>
          <div className="timer" role="timer" aria-label={game.ranked ? 'Leaderboard elapsed time' : 'Elapsed time'}>
            {game.ranked ? <Crown gold /> : <Icon name="time" />}{formatTime(display)}</div>
        </div>
        <div className={'board-frame' + (position.won ? ' complete' : '')}>
          <div className="board-grid" inert={Boolean(game.choosing)} ref={board} {...handlers} role="group" aria-label={(isReplay ? 'Practice replay' : 'Board ' + boardNumber) + ', 7 rows and 7 columns'}>{puzzle.regions.map((region, cell) => {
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
          {game.choosing && !sharedBoard && <ModePicker key={game.choosing} requestId={game.choosing} onChoose={chooseMode} />}
        </div>
        <div className={'board-note' + (hint ? ' hint-note' : position.reason ? ' conflict-note' : '')} role="status">
          {hint ? <><Icon name="hint" /><span>{hint.text}</span></> : position.reason ? <><Icon name="help" /><span>{position.reason}</span></> :
            position.won ? <><Icon name="check" /><span>All seven queens are in place.</span></> :
            queueCaughtUp && !game.history.length ? <span>Ranked queue caught up. Playing Standard.</span> :
            <><Icon name="tap" /><span>Tap or drag for <b>×</b>, tap twice for <span className="tap-crown"><Crown />.</span></span></>}
        </div>
        <div className="board-tools" role="group" aria-label="Board controls">
          <button disabled={!game.history.length || Boolean(game.ranked && game.finished)} onClick={undo}><Icon name="undo" />Undo</button>
          {game.finished && isReplay ? <button onClick={() => startBoard(false)}><Icon name="reset" />Replay</button> :
            game.finished ? <button aria-label={canPromoteWin ? undefined : 'View leaderboard scores'}
            onClick={() => canPromoteWin ? setPromotionDismissed(false) : setShowScores(true)}>
            <Crown gold />{canPromoteWin ? (canPostOpening ? 'Post time' : 'Promote') : 'Scores'}</button> :
            <button className="hint-button" disabled={game.finished || Boolean(game.ranked || game.choosing)} onClick={showHint}><Icon name="hint" />Hint</button>}
          <button disabled={Boolean(game.ranked && game.finished) || (!game.history.length && game.marks.every(mark => mark === 'empty'))} onClick={() => open('reset')}><Icon name="reset" />Reset</button>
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
            {position.won && !isReplay && <button className="primary play-again" onClick={() => open('new')}><Icon name="plus" />Play another board</button>}
          </div>
        </section>
        <section className="rules-card" aria-labelledby="quick-rules"><h2 id="quick-rules">Quick rules</h2><RuleList /></section>
      </aside>
    </main></div>
    <WinCelebration won={position.won} />
    {canPromoteWin && !game.dismissedPromotion && !modal && !chromeOpen && !scoreBoard && !historyOpen && (
      canPostOpening ? <OpeningScoreDialog key={game.standardRun} busy={promoting} error={promotion}
        post={name => void promoteBoard(game, true, name)} dismiss={() => setPromotionDismissed(true)} /> :
        <PromotionDialog game={game} busy={promoting} error={promotion}
          promote={() => void promoteBoard(game, true)} dismiss={() => setPromotionDismissed(true)} />)}
    {historyOpen && !chromeOpen && !modal && <HistoryDialog regionColors={regionColors}
      selectBoard={setHistoryBoard} close={() => { setHistoryBoard(null); setHistoryOpen(false) }} />}
    {scoreBoard && !chromeOpen && !modal &&
      <ScoreDialog key={(sharedBoard ? 'shared-' : historyBoard ? 'history-' : 'game-') + scoreBoard} board={scoreBoard}
        personal={!sharedBoard && Boolean(historyBoard || ranked || game.openingHandled)}
        verify={isGameStandings && ranked ? verifyScore : undefined}
        notice={isGameStandings ? scoreNotice || standardScoreNotice : undefined}
        replaySeed={sharedBoard ? undefined : historyBoard?.seed}
        fromHistory={!sharedBoard && historyBoard !== null} close={closeScores} showHistory={showScoreHistory} />}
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
        <p>{modal === 'reset' ? (game.ranked ? 'Clear your marks. The ranked clock keeps running.' : 'Clear your marks and restart the timer on this puzzle.') :
          (game.ranked ? (game.finished ? 'Your score is awaiting verification. Starting a new board discards this pending result.' :
            'Leave this attempt and move on to a new board.') : 'Your current board and its marks will be replaced by a fresh puzzle.')}</p>
        <form method="dialog"><button value="cancel" autoFocus>Cancel</button>
          <button className="primary" value="confirm">{modal === 'reset' ? 'Reset' : 'New board'}</button></form>
      </>}
    </dialog>
  </div>
}
