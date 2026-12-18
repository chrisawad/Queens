import { historyPageSize, standingsPageSize } from './contract.ts'
import type {
  AvailableResponse, BoardRules, BoardSeed, HistoryCursor, HistoryEntry, HistoryPage, HistoryQuery,
  PublishResponse, StandingEntry, Standings, StartResponse,
} from './contract.ts'

type Body = Record<string, unknown>
type LeaderboardEnv = { DB: D1Database; GAME_ORIGINS: string }

export interface LeaderboardWorkerOptions<Seed extends BoardSeed> extends BoardRules<Seed> {
  gameName: string
  /** Return the JSON-serializable proof to store, or throw InvalidSolution. */
  validateSolution(seed: Seed, body: Body): unknown
  /** Only set this when an existing database has a custom proof column. */
  proofColumn?: string
}

const hex = /^[0-9a-f]{64}$/
const nextBoard = `SELECT id FROM boards WHERE version=? AND publisher IS NOT ?
  AND NOT EXISTS (SELECT 1 FROM attempts WHERE player_id=? AND board=boards.id) ORDER BY id LIMIT 1`
class Problem extends Error {
  status: number
  code?: string
  constructor(status: number, message: string, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export class InvalidSolution extends Problem {
  constructor(message: string) { super(400, message) }
}

async function readBody(request: Request): Promise<Body> {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) throw new Problem(415, 'Send JSON.')
  const reader = request.body?.getReader()
  if (!reader) throw new Problem(400, 'Missing submission.')
  const bytes = new Uint8Array(4096)
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (size + value.length > bytes.length) { await reader.cancel(); throw new Problem(413, 'Submission is too large.') }
    bytes.set(value, size)
    size += value.length
  }
  try {
    const data = JSON.parse(new TextDecoder().decode(bytes.subarray(0, size)))
    if (data && typeof data === 'object' && !Array.isArray(data)) return data
  } catch { /* Invalid JSON has the same response as an invalid object. */ }
  throw new Problem(400, 'Invalid submission.')
}

async function tokenHash(request: Request) {
  const token = request.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1]
  if (!token) throw new Problem(401, 'A browser identity is required.')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('')
}

async function playerFor(db: D1Database, hash: string, name: unknown, register: boolean) {
  if (register) {
    const displayName = typeof name === 'string' ? name.normalize('NFC').trim() : null
    if (displayName !== null && (!displayName || displayName.length > 24 || /[\p{Cc}\p{Cf}]/u.test(displayName))) {
      throw new Problem(400, 'Choose a name of 1 to 24 visible characters.')
    }
    await db.prepare(`INSERT INTO players(token_hash,name) VALUES (?,?)
      ON CONFLICT(token_hash) DO UPDATE SET name=excluded.name WHERE players.name IS NULL`).bind(hash, displayName).run()
  }
  const player = await db.prepare('SELECT id,name FROM players WHERE token_hash=?').bind(hash).first<{ id: number; name: string | null }>()
  if (!player) throw new Problem(401, 'This attempt belongs to a different browser.')
  return player
}

