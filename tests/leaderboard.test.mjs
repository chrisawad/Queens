import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import worker from '../leaderboard/worker.ts'
import { generatePuzzle } from '../src/puzzle.ts'

// Run the Worker queries against a new SQLite database in each test.
function fixture(t) {
  const sqlite = new DatabaseSync(':memory:')
  t.after(() => sqlite.close())
  const migrations = new URL('../leaderboard/migrations/', import.meta.url)
  for (const file of readdirSync(migrations).sort()) sqlite.exec(readFileSync(new URL(file, migrations), 'utf8'))
  const env = { GAME_ORIGINS: '', DB: {
    batch(statements) {
      sqlite.exec('BEGIN')
      try {
        const results = statements.map(statement => statement.all())
        sqlite.exec('COMMIT')
        return results
      } catch (error) { sqlite.exec('ROLLBACK'); throw error }
    },
    prepare(sql) {
      const stmt = sqlite.prepare(sql)
      return { bind(...args) { return {
        first: () => stmt.get(...args), run: () => stmt.run(...args), all: () => ({ results: stmt.all(...args) }),
      } } }
    },
  } }
  async function post(path, token, data) {
    const response = await worker.fetch(new Request('https://queens.test/' + path, {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: 1, ...data }),
    }), env)
    return { status: response.status, data: await response.json() }
  }
  const get = (path, token) => worker.fetch(new Request('https://queens.test/' + path, {
    headers: token ? { Authorization: 'Bearer ' + token } : {},
  }), env)
  return { sqlite, post, get, env }
}
const alice = 'a'.repeat(64)
const bob = 'b'.repeat(64)
const key = i => i.toString(16).padStart(64, '0')

test('promotion order, publisher exclusion, stable identity and idempotent assignment', async t => {
  const { post, sqlite } = fixture(t)
  const publish = (seed, token) => post('publish', token, { seed })
  const first = await publish(29, alice)
  const second = await publish(90, bob)
  assert.equal((await publish(29, bob)).data.id, first.data.id)
  const start = (token, n) => post('start', token, { requestId: key(n), name: 'Same public name' })
  const initial = await start(alice, 1)
  assert.equal(initial.data.board, 1)
  assert.equal((await start(alice, 1)).data.id, initial.data.id)
  assert.equal((await start(alice, 2)).data.board, second.data.id)
  assert.equal((await start(bob, 3)).data.board, 1)
  assert.equal((await start(bob, 4)).data.board, first.data.id)
  assert.equal((await post('available', alice, { requestId: key(6) })).data.available, false)
  assert.equal((await post('available', alice, { requestId: key(2) })).data.available, true)
  assert.equal((await start(alice, 6)).status, 409)
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM players').get().n, 2)
  assert.ok(!sqlite.prepare('SELECT token_hash FROM players').all().some(p => p.token_hash === alice || p.token_hash === bob))
})

test('the server checks the assigned layout, solution, duration and owner, and records only its own elapsed time', async t => {
  const { sqlite, post, get, env } = fixture(t)
  const { data: board } = await post('start', alice, { requestId: key(1), name: 'Alice' })
  const { regions, solution: queens } = generatePuzzle(board.seed)
  sqlite.prepare('UPDATE attempts SET started_ms=? WHERE id=?').run(Date.now() - 5011, board.id)
  const solve = { ...board, regions, queens, elapsedMs: 3344 }
  for (const edit of [{ seed: 0 }, { board: 9 }, { version: 0 }, { regions: [] }, { queens: [1] }, { elapsedMs: -1 }, { elapsedMs: 9999999 }]) {
    assert.equal((await post('finish', alice, { ...solve, ...edit })).status, 400)
  }
  await post('start', bob, { requestId: key(2), name: 'Bob' })
  assert.equal((await post('finish', bob, solve)).status, 404)
  const [first, second] = await Promise.all([post('finish', alice, solve), post('finish', alice, solve)])
  assert.deepEqual(first.data, second.data)
  assert.equal(first.data.total, 1)
  assert.ok(first.data.entries[0].elapsedMs >= 5011)
  assert.equal(first.data.entries[0].mine, 1)
  const stored = sqlite.prepare('SELECT client_ms,queens FROM attempts WHERE id=?').get(board.id)
  assert.equal(stored.client_ms, 3344)
  assert.deepEqual(JSON.parse(stored.queens), queens)
  const standings = await (await worker.fetch(new Request('https://queens.test/boards/1'), env)).json()
  assert.equal(standings.entries[0].mine, 0)
  assert.deepEqual(Object.keys(standings.entries[0]).sort(), ['elapsedMs','mine','name','opening','rank','total'])
  const starterHistory = (await (await get('history', alice)).json()).boards[0]
  assert.equal(starterHistory.hasPublisher, 0)
  assert.equal(starterHistory.publisherName, null)
})

