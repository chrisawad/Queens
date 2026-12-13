import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, RefObject } from 'react'
import { Crown, Icon } from './Icons'
import { useCrossOutDrag } from './useCrossOutDrag'
import { GameChrome, WinCelebration, readBoardSide, saveBoardSide } from './GameChrome'
import type { BoardSide } from './GameChrome'
import { generatePuzzle } from './puzzle'
import { checkpointSession, eligibleOpening, endOpeningEligibility, freshSession, hintFor, initSession, inspect, nextSeed, randomKey, replaySeed, savedElsewhere, saveSession, startStandard } from './session'
import type { GameSession, Mark } from './session'
import { linkedLeaderboard, promote, savedName, submit } from './leaderboard'
import type { RankedAttempt } from './leaderboard'
import { formatTime, HistoryDialog, messageFor, ModePicker, OpeningScoreDialog, openingSkipExplanation, ScoreDialog } from './RankedPlay'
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
const leaderboardFirstKey = 'queens.leaderboardFirst'
const nextMark: Record<Mark, Mark> = { empty: 'x', x: 'queen', queen: 'empty' }
const rules = [
  { icon: 'lines', title: 'Rows & columns', detail: 'Place one queen in each row and column.' },
  { icon: 'regions', title: 'Color regions', detail: 'Each colored region needs exactly one queen.' },
  { icon: 'space', title: 'Give queens space', detail: 'Queens cannot touch, even at the corners.' },
] as const
type Modal = 'help' | 'hint' | 'reset' | 'new' | null

function readLeaderboardFirst() {
  try { return localStorage.getItem(leaderboardFirstKey) === 'true' } catch { return false }
}

// Keep ticks local to the timer. Moves and saves read the precise time between ticks.
function GameClock({ game, paused, currentTime }: {
  game: GameSession; paused: boolean; currentTime: RefObject<() => number>
}) {
  const [display, setDisplay] = useState(game.elapsedMs)
  const lastPosition = useRef({ game, elapsedMs: game.elapsedMs })
  const ranked = game.rankedForfeit ? undefined : game.ranked
  useEffect(() => {
    let bank = lastPosition.current.game === game ? lastPosition.current.elapsedMs : game.elapsedMs
    let started: number | null = null
    let timer: number | undefined
    // Ranked time keeps advancing even when the display is paused or hidden.
    const read = () => ranked
      ? (game.finished ? game.elapsedMs : Math.max(0, Date.now() - ranked.localStart))
      : bank + (started === null ? 0 : performance.now() - started)
    currentTime.current = read
    const checkpoint = () => checkpointSession({ ...game, elapsedMs: read() })
    const tick = () => {
      const elapsedMs = read()
      setDisplay(elapsedMs)
      checkpointSession({ ...game, elapsedMs })
      if (started !== null) timer = window.setTimeout(tick, Math.ceil(1000 - elapsedMs % 1000))
    }
    const visibility = () => {
      window.clearTimeout(timer)
      bank = read()
      started = document.hidden || game.finished || game.choosing || (paused && !ranked) ? null : performance.now()
      tick()
    }
    visibility()
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', checkpoint)
    return () => {
      lastPosition.current = { game, elapsedMs: read() }
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', checkpoint)
    }
  }, [currentTime, game, paused, ranked])
  return <div className="timer" role="timer" aria-label={ranked ? 'Leaderboard elapsed time' : 'Elapsed time'}>
    {ranked ? <Crown gold /> : <Icon name="time" />}{formatTime(display)}</div>
}

function RuleList() {
  return <ul className="rule-list">{rules.map(({ icon, title, detail }) =>
    <li key={icon}><span className={'rule-icon ' + icon}><Icon name={icon} /></span>
      <div><strong>{title}</strong><p>{detail}</p></div></li>)}</ul>
}