async function standings(db: D1Database, board: number, player: number | null, offset = 0): Promise<Standings> {
  // Merge the standings index with the one opening time before looking up names.
  // Only the first tie on a later page can span the boundary. It and an off-page
  // personal score need a count of faster times. Other ranks just add the offset.
  const result = await db.prepare(`WITH page AS (
    SELECT player_id, elapsed_ms, 0 AS opening FROM attempts WHERE board=?1 AND elapsed_ms IS NOT NULL
    UNION ALL SELECT player_id, elapsed_ms, 1 FROM opening_scores WHERE board=?1
    ORDER BY elapsed_ms, player_id LIMIT ?3 OFFSET ?4
  ), personal AS (
    SELECT player_id, elapsed_ms, 0 AS opening FROM attempts WHERE board=?1 AND player_id=?2 AND elapsed_ms IS NOT NULL
    UNION ALL SELECT player_id, elapsed_ms, 1 FROM opening_scores WHERE board=?1 AND player_id=?2
  ), visible AS (
    SELECT *, rank() OVER (ORDER BY elapsed_ms) AS pageRank FROM page
    UNION ALL SELECT *, NULL FROM personal
    WHERE NOT EXISTS (SELECT 1 FROM page WHERE player_id=?2 AND page.opening=personal.opening)
  )
  SELECT CASE
    WHEN pageRank IS NULL OR (pageRank=1 AND ?4>0) THEN 1
      + (SELECT count(*) FROM attempts WHERE board=?1 AND elapsed_ms<visible.elapsed_ms)
      + (SELECT count(*) FROM opening_scores WHERE board=?1 AND elapsed_ms<visible.elapsed_ms)
    ELSE ?4+pageRank END AS rank,
    name, elapsed_ms AS elapsedMs, player_id IS ?2 AS mine, opening,
    (SELECT count(*) FROM attempts WHERE board=?1 AND elapsed_ms IS NOT NULL)
      + (SELECT count(*) FROM opening_scores WHERE board=?1) AS total
  FROM visible JOIN players ON players.id=visible.player_id ORDER BY elapsed_ms, player_id`)
    .bind(board, player, standingsPageSize, offset).all<StandingEntry>()
  return { board, total: result.results[0]?.total ?? 0, entries: result.results }
}

const historySorts = {
  newest: { value: 'activity', board: 'board' },
  oldest: { value: '-activity', board: '-board' },
  shortest: { value: '-coalesce(elapsedMs,0)', board: 'board' },
  longest: { value: 'coalesce(elapsedMs,0)', board: 'board' },
} satisfies Record<HistoryQuery['sort'], { value: string; board: string }>

async function gameHistory<Seed extends BoardSeed>(db: D1Database, player: number, filter: string, sort: HistoryQuery['sort'], cursor: HistoryCursor | null): Promise<HistoryPage<Seed>> {
  const byTime = sort === 'shortest' || sort === 'longest'
  const hasTime = byTime ? 'CAST(elapsedMs IS NOT NULL AS INTEGER)' : 'CAST(1 AS INTEGER)'
  const sortOrder = historySorts[sort]
  const bound = cursor ? [
    byTime && cursor.elapsedMs === null ? 0 : 1,
    (byTime ? cursor.elapsedMs ?? 0 : cursor.activity) * (sort === 'shortest' || sort === 'oldest' ? -1 : 1),
    cursor.activity,
    sort === 'oldest' ? -cursor.board : cursor.board,
  ] : [2, 0, 0, 0]
  const { results } = await db.prepare(`WITH mine AS (
    SELECT b.id AS board, b.seed, 1 AS promoted, o.elapsed_ms AS elapsedMs,
      coalesce(b.promoted_ms,o.submitted_ms,0) AS activity
    FROM boards b LEFT JOIN opening_scores o ON o.board=b.id AND o.player_id=?1
    WHERE b.publisher=?1 AND ?2!='ranked' AND (?2!='unscored' OR o.elapsed_ms IS NULL)
    UNION ALL
    SELECT b.id, b.seed, 0, a.elapsed_ms, a.started_ms+a.elapsed_ms
    FROM attempts a JOIN boards b ON b.id=a.board
    WHERE a.player_id=?1 AND a.elapsed_ms IS NOT NULL AND ?2 IN ('all','ranked')
  ), ordered AS (
    SELECT *, ${hasTime} AS hasTime, ${sortOrder.value} AS sortValue, ${sortOrder.board} AS sortBoard FROM mine
  ), played AS (
    SELECT * FROM ordered WHERE (hasTime,sortValue,activity,sortBoard)<(?3,?4,?5,?6)
    ORDER BY hasTime DESC,sortValue DESC,activity DESC,sortBoard DESC LIMIT ?7
  )
  SELECT played.board,played.seed,promoted,elapsedMs,activity,
    publisher.name AS publisherName, b.publisher IS NOT NULL AS hasPublisher,
    (SELECT count(*) FROM attempts WHERE board=played.board AND elapsed_ms IS NOT NULL)
      + (SELECT count(*) FROM opening_scores WHERE board=played.board) AS total,
    CASE WHEN elapsedMs IS NOT NULL THEN 1
      + (SELECT count(*) FROM attempts WHERE board=played.board AND elapsed_ms<played.elapsedMs)
      + (SELECT count(*) FROM opening_scores WHERE board=played.board AND elapsed_ms<played.elapsedMs)
    END AS rank
  FROM played JOIN boards b ON b.id=played.board LEFT JOIN players publisher ON publisher.id=b.publisher
  ORDER BY hasTime DESC,sortValue DESC,activity DESC,sortBoard DESC`)
    .bind(player, filter, ...bound, historyPageSize + 1).all<HistoryEntry<Seed>>()
  const boards = results.slice(0, historyPageSize)
  const last = boards.at(-1)
  return { boards, next: last && results.length > boards.length ? { activity: last.activity, board: last.board, elapsedMs: last.elapsedMs } : null }
}