test('only the publisher can record one validated opening time and ranked times can beat it', async t => {
  const { sqlite, post, get, env } = fixture(t)
  const seed = 29
  const { regions, solution: queens } = generatePuzzle(seed)
  const opening = { firstRun: true, hintsUsed: false, elapsedMs: 60250, regions, queens }
  const publish = (token, name, score) => post('publish', token, { seed, name, opening: score })
  assert.equal((await publish(alice, undefined, opening)).status, 422)
  for (const edit of [{ firstRun: false }, { hintsUsed: true }, { elapsedMs: 0 }, { elapsedMs: 3.3 }, { regions: [] }, { queens: [0] }]) {
    assert.equal((await publish(alice, 'Ruby', { ...opening, ...edit })).status, 400)
  }
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM boards WHERE seed=?').get(seed).n, 0)
  const { data: first } = await publish(alice, 'Ruby', opening)
  assert.equal(first.openingPosted, true)
  const scoreless = (await post('publish', alice, { seed: 93 })).data.id
  // Activity time, rather than community board number, controls ordering.
  sqlite.prepare('UPDATE boards SET promoted_ms=? WHERE id=?').run(2000, first.id)
  sqlite.prepare('UPDATE boards SET promoted_ms=? WHERE id=?').run(1000, scoreless)
  assert.deepEqual((await (await get('history', alice)).json()).boards.map(({ board, total, rank }) => [board, total, rank]),
    [[first.id, 1, 1], [scoreless, 0, null]])
  assert.deepEqual((await (await get('history?filter=promoted&sort=oldest', alice)).json()).boards.map(b => b.board), [scoreless, first.id])
  assert.deepEqual((await (await get('history?filter=unscored', alice)).json()).boards.map(b => b.board), [scoreless])
  assert.deepEqual((await (await get('history?filter=ranked', alice)).json()).boards, [])
  assert.deepEqual((await publish(alice, 'Ruby', { ...opening, elapsedMs: 5 })).data, first)
  assert.equal((await publish(bob, 'Blue', opening)).data.openingPosted, false)
  await post('start', bob, { requestId: key(1) })
  const { data: attempt } = await post('start', bob, { requestId: key(2) })
  assert.equal(attempt.board, first.id)
  const { data: scores } = await post('finish', bob, { ...attempt, regions, queens, elapsedMs: 1 })
  assert.deepEqual(scores.entries.map(e => [e.name, e.rank, e.opening, e.mine]), [['Blue',1,0,1], ['Ruby',2,1,0]])
  const publicScores = await (await worker.fetch(new Request('https://queens.test/boards/' + first.id), env)).json()
  assert.equal(publicScores.entries[1].elapsedMs, 60250)
  assert.ok(publicScores.entries.every(e => e.mine === 0))
  assert.deepEqual(await (await get('history?sort=oldest&time=1000&board=' + scoreless, alice)).json(), {
    boards: [{ board: first.id, seed, promoted: 1, publisherName: 'Ruby', hasPublisher: 1,
      elapsedMs: 60250, rank: 2, total: 2, activity: 2000 }], next: null,
  })
  assert.deepEqual((await (await get('history', bob)).json()).boards.map(({ board, promoted, rank, publisherName, hasPublisher }) =>
    [board, promoted, rank, publisherName, hasPublisher]), [[first.id, 0, 1, 'Ruby', 1]])
  assert.equal((await get('history')).status, 401)
  assert.deepEqual(await (await get('history', key(42))).json(), { boards: [], next: null })
})

test('a finisher outside the first 25 still sees their own position and tied times share rank', async t => {
  const { sqlite, post, env } = fixture(t)
  const { data: board } = await post('start', alice, { requestId: key(1), name: 'Alice' })
  sqlite.prepare('UPDATE attempts SET started_ms=? WHERE id=?').run(Date.now() - 90000, board.id)
  for (let i = 1; i <= 30; i++) {
    sqlite.prepare('INSERT INTO players(id,token_hash,name) VALUES (?,?,?)').run(i + 10, key(i), 'Player ' + i)
    sqlite.prepare('INSERT INTO attempts(id,player_id,board,started_ms,elapsed_ms) VALUES (?,?,1,1,?)').run(key(i + 10), i + 10, Math.ceil(i / 2) * 1000)
  }
  const { regions, solution: queens } = generatePuzzle(board.seed)
  const { data } = await post('finish', alice, { ...board, regions, queens, elapsedMs: 90000 })
  assert.equal(data.total, 31)
  assert.equal(data.entries.length, 26)
  assert.deepEqual(data.entries.slice(0, 3).map(entry => entry.rank), [1, 1, 3])
  assert.equal(data.entries.at(-1).rank, 31)
  assert.equal(data.entries.at(-1).mine, 1)
  const page = await (await worker.fetch(new Request('https://queens.test/boards/1?offset=25'), env)).json()
  assert.equal(page.total, 31)
  assert.equal(page.entries.length, 6)
  assert.equal(page.entries.at(-1).name, 'Alice')
  assert.equal(page.entries.at(-1).mine, 0)
})

