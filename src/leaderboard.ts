import { randomKey } from './session'

const base = (import.meta.env.VITE_LEADERBOARD_API || import.meta.env.BASE_URL + 'api/leaderboard').replace(/\/$/, '')
const version = 1
export type RankedAttempt = { id: string; board: number; version: number; localStart: number }
export type Standings = { board: number; total: number; entries: { rank: number; name: string; elapsedMs: number; mine: number; opening: number }[] }
export type HistoryQuery = { filter: 'all' | 'promoted' | 'ranked' | 'unscored'; sort: 'newest' | 'oldest' | 'shortest' | 'longest' }
export type HistoryCursor = { activity: number; board: number; elapsedMs: number | null }
export type HistoryPage = {
  boards: (HistoryCursor & {
    seed: number; promoted: number; publisherName: string | null; hasPublisher: number; rank: number | null; total: number
  })[]
  next: HistoryCursor | null
}

export function linkedLeaderboard() {
  const match = /^#leaderboard=([1-9]\d*)$/.exec(location.hash)
  const board = Number(match?.[1])
  return Number.isSafeInteger(board) ? board : null
}

export function leaderboardLink(board: number) {
  const url = new URL(location.pathname, location.origin)
  url.hash = 'leaderboard=' + board
  return url.href
}

// Concurrent tabs serialize this read/create transaction and receive the same bearer credential.
// Only its digest reaches D1. Standings never include the token or the internal player ID.
function browserToken(): Promise<string> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('queens.leaderboard', 1)
    const failed = () => reject(new Error('Enable browser storage to play leaderboard games.'))
    open.onupgradeneeded = () => open.result.createObjectStore('identity')
    open.onerror = failed
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('identity', 'readwrite')
      const store = tx.objectStore('identity')
      const read = store.get('token')
      let token: string
      read.onsuccess = () => {
        token = read.result || randomKey()
        if (!read.result) store.put(token, 'token')
      }
      tx.oncomplete = () => { db.close(); resolve(token) }
      tx.onabort = () => { db.close(); failed() }
    }
  })
}

export function savedName() {
  try { return localStorage.getItem('queens.leaderboard.name') || '' } catch { return '' }
}
export class LeaderboardError extends Error {
  constructor(message: string, readonly code?: string) { super(message) }
}
type RequestOptions = { body?: object; authenticated?: boolean; signal?: AbortSignal }
async function request<T>(path: string, { body, authenticated = true, signal }: RequestOptions): Promise<T> {
  const headers = new Headers()
  if (authenticated) headers.set('Authorization', 'Bearer ' + await browserToken())
  if (body) headers.set('Content-Type', 'application/json')
  let response: Response
  try {
    signal?.throwIfAborted()
    const deadline = AbortSignal.timeout(15000)
    response = await fetch(base + path, {
      method: body ? 'POST' : 'GET', headers, cache: 'no-store', credentials: 'omit',
      body: body && JSON.stringify({ version, ...body }),
      signal: signal && typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, deadline]) : deadline,
    })
  } catch (cause) {
    if (signal?.aborted) throw cause
    throw new Error('Couldn’t reach the leaderboard. Check your connection and try again.', { cause })
  }
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('The leaderboard is temporarily unavailable.')
  const data = await response.json()
  if (!response.ok) throw new LeaderboardError(data.error || 'Leaderboard request failed.', data.code)
  return data
}
export async function available(requestId: string) {
  const result = await request<{ available: boolean }>('/available', { body: { requestId } })
  return result.available
}
function rememberName(name: string) {
  try { localStorage.setItem('queens.leaderboard.name', name) } catch { /* The browser token retains its name on the server. */ }
}
type OpeningSolve = { elapsedMs: number; regions: number[]; queens: number[]; firstRun: true; hintsUsed: false }
export async function promote(seed: number, opening?: OpeningSolve, name?: string) {
  const result = await request<{ id: number; openingPosted?: boolean; name?: string }>('/publish', { body: { seed, opening, name } })
  if (result.name) rememberName(result.name)
  return result
}
export const boardStandings = (board: number, offset: number, personal: boolean, signal: AbortSignal) =>
  request<Standings>('/boards/' + board + '?offset=' + offset, { authenticated: personal, signal })
export function leaderboardHistory(query: HistoryQuery, signal: AbortSignal, cursor?: HistoryCursor) {
  const params = new URLSearchParams(query)
  if (cursor) {
    params.set('time', String(cursor.activity))
    params.set('board', String(cursor.board))
    if (cursor.elapsedMs !== null) params.set('elapsed', String(cursor.elapsedMs))
  }
  return request<HistoryPage>('/history?' + params, { signal })
}
export async function startRanked(requestId: string, name: string) {
  let result
  try {
    result = await request<{ id: string; board: number; seed: number; version: number; elapsedMs: number; name: string }>('/start', { body: { requestId, name } })
  } catch (error) {
    if (error instanceof LeaderboardError && error.code === 'caught_up') return null
    throw error
  }
  rememberName(result.name)
  return { seed: result.seed, attempt: { id: result.id, board: result.board, version: result.version, localStart: Date.now() - result.elapsedMs } }
}
export const submit = (attempt: RankedAttempt, seed: number, regions: number[], queens: number[], elapsedMs: number) =>
  request<Standings>('/finish', { body: {
    id: attempt.id, board: attempt.board, version: attempt.version, seed, regions, queens, elapsedMs: Math.round(elapsedMs),
  } })