/** Bind one game to its own D1 database and solution validator. */
export function createLeaderboardWorker<Seed extends BoardSeed>({
  version, gameName, isSeed, validateSolution, proofColumn = 'proof',
}: LeaderboardWorkerOptions<Seed>) {
  // SQL parameters bind values only. Accept a single identifier from the game's configuration.
  if (typeof proofColumn !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(proofColumn)) {
    throw new TypeError('Invalid proof column name.')
  }

  async function start(db: D1Database, player: number, body: Body, now: number): Promise<Omit<StartResponse<Seed>, 'name'>> {
    const id = body.requestId
    if (typeof id !== 'string' || !hex.test(id)) throw new Problem(400, 'Invalid attempt ID.')
    await db.prepare(`INSERT OR IGNORE INTO attempts(id,player_id,started_ms,board)
      SELECT ?,?,?,id FROM (${nextBoard})`).bind(id, player, now, version, player, player).run()
    const attempt = await db.prepare(`SELECT attempts.id,board,seed,version,started_ms AS started,elapsed_ms AS finished
      FROM attempts JOIN boards ON boards.id=board WHERE player_id=? AND attempts.id=?`).bind(player, id)
      .first<{ id: string; board: number; seed: Seed; version: number; started: number; finished: number | null }>()
    if (!attempt) throw new Problem(409, 'You’re caught up! Your next game is Standard.', 'caught_up')
    if (attempt.version !== version || !isSeed(attempt.seed)) throw new Problem(409, 'This attempt uses a different board version.')
    if (attempt.finished !== null) throw new Problem(409, 'You already have a ranked time on this board.')
    return { id: attempt.id, board: attempt.board, seed: attempt.seed, version, elapsedMs: Math.max(0, Date.now() - attempt.started) }
  }

  async function publish(db: D1Database, player: {id: number; name: string | null}, body: Body, now: number): Promise<PublishResponse> {
    const { seed, opening } = body
    if (!isSeed(seed)) throw new Problem(400, 'Invalid board seed.')
    if (opening === undefined) {
      const board = await db.prepare(`INSERT INTO boards(version,seed,publisher,promoted_ms) VALUES (?,?,?,?)
        ON CONFLICT(version,seed) DO UPDATE SET seed=excluded.seed RETURNING id`).bind(version, seed, player.id, now).first<{ id: number }>()
      if (!board) throw new Error('Missing published board')
      return board
    }
    if (!player.name) throw new Problem(422, 'Choose your leaderboard name.')
    if (!opening || typeof opening !== 'object' || Array.isArray(opening)) throw new Problem(400, 'Invalid opening time.')
    const solve = opening as Body
    if (solve.firstRun !== true || solve.hintsUsed !== false) throw new Problem(400, 'Opening times require a first run without hints.')
    if (typeof solve.elapsedMs !== 'number' || !Number.isSafeInteger(solve.elapsedMs) || solve.elapsedMs < 1) throw new Problem(400, 'Invalid play length.')
    const proof = await validateSolution(seed, solve)
    // Publish and record the original publisher's first submission in one transaction.
    const results = await db.batch<{ id: number; openingPosted: number }>([
      db.prepare('INSERT INTO boards(version,seed,publisher,promoted_ms) VALUES (?,?,?,?) ON CONFLICT(version,seed) DO NOTHING')
        .bind(version, seed, player.id, now),
      db.prepare(`INSERT INTO opening_scores(board,player_id,elapsed_ms,"${proofColumn}",submitted_ms)
        SELECT id,publisher,?,?,? FROM boards WHERE version=? AND seed=? AND publisher=?
        ON CONFLICT(board) DO NOTHING`).bind(solve.elapsedMs, JSON.stringify(proof), now, version, seed, player.id),
      db.prepare(`SELECT boards.id, opening_scores.player_id IS ? AS openingPosted FROM boards
        LEFT JOIN opening_scores ON opening_scores.board=boards.id WHERE version=? AND seed=?`).bind(player.id, version, seed),
    ])
    const board = results[2]?.results[0]
    if (!board) throw new Error('Missing published board')
    return { id: board.id, openingPosted: Boolean(board.openingPosted), name: player.name }
  }

  async function finish(db: D1Database, player: number, body: Body, now: number) {
    const { id, seed, elapsedMs } = body
    if (typeof id !== 'string' || !hex.test(id)) throw new Problem(400, 'Invalid attempt.')
    const attempt = await db.prepare(`SELECT board,version,seed,started_ms AS started,elapsed_ms AS finished
      FROM attempts JOIN boards ON boards.id=board WHERE attempts.id=? AND player_id=?`).bind(id, player)
      .first<{ board: number; version: number; seed: Seed; started: number; finished: number | null }>()
    if (!attempt) throw new Problem(404, 'This browser has no matching attempt.')
    if (body.board !== attempt.board || seed !== attempt.seed || body.version !== attempt.version || body.version !== version) throw new Problem(400, 'The board does not match your attempt.')
    const duration = Math.max(1, now - attempt.started)
    if (typeof elapsedMs !== 'number' || !Number.isSafeInteger(elapsedMs) || elapsedMs < 0 || elapsedMs > duration + 2000) throw new Problem(400, 'The play length does not match the ranked clock.')
    const proof = await validateSolution(attempt.seed, body)
    if (attempt.finished === null) {
      await db.prepare(`UPDATE attempts SET elapsed_ms=?,client_ms=?,"${proofColumn}"=? WHERE id=? AND player_id=? AND elapsed_ms IS NULL`)
        .bind(duration, elapsedMs, JSON.stringify(proof), id, player).run()
    }
    return standings(db, attempt.board, player)
  }

  async function fetch(request: Request, env: LeaderboardEnv): Promise<Response> {
    const url = new URL(request.url)
    const origin = request.headers.get('Origin')
    const headers = new Headers({ 'Cache-Control': 'no-store', Vary: 'Origin' })
    const now = Date.now()
    const json = (body: unknown, status = 200) => Response.json(body, { status, headers })
    try {
      if (origin && origin !== url.origin && !env.GAME_ORIGINS.split(',').includes(origin)) throw new Problem(403, 'Unknown game origin.')
      if (origin) headers.set('Access-Control-Allow-Origin', origin)
      if (request.method === 'OPTIONS') {
        headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
        return new Response(null, { status: 204, headers })
      }
      const db = env.DB
      const path = url.pathname
      if (request.method === 'GET' && path === '/history') {
        const filter = url.searchParams.get('filter') ?? 'all'
        const order = url.searchParams.get('sort') ?? 'newest'
        if (!['all','promoted','ranked','unscored'].includes(filter) || !Object.hasOwn(historySorts, order)) throw new Problem(400, 'Invalid history filter.')
        let cursor: HistoryCursor | null = null
        if (['time','board','elapsed'].some(key => url.searchParams.has(key))) {
          const activity = Number(url.searchParams.get('time') ?? -1)
          const board = Number(url.searchParams.get('board') ?? -1)
          const elapsedMs = url.searchParams.has('elapsed') ? Number(url.searchParams.get('elapsed')) : null
          if (!Number.isSafeInteger(activity) || activity < 0 || !Number.isSafeInteger(board) || board < 1 ||
              (elapsedMs !== null && (!Number.isSafeInteger(elapsedMs) || elapsedMs < 1))) throw new Problem(400, 'Invalid history page.')
          cursor = { activity, board, elapsedMs }
        }
        const player = await db.prepare('SELECT id FROM players WHERE token_hash=?').bind(await tokenHash(request)).first<{ id: number }>()
        return json(player ? await gameHistory<Seed>(db, player.id, filter, order as HistoryQuery['sort'], cursor) : { boards: [], next: null })
      }
      if (request.method === 'POST' && path === '/available') {
        const hash = await tokenHash(request)
        const { requestId } = await readBody(request)
        const player = await db.prepare('SELECT id FROM players WHERE token_hash=?').bind(hash).first<{id:number}>()
        const id = player?.id ?? -1
        // A lost start response must still be recoverable when it claimed the last board.
        const existing = typeof requestId === 'string' && await db.prepare('SELECT 1 FROM attempts WHERE id=? AND player_id=? AND elapsed_ms IS NULL').bind(requestId, id).first()
        return json({ available: Boolean(existing || await db.prepare(nextBoard).bind(version, id, id).first()) } satisfies AvailableResponse)
      }
      const boardPath = path.match(/^\/boards\/(\d+)$/)
      if (request.method === 'GET' && boardPath) {
        const board = Number(boardPath[1])
        if (!Number.isSafeInteger(board) || board < 1) throw new Problem(404, 'This board could not be found.', 'board_missing')
        const offset = Number(url.searchParams.get('offset') ?? 0)
        if (!Number.isSafeInteger(offset) || offset < 0) throw new Problem(400, 'Invalid standings page.')
        const player = request.headers.has('Authorization')
          ? await playerFor(db, await tokenHash(request), undefined, false) : null
        const scores = await standings(db, board, player?.id ?? null, offset)
        if (!scores.entries.length && !await db.prepare('SELECT id FROM boards WHERE id=?').bind(board).first()) {
          throw new Problem(404, 'This board could not be found.', 'board_missing')
        }
        return json(scores)
      }
      if (request.method !== 'POST' || !['/publish','/start','/finish'].includes(path)) throw new Problem(404, 'Unknown leaderboard request.')
      const hash = await tokenHash(request)
      const body = await readBody(request)
      if (body.version !== version) throw new Problem(400, `Update ${gameName} to play this board.`)
      const player = await playerFor(db, hash, path === '/start' || (path === '/publish' && body.opening !== undefined) ? body.name : undefined, path !== '/finish')
      if (path === '/publish') return json(await publish(db, player, body, now))
      if (path === '/start') {
        if (!player.name) throw new Problem(422, 'Choose your leaderboard name.')
        return json({ ...await start(db, player.id, body, now), name: player.name } satisfies StartResponse<Seed>)
      }
      return json(await finish(db, player.id, body, now))
    } catch (error) {
      if (error instanceof Problem) return json({ error: error.message, code: error.code }, error.status)
      console.error({ event: 'leaderboard_request_failed', path: url.pathname, error: error instanceof Error ? error.message : 'unknown' })
      return json({ error: 'Leaderboard temporarily unavailable. Please try again.' }, 503)
    }
  }

  return { fetch }
}
