import { memo, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import qrcode from 'qrcode-generator'
import { Crown, Icon } from './Icons'
import { available, boardStandings, LeaderboardError, leaderboardHistory, leaderboardLink, savedName, startRanked } from './leaderboard'
import type { HistoryCursor, HistoryPage, HistoryQuery, Standings } from './leaderboard'
import { LinkCopy, shareLink, ToolbarIcon } from './GameChrome'
import { openingSkipReason, randomKey } from './session'
import type { GameSession } from './session'
import { generatePuzzle } from './puzzle'

export function formatTime(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}
export const messageFor = (error: unknown) => error instanceof Error ? error.message : 'Please try again.'

type RankedStart = Awaited<ReturnType<typeof startRanked>>
export function ModePicker({ requestId, onChoose, leaderboardFirst, onLeaderboardFirstChange }: {
  requestId: string; onChoose: (start?: RankedStart) => void
  leaderboardFirst: boolean; onLeaderboardFirstChange: (enabled: boolean) => void
}) {
  // Each board takes the preference in effect when its chooser opens.
  const [autoStart] = useState(leaderboardFirst)
  const [name, setName] = useState(savedName)
  const [editing, setEditing] = useState(false)
  const [checking, setChecking] = useState(() => autoStart || Boolean(savedName()) || !navigator.onLine)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const live = useRef(false)
  useEffect(() => {
    live.current = true
    let current = true
    async function check() {
      if (!navigator.onLine) { onChoose(); return }
      const rememberedName = savedName()
      if (!autoStart && !rememberedName) return
      try {
        if (autoStart && rememberedName) {
          const start = await startRanked(requestId, rememberedName)
          if (current) onChoose(start)
          return
        }
        const hasBoard = await available(requestId)
        if (!current) return
        if (!hasBoard) { onChoose(null); return }
        if (autoStart) setEditing(true)
      } catch (cause) { if (current) setError(messageFor(cause)) }
      if (current) setChecking(false)
    }
    void check()
    return () => { live.current = false; current = false }
  }, [autoStart, onChoose, requestId])
  async function begin() {
    if (busy) return
    if (!name.trim()) { setEditing(true); return }
    setBusy(true)
    setError('')
    try {
      const start = await startRanked(requestId, name.trim())
      if (live.current) onChoose(start)
    } catch (cause) { if (live.current) { setError(messageFor(cause)); setBusy(false) } }
  }
  const startingAutomatically = autoStart && checking
  return <section className="mode-picker" aria-labelledby="mode-heading">
    <div className="mode-content"><span className="mode-seal"><Crown gold /></span>
      <h2 id="mode-heading">{startingAutomatically ? 'Leaderboard' : editing ? 'Your leaderboard name' : 'Choose your game'}</h2>
      {startingAutomatically ? <p role="status">Looking for your next leaderboard board…</p> :
        editing ? <form onSubmit={event => { event.preventDefault(); void begin() }}>
        <label htmlFor="player-name">Public name</label>
        <input id="player-name" autoComplete="nickname" autoFocus required maxLength={24} value={name}
          onChange={event => setName(event.target.value)} aria-describedby="name-help" />
        <p id="name-help">Shown beside your time and remembered in this browser.</p>
        <button className="mode-option ranked" disabled={busy || !name.trim()}>{busy ? 'Starting…' : 'Start leaderboard game'}</button>
        <button type="button" className="mode-back" disabled={busy} onClick={() => setEditing(false)}>Back</button>
      </form> : <>
        <button type="button" className="mode-option" disabled={busy} onClick={() => onChoose()}><Icon name="grid" />
          <span><b>Standard</b><small>Play at your pace, with hints.</small></span></button>
        {!checking && <button type="button" className="mode-option ranked" disabled={busy} onClick={begin}><Crown gold />
          <span><b>Leaderboard</b><small>{busy ? 'Starting…' : 'Race the clock on the next board.'}</small></span></button>}
        {checking && <p role="status">Checking for a ranked board…</p>}
        <label className="mode-preference"><input type="checkbox" checked={leaderboardFirst}
          onChange={event => onLeaderboardFirstChange(event.target.checked)} />Always play leaderboard games first</label>
      </>}
      {error && <p role="alert">{error}</p>}
    </div>
  </section>
}

function scoreTime(ms: number) {
  return formatTime(ms) + '.' + String(ms % 1000).padStart(3, '0')
}

export type HistoryBoard = Pick<HistoryPage['boards'][number], 'board' | 'seed'>
const defaultHistoryQuery: HistoryQuery = { filter: 'all', sort: 'newest' }
const historyDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

// Loading another history page shouldn't regenerate the puzzles already on screen.
const BoardPreview = memo(function BoardPreview({ seed, colors }: { seed: number; colors: readonly string[] }) {
  return <span className="history-board" aria-hidden="true">{generatePuzzle(seed).regions.map((region, cell) =>
    <span key={cell} style={{ background: colors[region] }} />)}</span>
})

export function HistoryDialog({ regionColors, selectBoard, close }: {
  regionColors: readonly string[]; selectBoard: (board: HistoryBoard) => void; close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [boards, setBoards] = useState<HistoryPage['boards']>([])
  const [query, setQuery] = useState(defaultHistoryQuery)
  const [next, setNext] = useState<HistoryCursor | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const pending = useRef<AbortController | null>(null)
  const load = useCallback(async (options: HistoryQuery, cursor?: HistoryCursor) => {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    const { signal } = controller
    setLoading(true)
    setError('')
    try {
      const page = await leaderboardHistory(options, signal, cursor)
      if (signal.aborted) return
      setBoards(previous => cursor ? [...previous, ...page.boards] : page.boards)
      setNext(page.next)
    } catch (cause) {
      if (!signal.aborted) setError(messageFor(cause))
    } finally {
      if (!signal.aborted) setLoading(false)
    }
  }, [])
  useEffect(() => {
    dialog.current?.showModal()
    void load(defaultHistoryQuery)
    return () => pending.current?.abort()
  }, [load])
  function changeQuery(options: HistoryQuery) {
    setQuery(options)
    setBoards([])
    setNext(null)
    void load(options)
  }
  return <dialog className="history-dialog" ref={dialog} aria-labelledby="history-title" onClose={close}>
    <header className="dialog-close-heading">
      <h1 className="leaderboard-title" id="history-title"><Crown gold />Leaderboard history</h1>
      <form method="dialog">
        <button className="dialog-icon-button" aria-label="Close history" autoFocus><Icon name="cross" /></button>
      </form>
    </header>
    <search className="history-filters" aria-label="Filter leaderboard history">
      <div><label htmlFor="history-filter">Show</label>
        <select id="history-filter" value={query.filter} onChange={event => changeQuery({ ...query, filter: event.target.value as HistoryQuery['filter'] })}>
          <option value="all">All boards</option><option value="promoted">My promotions</option>
          <option value="ranked">Ranked games</option><option value="unscored">Without my time</option>
        </select></div>
      <div><label htmlFor="history-sort">Sort by</label>
        <select id="history-sort" value={query.sort} onChange={event => changeQuery({ ...query, sort: event.target.value as HistoryQuery['sort'] })}>
          <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
          <option value="shortest">Shortest time</option><option value="longest">Longest time</option>
        </select></div>
    </search>
    {boards.length > 0 && <ul className="history-list" role="list">
      {boards.map(entry => <li key={entry.board}><button type="button" aria-haspopup="dialog" onClick={() => selectBoard(entry)}>
        <BoardPreview seed={entry.seed} colors={regionColors} />
        <span className="history-details">
          <strong>{entry.elapsedMs === null ? 'No personal time' : <>
            <span><span className="rank">#{entry.rank}</span> of {entry.total}</span>
            <span className="personal-time">{scoreTime(entry.elapsedMs)}</span>
          </>}</strong>
          <small>{entry.promoted ? 'Promoted by you' : entry.publisherName ? <>Promoted by <bdi>{entry.publisherName}</bdi></> :
            entry.hasPublisher ? 'Promoted by an unnamed player' : 'Ranked'}
            {entry.elapsedMs === null && ` · ${entry.total} ${entry.total === 1 ? 'time' : 'times'} posted`}</small>
          {entry.activity > 0 && <time dateTime={new Date(entry.activity).toISOString()}>{historyDate.format(entry.activity)}</time>}
        </span>
        <span className="history-arrow" aria-hidden="true">›</span>
      </button></li>)}
    </ul>}
    {loading && <p role="status">Loading history…</p>}
    {error ? <><p role="alert">{error}</p><button type="button" onClick={() => void load(query, next ?? undefined)}>Try again</button></> :
      !loading && !boards.length && <p>{query.filter === 'all' ? 'Play a leaderboard game or promote a board to see it here.' : 'No boards match this filter.'}</p>}
    {next && !error && <button type="button" disabled={loading} onClick={() => void load(query, next)}>Load more boards</button>}
  </dialog>
}

export function openingSkipExplanation(game: GameSession) {
  switch (openingSkipReason(game)) {
    case 'hint': return 'you used a hint'
    case 'reset': return 'you reset the board'
    case 'replay': return 'this was a replay'
    case 'untracked': return 'this save has no record of a first run without hints'
  }
}

export function OpeningScoreDialog({ busy, error, post, dismiss, onNextBoard }: {
  busy: boolean; error: string; post: (name: string) => void; dismiss: () => void; onNextBoard: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [existingName] = useState(savedName)
  const [name, setName] = useState(existingName)
  const posting = busy || (Boolean(existingName) && !error)
  useEffect(() => { dialog.current?.showModal() }, [])

  return <dialog className="opening-score-dialog" ref={dialog} aria-labelledby="opening-score-title" onClose={event => {
    const nextBoard = event.currentTarget.returnValue === 'next-board'
    event.currentTarget.returnValue = ''
    if (nextBoard) onNextBoard()
    else dismiss()
  }}
    onCancel={event => { if (posting) event.preventDefault() }}>
    <header className="dialog-close-heading">
      <h1 className="leaderboard-title" id="opening-score-title"><Crown gold />Leaderboard</h1>
      <form method="dialog">
        <button className="dialog-icon-button" aria-label="Close leaderboard" disabled={posting}><Icon name="cross" /></button>
      </form>
    </header>
    {posting ? <p role="status">Posting your time…</p> : <form onSubmit={event => { event.preventDefault(); post(name.trim()) }}>
      {!existingName && <label>Public name<input autoComplete="nickname" required autoFocus maxLength={24}
        value={name} onChange={event => setName(event.target.value)} /></label>}
      {error && <p role="alert">{error}</p>}
      <div className="opening-score-actions">
        <button type="button" aria-label="Next board" onClick={() => dialog.current?.close('next-board')}>Next</button>
        <button className="primary" autoFocus={Boolean(existingName)} disabled={!name.trim()}>
          {error ? 'Try again' : 'Post time'}
        </button>
      </div>
    </form>}
  </dialog>
}

function ChallengeDialog({ url, close }: { url: string; close: () => void }) {
  const title = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [shareStatus, setShareStatus] = useState('')
  const [qrImage] = useState(() => {
    const code = qrcode(0, 'M')
    code.addData(url)
    code.make()
    return code.createDataURL(5)
  })
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    // Restore focus before React removes the dialog on browser Back.
    return () => element.close()
  }, [])

  async function share() {
    const shared = await shareLink({ title: 'Queens challenge', url })
    setShareStatus(shared ? '' : 'Use Copy link to send this challenge.')
  }

  return <dialog className="challenge-dialog" ref={dialog} aria-labelledby={title}
    onClose={event => { if (!event.currentTarget.open) close() }}>
    <header className="dialog-close-heading">
      <h1 id={title}>Challenge a friend</h1>
      <form method="dialog"><button className="dialog-icon-button" aria-label="Close challenge"><Icon name="cross" /></button></form>
    </header>
    <img className="challenge-qr" src={qrImage} alt="QR code for this board’s leaderboard" />
    <div className="challenge-actions">
      <button type="button" className="primary" autoFocus onClick={() => void share()}><ToolbarIcon name="share" />Share</button>
      <LinkCopy url={url} label="Board leaderboard link" hideUrl />
    </div>
    <div className="challenge-status" role="status">{shareStatus}</div>
  </dialog>
}

export function ScoreDialog({ board, personal, verify, close, showHistory, notice, replaySeed, onNextBoard, fromHistory = false }: {
  board: number; personal: boolean; verify?: () => Promise<Standings>; close: () => void; showHistory: () => void
  notice?: string; replaySeed?: number; onNextBoard?: () => void; fromHistory?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [scores, setScores] = useState<Standings | null>(null)
  const [error, setError] = useState<{ message: string; missing: boolean } | null>(null)
  const [retry, setRetry] = useState(0)
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(true)
  const [challengeOpen, setChallengeOpen] = useState(false)
  const [challengeEntry] = useState(randomKey)
  const verified = useRef(false)
  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    function syncChallenge({ state }: PopStateEvent) {
      // Update both directions here. A queued native close event can arrive after Forward.
      setChallengeOpen(state?.queensChallenge === challengeEntry)
    }
    window.addEventListener('popstate', syncChallenge)
    return () => window.removeEventListener('popstate', syncChallenge)
  }, [challengeEntry])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setError(null)
    setLoading(true)
    // Leaving the dialog cancels reads, never a player's pending score submission.
    const request = verify && !verified.current ? verify() : boardStandings(board, offset, personal, signal)
    request.then(data => {
      if (signal.aborted) return
      if (verify) verified.current = true
      setScores(data)
    }).catch(cause => {
      if (!signal.aborted) setError({ message: messageFor(cause), missing: cause instanceof LeaderboardError && cause.code === 'board_missing' })
    })
      .finally(() => { if (!signal.aborted) setLoading(false) })
    const reconnect = () => setRetry(n => n + 1)
    window.addEventListener('online', reconnect, { signal })
    return () => controller.abort()
  }, [board, personal, verify, retry, offset])
  function openChallenge() {
    if (window.history.state?.queensChallenge === challengeEntry) return
    // Keep the board URL intact and give browser-level Back its own step.
    window.history.pushState({ ...window.history.state, queensChallenge: challengeEntry }, '')
    setChallengeOpen(true)
  }
  function closeChallenge() {
    setChallengeOpen(false)
    // A native close request or the arrow still needs to leave the Challenge entry.
    if (window.history.state?.queensChallenge === challengeEntry) window.history.back()
  }
  const mine = scores?.entries.find(row => row.mine)
  return <><dialog className="scores-dialog" ref={dialog} aria-labelledby="scores-title" onClose={event => {
    const nextBoard = event.currentTarget.returnValue === 'next-board'
    event.currentTarget.returnValue = ''
    close()
    if (nextBoard) onNextBoard?.()
  }}>
    <header className="dialog-close-heading">
      <h1 className="leaderboard-title" id="scores-title"><Crown gold />Leaderboard</h1>
      <form method="dialog">
        <button className="dialog-icon-button" aria-label="Close leaderboard"><Icon name="cross" /></button>
      </form>
    </header>
    {notice && <p className="score-notice">{notice}</p>}
    {error ? <><p role="alert">{error.message}</p>{!error.missing && <button onClick={() => setRetry(n => n + 1)}>Try again</button>}</> :
      !scores ? <p role="status">{verify ? 'Verifying your solve…' : 'Loading standings…'}</p> : <>
        {mine && <p className="your-rank">You placed <strong className="rank">#{mine.rank}</strong> of {scores.total} in <strong className="personal-time">{scoreTime(mine.elapsedMs)}</strong>.</p>}
        {scores.entries.length ? <table>
          <caption>Standings for board {board}</caption>
          <thead><tr><th scope="col">Rank</th><th scope="col">Player</th><th scope="col">Time</th></tr></thead>
          <tbody>{scores.entries.map((entry, index) => <tr key={index} className={entry.mine ? 'your-entry' : ''}>
            <td className="rank" data-rank={entry.rank}>#{entry.rank}</td>
            <th scope="row"><bdi>{entry.name}</bdi>{entry.mine ? ' (you)' : ''}{Boolean(entry.opening) && <small>Opening time</small>}</th>
            <td className={entry.mine ? 'personal-time' : undefined}>{scoreTime(entry.elapsedMs)}</td>
          </tr>)}</tbody></table> : !notice && <p>No times posted yet.</p>}
        {scores.total > 25 && <nav className="score-pages" aria-label="Standings pages" aria-busy={loading}>
          <button disabled={loading || offset === 0} onClick={() => setOffset(n => n - 25)}>Previous page</button>
          <span>{Math.floor(offset / 25) + 1} / {Math.ceil(scores.total / 25)}</span>
          <button disabled={loading || offset + 25 >= scores.total} onClick={() => setOffset(n => n + 25)}>Next page</button>
        </nav>}
      </>}
    <form className="score-actions" method="dialog">
      {scores && <button type="button" className="score-action" aria-haspopup="dialog" onClick={openChallenge}>
        <ToolbarIcon name="share" />Challenge</button>}
      {!fromHistory && <button type="button" className="score-action" aria-haspopup="dialog" onClick={showHistory}>
        <Icon name="time" />History</button>}
      {replaySeed !== undefined && <a className="replay-link" href={location.pathname + '?replay=' + replaySeed}
        target="_blank" rel="noopener" aria-label="Replay board (opens in a new tab)"><Icon name="reset" />Replay board</a>}
      <button className="primary" autoFocus value={onNextBoard ? 'next-board' : 'back'} aria-label={onNextBoard ? 'Next board' : undefined}>
        {onNextBoard ? 'Next' : 'Back'}</button>
    </form>
  </dialog>
  {challengeOpen && <ChallengeDialog url={leaderboardLink(board)} close={closeChallenge} />}</>
}
