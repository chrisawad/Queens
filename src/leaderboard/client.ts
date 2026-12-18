import { randomKey } from './session.ts'
import type { BoardRules, BoardSeed, OpeningSolve, RankedAttempt, HistoryCursor, HistoryQuery } from './contract.ts'
import { isAvailable, isHistory, isPublished, isRankedStart, isStandings } from './responses.ts'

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
// Only the digest is stored in D1. Standings never include the token or the internal player ID.
function browserToken(database: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(database, 1)
    const failed = () => reject(new Error('Enable browser storage to play leaderboard games.'))
    open.onupgradeneeded = () => open.result.createObjectStore('identity')
    open.onerror = failed
    open.onblocked = failed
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

export class LeaderboardError extends Error {
  readonly code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.code = code
  }
}

type RequestOptions = { body?: object; authenticated?: boolean; signal?: AbortSignal }
export type LeaderboardOptions<Seed extends BoardSeed> = BoardRules<Seed> & {
  namespace: string
  baseUrl: string
  token?: () => Promise<string>
  fetch?: typeof fetch
}

export function createLeaderboardClient<Seed extends BoardSeed, Proof extends object>(options: LeaderboardOptions<Seed>) {
  const base = options.baseUrl.replace(/\/$/, '')
  const database = options.namespace + '.leaderboard'
  const nameKey = database + '.name'
  const token = options.token ?? (() => browserToken(database))

  function savedName() {
    try { return localStorage.getItem(nameKey) || '' } catch { return '' }
  }

  function rememberName(name: string) {
    try { localStorage.setItem(nameKey, name) } catch { /* The server still has the name. */ }
  }

  async function request<T>(path: string, valid: (data: unknown) => data is T, { body, authenticated = true, signal }: RequestOptions): Promise<T> {
    const headers = new Headers()
    if (authenticated) headers.set('Authorization', 'Bearer ' + await token())
    if (body) headers.set('Content-Type', 'application/json')
    let response: Response
    try {
      signal?.throwIfAborted()
      const deadline = AbortSignal.timeout(15000)
      response = await (options.fetch ?? fetch)(base + path, {
        method: body ? 'POST' : 'GET', headers, cache: 'no-store', credentials: 'omit',
        body: body && JSON.stringify({ ...body, version: options.version }),
        signal: signal && typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, deadline]) : deadline,
      })
    } catch (cause) {
      if (signal?.aborted) throw cause
      throw new Error('Couldn’t reach the leaderboard. Check your connection and try again.', { cause })
    }
    if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('The leaderboard is temporarily unavailable.')
    let data: unknown
    try { data = await response.json() } catch (cause) {
      throw new Error('The leaderboard returned an unreadable response. Please try again.', { cause })
    }
    if (!response.ok) {
      const issue = data && typeof data === 'object' ? data : {}
      const message = 'error' in issue && typeof issue.error === 'string' ? issue.error : 'Leaderboard request failed.'
      throw new LeaderboardError(message, 'code' in issue && typeof issue.code === 'string' ? issue.code : undefined)
    }
    if (!valid(data)) throw new Error('The leaderboard returned unexpected data. Please try again.')
    return data
  }

  async function available(requestId: string) {
    const result = await request('/available', isAvailable, { body: { requestId } })
    return result.available
  }

  async function startRanked(requestId: string, name: string) {
    let result
    try {
      result = await request('/start', isRankedStart(options, requestId), { body: { requestId, name } })
    } catch (error) {
      if (error instanceof LeaderboardError && error.code === 'caught_up') return null
      throw error
    }
    rememberName(result.name)
    const attempt: RankedAttempt = {
      id: result.id, board: result.board, version: result.version, localStart: Date.now() - result.elapsedMs,
    }
    return { seed: result.seed, attempt }
  }

  // A failed request must stay retryable. Only an explicit empty queue starts Standard.
  async function checkQueue(requestId: string, leaderboardFirst: boolean) {
    const name = savedName()
    if (leaderboardFirst && name) {
      const start = await startRanked(requestId, name)
      return start ? { kind: 'ranked', start } as const : { kind: 'caught_up' } as const
    }
    if (!leaderboardFirst && !name) return { kind: 'choose' } as const
    if (!await available(requestId)) return { kind: 'caught_up' } as const
    return leaderboardFirst ? { kind: 'name' } as const : { kind: 'choose' } as const
  }

  // Keep the protocol's flat proof fields. The client owns the timing and attempt metadata.
  async function promote(seed: Seed, solve?: OpeningSolve<Proof>, name?: string) {
    const opening = solve && {
      ...solve.proof, elapsedMs: solve.elapsedMs, firstRun: solve.firstRun, hintsUsed: solve.hintsUsed,
    }
    const result = await request('/publish', isPublished, { body: { seed, opening, name } })
    if (result.name) rememberName(result.name)
    return result
  }

  async function submit(attempt: RankedAttempt, seed: Seed, proof: Proof, elapsedMs: number) {
    if (attempt.version !== options.version) throw new Error('This attempt uses a different board version.')
    if (!options.isSeed(seed)) throw new Error('Invalid board seed.')
    return request('/finish', isStandings(attempt.board), { body: {
      ...proof, id: attempt.id, board: attempt.board, seed, elapsedMs: Math.round(elapsedMs),
    } })
  }

  function boardStandings(board: number, offset: number, personal: boolean, signal?: AbortSignal) {
    return request('/boards/' + board + '?offset=' + offset, isStandings(board), { authenticated: personal, signal })
  }

  function leaderboardHistory(query: HistoryQuery, signal?: AbortSignal, cursor?: HistoryCursor) {
    const params = new URLSearchParams(query)
    if (cursor) {
      params.set('time', String(cursor.activity))
      params.set('board', String(cursor.board))
      if (cursor.elapsedMs !== null) params.set('elapsed', String(cursor.elapsedMs))
    }
    return request('/history?' + params, isHistory(options), { signal })
  }

  return { available, startRanked, checkQueue, savedName, promote, submit, boardStandings, leaderboardHistory }
}