test('a large board only reads visible player names and preserves ties across page boundaries', async t => {
  const { sqlite, post, get } = fixture(t)
  const seed = 29
  const { regions, solution: queens } = generatePuzzle(seed)
  const opening = { firstRun: true, hintsUsed: false, elapsedMs: 9000, regions, queens }
  const { data: board } = await post('publish', alice, { seed, name: 'Publisher', opening })

  // 24 faster scores place the publisher in the last slot. Another three players
  // share that rank on the following page. The final row is an unfinished attempt.
  sqlite.exec(`WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i<10001)
    INSERT INTO players(id,token_hash,name) SELECT i+1,'token'||i,'Player '||i FROM ids`)
  sqlite.prepare(`INSERT INTO attempts(id,player_id,board,started_ms,elapsed_ms)
    SELECT 'attempt'||id,id,?,1,CASE WHEN id<=10001 THEN ((id-2)/3+1)*1000 END FROM players WHERE id>1`).run(board.id)

  // Count SQLite's name lookups instead of asserting wall-clock thresholds on CI.
  let lookups = 0
  sqlite.function('read_name', name => { lookups++; return name })
  sqlite.exec('CREATE TEMP VIEW players AS SELECT id,token_hash,read_name(name) AS name FROM main.players')
  const page = async (offset, token) => (await get(`boards/${board.id}?offset=${offset}`, token)).json()
  const first = await page(0)
  assert.equal(first.total, 10001)
  assert.equal(first.entries.length, 25)
  assert.equal(lookups, 25)
  assert.equal(first.entries.at(-1).name, 'Publisher')
  assert.equal(first.entries.at(-1).rank, 25)
  const second = await page(25, alice)
  assert.equal(second.entries.length, 26)
  assert.deepEqual(second.entries.slice(0, 5).map(e => [e.name, e.rank, e.mine, e.opening]), [
    ['Publisher', 25, 1, 1], ['Player 25', 25, 0, 0], ['Player 26', 25, 0, 0],
    ['Player 27', 25, 0, 0], ['Player 28', 29, 0, 0],
  ])
  const middle = await page(24, alice)
  assert.equal(middle.entries.length, 25)
  assert.equal(middle.entries.filter(e => e.mine).length, 1)
  lookups = 0
  const last = await page(10000)
  assert.equal(lookups, 1)
  assert.equal(last.entries[0].rank, 10001)
  assert.equal(last.entries[0].name, 'Player 10000')
})

test('history sorts both ways by solve time across pages and keeps scoreless boards last', async t => {
  const { sqlite, post, get } = fixture(t)
  await post('publish', alice, { seed: 30 })
  const player = sqlite.prepare('SELECT id FROM players').get().id
  const addBoard = sqlite.prepare('INSERT INTO boards(version,seed,publisher,promoted_ms) VALUES (1,?,?,?) RETURNING id')
  const addScore = sqlite.prepare("INSERT INTO opening_scores(board,player_id,elapsed_ms,queens,submitted_ms) VALUES (?,?,?,'[]',?)")
  const times = [3000, 1000, 2000, 1000, 1000, 2000, 1000, 3000, 1000, 2000, 3000, 1000]
  for (const [index, time] of times.entries()) {
    const activity = 1000 + Math.floor(index / 2)
    const board = addBoard.get(index + 100, player, activity).id
    addScore.run(board, player, time, activity)
  }
  const unscored = (await post('publish', alice, { seed: 31 })).data.id
  for (const sort of ['shortest', 'longest']) {
    const history = await (await get('history?sort=' + sort, alice)).json()
    assert.equal(history.boards.length, 10)
    const { activity, board, elapsedMs } = history.next
    const page = await (await get(`history?sort=${sort}&time=${activity}&board=${board}&elapsed=${elapsedMs}`, alice)).json()
    const entries = [...history.boards, ...page.boards]
    assert.equal(new Set(entries.map(row => row.board)).size, times.length + 2)
    assert.deepEqual(entries.map(row => row.elapsedMs), [
      ...times.toSorted((a, b) => sort === 'shortest' ? a - b : b - a), null, null,
    ])
    assert.equal(entries.at(-2).board, unscored)
    assert.ok(entries.every(entry => entry.hasPublisher === 1 && entry.publisherName === null))
    assert.equal(page.next, null)
  }
})