export default function App() {
  const [game, setGame] = useState(initSession)
  const [boardSide, setBoardSide] = useState(readBoardSide)
  const [leaderboardFirst, setLeaderboardFirst] = useState(readLeaderboardFirst)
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
  const promotionPending = useRef(false)
  const [queueCaughtUp, setQueueCaughtUp] = useState(false)
  const [scoreNotice, setScoreNotice] = useState('')
  const currentGame = useRef(game)
  const currentTime = useRef(() => game.elapsedMs)
  // Keep asynchronous responses in sync without writing storage in a React updater.
  const commitGame = useCallback((next: GameSession) => {
    currentGame.current = next
    saveSession(next)
    setGame(next)
  }, [])
  const { choosing, ranked, rankedForfeit, seed, elapsedMs } = game
  const timedAttempt = rankedForfeit ? undefined : ranked
  const canPostOpening = eligibleOpening(game)
  const openingName = canPostOpening && !game.dismissedPromotion ? savedName() : ''
  const canShowOpening = canPostOpening && Boolean(game.promoted || openingName)
  const autoPromote = game.finished && !isReplay && !ranked && !game.promoted
  const promotionFailed = autoPromote && Boolean(promotion) && !canShowOpening
  const board = useRef<HTMLDivElement>(null)
  const paused = Boolean(modal || sharedBoard) || chromeOpen || showScores || historyOpen
  const boardNumber = String(game.ranked?.board ?? game.number).padStart(3, '0')
  const verifyScore = useCallback(async () => {
    const scores = await submit(timedAttempt!, seed, puzzle.regions, position.queens, elapsedMs)
    setVerifiedAttempt(timedAttempt!.id)
    return scores
  }, [timedAttempt, seed, puzzle, position.queens, elapsedMs])
  const activeScores = showScores || Boolean(ranked && game.finished && dismissedScore !== ranked.id)
  const scoreBoard = sharedBoard ?? historyBoard?.board ?? (!historyOpen && activeScores ? ranked?.board ?? game.promoted : undefined)
  const isGameStandings = !sharedBoard && !historyOpen
  const standardScoreNotice = !ranked && game.finished && game.promoted && !game.openingHandled && !canPostOpening
    ? `This board is on the leaderboard. Your time wasn’t posted because ${openingSkipExplanation(game)}.`
    : ''
  const rankedScoreNotice = rankedForfeit
    ? `Your time wasn’t posted because you ${rankedForfeit === 'hint' ? 'used a hint' : 'reset the board'}.`
    : ''
  const chooseMode = useCallback((start?: { seed: number; attempt: RankedAttempt } | null) => {
    const current = currentGame.current
    if (!choosing || current.choosing !== choosing) return
    setQueueCaughtUp(start === null)
    const next = freshSession(start?.seed ?? current.seed, current.number)
    if (start) next.ranked = start.attempt
    else startStandard(next, choosing)
    commitGame(next)
  }, [choosing, commitGame])
  const promoteBoard = useCallback(async (session: GameSession, name?: string) => {
    if (isReplay || promotionPending.current || savedElsewhere()) return
    const sameBoard = (current: GameSession) =>
      current.seed === session.seed && current.number === session.number && !current.ranked && !current.choosing
    promotionPending.current = true
    setPromoting(true)
    setPromotion('')
    try {
      const opening = name && eligibleOpening(session) ? {
        elapsedMs: Math.max(1, Math.round(session.elapsedMs)), regions: puzzle.regions,
        queens: inspect(puzzle, session.marks).queens, firstRun: true as const, hintsUsed: false as const,
      } : undefined
      const result = await promote(session.seed, opening, opening ? name : undefined)
      const current = currentGame.current
      if (!sameBoard(current) || savedElsewhere()) return
      const next = { ...current, promoted: result.id, elapsedMs: current.finished ? current.elapsedMs : currentTime.current() }
      if (opening) {
        next.dismissedPromotion = true
        next.openingHandled = true
      }
      commitGame(next)
      if (current.finished && (opening || !eligibleOpening(current))) {
        if (!opening) {
          setScoreNotice(`Board added to the leaderboard. Your time wasn’t posted because ${openingSkipExplanation(current)}.`)
        } else {
          setScoreNotice(result.openingPosted
            ? (session.promoted ? 'Opening time posted.' : 'Board added to the leaderboard.')
            : 'This board is already on the leaderboard. Your time wasn’t posted because another player promoted it first.')
        }
        setShowScores(true)
      }
    } catch (error) {
      if (sameBoard(currentGame.current) && !savedElsewhere()) setPromotion(messageFor(error))
    } finally {
      promotionPending.current = false
      setPromoting(false)
    }
  }, [commitGame, puzzle])
  useEffect(() => {
    if (!promoting && !promotion && (autoPromote || openingName)) void promoteBoard(game, openingName || undefined)
  }, [autoPromote, game, openingName, promoteBoard, promoting, promotion])

  function setOpeningDismissed(dismissed: boolean) {
    commitGame({ ...game, dismissedPromotion: dismissed })
    setPromotion('')
  }
  function showHint() {
    const clue = hintFor(puzzle, game.marks)
    if (!clue) return
    const next = { ...game, elapsedMs: currentTime.current() }
    if (ranked) next.rankedForfeit ??= 'hint'
    else if (!isReplay) endOpeningEligibility(next, 'hint')
    commitGame(next)
    setHint(clue)
  }
  function changeBoardSide(side: BoardSide) {
    setBoardSide(side)
    saveBoardSide(side)
  }
  function changeLeaderboardFirst(enabled: boolean) {
    setLeaderboardFirst(enabled)
    try { localStorage.setItem(leaderboardFirstKey, String(enabled)) } catch { /* Keep the preference for this visit. */ }
  }
  useEffect(() => {
    function syncPreference({ key }: StorageEvent) {
      if (key === leaderboardFirstKey || key === null) setLeaderboardFirst(readLeaderboardFirst())
    }
    window.addEventListener('storage', syncPreference)
    return () => window.removeEventListener('storage', syncPreference)
  }, [])
  useEffect(() => {
    function resume() {
      if (document.hidden || !savedElsewhere()) return
      if (dialog.current?.open) {
        dialog.current.close('cancel')
        setModal(null)
      }
      setHint(null)
      setShowScores(false)
      setPromotion('')
      setScoreNotice('')
      currentGame.current = initSession()
      setGame(currentGame.current)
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
    commitGame(next)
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
    if (!replace && ranked) {
      next.ranked = ranked
      next.rankedForfeit = rankedForfeit ?? 'reset'
    } else if (!replace && !isReplay) endOpeningEligibility(next, 'reset')
    if (!replace && game.promoted) {
      next.promoted = game.promoted
      next.openingHandled = game.openingHandled
    }
    setShowScores(false)
    setPromotion('')
    setScoreNotice('')
    commitGame(next)
  }
  function open(action: Exclude<Modal, null>) {
    const scored = !timedAttempt || verifiedAttempt === timedAttempt.id
    if (action === 'new' && ((game.finished && scored) || (!game.ranked && game.marks.every(mark => mark === 'empty')))) {
      startBoard(true)
      return
    }
    setModal(action)
  }
  function close() {
    const confirmed = dialog.current?.returnValue === 'confirm'
    if (dialog.current) dialog.current.returnValue = ''
    if (confirmed && !savedElsewhere()) {
      if (modal === 'new' || modal === 'reset') startBoard(modal === 'new')
      if (modal === 'hint') showHint()
    }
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
          leaderboardFirst={leaderboardFirst} onLeaderboardFirstChange={changeLeaderboardFirst}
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
          <GameClock game={game} paused={paused} currentTime={currentTime} />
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
          {choosing && !sharedBoard && <ModePicker key={choosing} requestId={choosing} onChoose={chooseMode}
            leaderboardFirst={leaderboardFirst} onLeaderboardFirstChange={changeLeaderboardFirst} />}
        </div>
        <div className={'board-note' + (hint ? ' hint-note' : position.reason ? ' conflict-note' : '')} role={promotionFailed ? 'alert' : 'status'}>
          {hint ? <><Icon name="hint" /><span>{hint.text}</span></> : position.reason ? <><Icon name="help" /><span>{position.reason}</span></> :
            promotionFailed ? <span>{promotion}</span> :
            position.won ? <><Icon name="check" /><span>All seven queens are in place.</span></> :
            queueCaughtUp && !game.history.length ? <span>Ranked queue caught up. Playing Standard.</span> :
            <><Icon name="tap" /><span>Tap or drag for <b>×</b>, tap twice for <span className="tap-crown"><Crown />.</span></span></>}
        </div>
        <div className="board-tools" role="group" aria-label="Board controls">
          <button disabled={!game.history.length || Boolean(game.ranked && game.finished)} onClick={undo}><Icon name="undo" />Undo</button>
          {game.finished && isReplay ? <button onClick={() => startBoard(false)}><Icon name="reset" />Replay</button> :
            game.finished ? <button disabled={autoPromote && !promotionFailed && !canShowOpening}
              aria-label={promotionFailed ? 'Retry leaderboard promotion' : canShowOpening ? undefined : 'View leaderboard scores'}
              onClick={() => promotionFailed ? void promoteBoard(game) : canShowOpening ? setOpeningDismissed(false) : setShowScores(true)}>
              <Crown gold />{promotionFailed ? 'Retry' : canShowOpening ? 'Post time' : 'Scores'}</button> :
            <button className="hint-button" disabled={Boolean(game.choosing)} aria-haspopup={timedAttempt ? 'dialog' : undefined}
              onClick={() => timedAttempt ? open('hint') : showHint()}><Icon name="hint" />Hint</button>}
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
            <div className="crown-track" role="group" aria-label="Region progress">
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
    {canShowOpening && !game.dismissedPromotion && !modal && !chromeOpen && !scoreBoard && !historyOpen && (
      <OpeningScoreDialog key={game.standardRun} busy={promoting} error={promotion}
        post={name => void promoteBoard(game, name)} dismiss={() => setOpeningDismissed(true)} onNextBoard={() => open('new')} />)}
    {historyOpen && !chromeOpen && !modal && <HistoryDialog regionColors={regionColors}
      selectBoard={setHistoryBoard} close={() => { setHistoryBoard(null); setHistoryOpen(false) }} />}
    {scoreBoard && !chromeOpen && !modal &&
      <ScoreDialog key={(sharedBoard ? 'shared-' : historyBoard ? 'history-' : 'game-') + scoreBoard} board={scoreBoard}
        personal={!sharedBoard && Boolean(historyBoard || ranked || game.openingHandled)}
        verify={isGameStandings && timedAttempt ? verifyScore : undefined}
        notice={isGameStandings ? scoreNotice || rankedScoreNotice || standardScoreNotice : undefined}
        replaySeed={sharedBoard ? undefined : historyBoard?.seed}
        onNextBoard={isGameStandings && game.finished ? () => open('new') : undefined}
        fromHistory={!sharedBoard && historyBoard !== null} close={closeScores} showHistory={showScoreHistory} />}
    <dialog ref={dialog} aria-labelledby="dialog-title" aria-describedby={modal === 'help' ? undefined : 'dialog-description'} onClose={close}>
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
        <span className="dialog-seal"><Icon name={modal === 'hint' ? 'hint' : modal === 'reset' ? 'reset' : 'grid'} /></span>
        <h1 id="dialog-title">{modal === 'hint' ? 'Use a hint?' : modal === 'reset' ? 'Reset this board?' : 'Start a new board?'}</h1>
        <p id="dialog-description">{modal === 'hint' ? 'If you use a hint, your time won’t be recorded on the leaderboard for this game.' :
          modal === 'reset' ? (timedAttempt ? 'Resetting clears your marks. Your time won’t be recorded on the leaderboard for this game.' : 'Clear your marks and restart the timer on this puzzle.') :
          (timedAttempt ? (game.finished ? 'Your score is awaiting verification. Starting a new board discards this pending result.' :
            'Leave this attempt and move on to a new board.') : 'Your current board and its marks will be replaced by a fresh puzzle.')}</p>
        <form method="dialog"><button value="cancel" autoFocus>Cancel</button>
          <button className="primary" value="confirm">{modal === 'hint' ? 'Use hint' : modal === 'reset' ? 'Reset' : 'New board'}</button></form>
      </>}
    </dialog>
  </div>
}
