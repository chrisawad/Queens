import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Crown, Icon } from './Icons'
import { leaderboard } from './queensLeaderboard'
import type { HistoryCursor, HistoryPage, HistoryQuery } from '@chrisawad/leaderboard'
import { messageFor, scoreTime, type HistoryBoard } from './RankedPlay'
import { generatePuzzle } from './puzzle'

const defaultHistoryQuery: HistoryQuery = { filter: 'all', sort: 'newest' }
const historyDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

// Loading another history page shouldn't regenerate the puzzles already on screen.
const BoardPreview = memo(function BoardPreview({ seed, colors }: { seed: number; colors: readonly string[] }) {
  return <span className="history-board" aria-hidden="true">{generatePuzzle(seed).regions.map((region, cell) =>
    <span key={cell} style={{ background: colors[region] }} />)}</span>
})

export default function HistoryDialog({ regionColors, selectBoard, close }: {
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
      const page = await leaderboard.leaderboardHistory(options, signal, cursor)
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
