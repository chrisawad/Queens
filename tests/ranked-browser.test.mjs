import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { chromium } from 'playwright-core'
import { generatePuzzle } from '../src/puzzle.ts'

const session = page => page.evaluate(() => JSON.parse(localStorage.getItem('queens.session.v1')))
async function placeQueens(page, game) {
  for (const cell of generatePuzzle(game.seed).solution) {
    const square = page.locator('[data-index="' + cell + '"]')
    await square.click()
    await square.click()
  }
}

async function publishEarly(page) {
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('button', { name: 'Promote board', exact: true }).click()
  await settings.getByText('Board added to the leaderboard.', { exact: true }).waitFor()
  await settings.getByRole('button', { name: 'Done' }).click()
  return (await session(page)).promoted
}

// Run with a disposable Compose project, since this test plays and promotes real boards.
test('ranked games check each new board and show who promoted it in history', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--disable-dev-shm-usage'] })
  t.after(() => browser.close())
  const base = process.env.QUEENS_URL || 'http://localhost:8085/'
  const errors = []
  const calls = []
  async function player(width, height) {
    const context = await browser.newContext({ viewport: { width, height } })
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', req => {
      if (req.url().includes('/api/leaderboard/')) calls.push({ page, path: new URL(req.url()).pathname.split('/').pop() })
    })
    await page.goto(base)
    await page.getByRole('button', { name: 'Not now' }).click()
    return page
  }
  const newBoard = page => page.getByRole('button', { name: 'New board', exact: true }).click()
  const chooser = page => page.getByRole('region', { name: 'Choose your game', exact: true })
  const settingsPreference = settings => settings.getByRole('checkbox', { name: 'Play leaderboard first', exact: true })
  async function openSettings(page) {
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    return page.getByRole('dialog', { name: 'Settings', exact: true })
  }
  async function leaveRanked(page) {
    await newBoard(page)
    await page.getByRole('dialog', { name: 'Start a new board?' }).getByRole('button', { name: 'New board', exact: true }).click()
  }
  async function start(page, name) {
    await chooser(page).getByRole('button', { name: /^Leaderboard\b/ }).click()
    if (name) {
      await page.getByLabel('Public name').fill(name)
      await page.getByRole('button', { name: 'Start leaderboard game' }).click()
    }
    await page.getByRole('timer', { name: 'Leaderboard elapsed time' }).waitFor()
    assert.ok(await page.getByRole('button', { name: 'Hint', exact: true }).isEnabled())
    assert.ok(await page.locator('.timer .crown-icon').isVisible())
    return page.evaluate(() => JSON.parse(localStorage.getItem('queens.session.v1')))
  }
  async function solve(page, game) {
    await placeQueens(page, game)
    const dialog = page.getByRole('dialog', { name: 'Leaderboard', exact: true })
    await dialog.locator('.your-entry').waitFor()
    return dialog
  }
  const preferred = await player(320, 600)
  const mode = chooser(preferred)
  const preference = mode.getByRole('checkbox', { name: 'Always play leaderboard games first', exact: true })
  assert.deepEqual(await mode.locator('.mode-option b').allTextContents(), ['Standard', 'Leaderboard'])
  assert.equal(await preference.isChecked(), false)
  await preference.check()
  await mode.getByRole('button', { name: /^Standard\b/ }).click()
  const settings = await openSettings(preferred)
  assert.ok(await settingsPreference(settings).isChecked())
  await settings.getByRole('button', { name: 'Done' }).click()
  await newBoard(preferred)
  await preferred.getByLabel('Public name').fill('Leaderboard first')
  await preferred.getByRole('button', { name: 'Start leaderboard game' }).click()
  const rankedTimer = preferred.getByRole('timer', { name: 'Leaderboard elapsed time' })
  await rankedTimer.waitFor()
  const preferredAttempt = (await session(preferred)).ranked
  await preferred.reload()
  await preferred.getByRole('button', { name: 'Not now' }).click()
  await rankedTimer.waitFor()
  assert.deepEqual((await session(preferred)).ranked, preferredAttempt)
  await leaveRanked(preferred)
  await preferred.getByText(/Ranked queue caught up/).waitFor()
  assert.equal(await mode.count(), 0)
  assert.ok(await settingsPreference(await openSettings(preferred)).isChecked())
  await settings.getByRole('button', { name: 'Done' }).click()

  const alice = await player(390, 844)
  const bob = await player(568, 320)
  const gameA = await start(alice, 'Ruby')
  await alice.reload()
  await alice.getByRole('button', { name: 'Not now' }).click()
  const gameB = await start(bob, 'Violet')
  assert.equal(preferredAttempt.board, gameA.ranked.board)
  assert.equal(gameA.ranked.board, gameB.ranked.board)
  assert.equal(gameA.seed, gameB.seed)
  await alice.locator('[data-index="0"]').click()
  for (const [action, title] of [['Hint', 'Use a hint?'], ['Reset', 'Reset this board?']]) {
    const trigger = alice.getByRole('button', { name: action, exact: true })
    await trigger.click()
    const warning = alice.getByRole('dialog', { name: title, exact: true })
    await warning.getByText(/Your time won’t be recorded on the leaderboard/i).waitFor()
    const cancel = warning.getByRole('button', { name: 'Cancel' })
    assert.ok(await cancel.evaluate(button => button === document.activeElement))
    if (action === 'Hint') await cancel.click()
    else await alice.keyboard.press('Escape')
    await warning.waitFor({ state: 'hidden' })
    assert.ok(await trigger.evaluate(button => button === document.activeElement))
    const active = await session(alice)
    assert.equal(active.rankedForfeit, undefined)
    assert.equal(active.marks[0], 'x')
    assert.equal(await alice.locator('[data-hinted="true"]').count(), 0)
  }
  await alice.getByRole('button', { name: 'Undo', exact: true }).click()
  const firstScores = await solve(alice, gameA)
  assert.match(await firstScores.innerText(), /Ruby \(you\)/)
  const standingsTable = firstScores.getByRole('table', { name: 'Standings for board ' + gameA.ranked.board })
  await standingsTable.getByRole('rowheader', { name: /Ruby \(you\)/ }).waitFor()
  assert.equal(await standingsTable.getByRole('columnheader').count(), 3)
  await firstScores.getByRole('button', { name: 'History', exact: true }).click()
  const firstHistory = alice.getByRole('dialog', { name: 'Leaderboard history', exact: true })
  await firstHistory.getByRole('button', { name: /#1 of 1/ }).waitFor()
  assert.ok(await firstHistory.getByRole('heading').locator('.crown-icon').isVisible())
  assert.ok(await firstHistory.getByRole('list').locator('time[datetime]').isVisible())
  assert.equal(await firstHistory.getByRole('button', { name: 'Done', exact: true }).count(), 0)
  await firstHistory.getByRole('button', { name: 'Close history', exact: true }).click()
  await firstHistory.waitFor({ state: 'hidden' })
  const submitted = () => calls.filter(call => call.page === alice && call.path === 'finish').length
  assert.equal(submitted(), 1)
  await alice.getByRole('button', { name: 'View leaderboard scores' }).click()
  await firstScores.locator('.your-entry').waitFor()
  assert.equal(submitted(), 1, 'viewing a verified score only reads the standings')
  await firstScores.getByRole('button', { name: 'Close leaderboard' }).click()
  const secondScores = await solve(bob, gameB)
  assert.match(await secondScores.innerText(), /Ruby/)
  assert.match(await secondScores.innerText(), /Violet \(you\)/)
  assert.ok(await secondScores.evaluate(dialog => dialog.scrollWidth === dialog.clientWidth))
  await secondScores.getByRole('button', { name: 'Next board', exact: true }).click()
  await bob.getByText(/Ranked queue caught up/).waitFor()
  // Populate a second page in this disposable database using valid starter-board solves.
  const puzzle = generatePuzzle(gameA.seed)
  for (let i = 0; i < 24; i++) {
    const headers = { Authorization: 'Bearer ' + randomBytes(32).toString('hex') }
    const post = (path, data) => alice.request.post(new URL('api/leaderboard/' + path, base).href, { headers, data: { version: 1, ...data } })
    const attempt = await (await post('start', { requestId: randomBytes(32).toString('hex'), name: 'Test player ' + i })).json()
    assert.equal(attempt.board, gameA.ranked.board)
    assert.ok((await post('finish', { ...attempt, regions: puzzle.regions, queens: puzzle.solution, elapsedMs: 1 })).ok())
  }
  await alice.getByRole('button', { name: 'View leaderboard' }).click()
  const pages = alice.getByRole('navigation', { name: 'Standings pages' })
  await pages.getByRole('button', { name: 'Next page', exact: true }).click()
  await alice.locator('.scores-dialog tbody tr').nth(2).waitFor({ state: 'detached' })
  await alice.waitForFunction(() => document.querySelector('.score-pages[aria-busy="false"]')?.textContent.includes('2 / 2'))
  assert.ok(await alice.locator('.scores-dialog tbody tr').count() <= 2, 'the last page contains rank 26 and, if needed, the pinned player')
  assert.match(await alice.locator('.your-entry').innerText(), /Ruby/)
  assert.ok(await pages.getByRole('button', { name: 'Next page', exact: true }).isDisabled())
  await alice.getByRole('dialog', { name: 'Leaderboard', exact: true }).getByRole('button', { name: 'Close leaderboard', exact: true }).click()
  // Browsers that installed the previous version can still have a future deadline.
  await alice.evaluate(() => localStorage.setItem('queens.leaderboard.nextCheck', String(Date.now() + 3600000)))
  const queueCalls = () => calls.filter(call => call.page === alice && call.path === 'available').length
  const beforeCaughtUp = queueCalls()
  await newBoard(alice)
  await alice.getByText(/Ranked queue caught up/).waitFor()
  assert.equal(queueCalls(), beforeCaughtUp + 1)
  const otherTab = await alice.context().newPage()
  const tabQueueCalls = []
  otherTab.on('request', req => { if (/\/(available|start)$/.test(req.url())) tabQueueCalls.push(new URL(req.url()).pathname.split('/').pop()) })
  await otherTab.goto(base)
  await otherTab.getByRole('button', { name: 'Not now' }).click()
  await newBoard(otherTab)
  await otherTab.getByText(/Ranked queue caught up/).waitFor()
  assert.deepEqual(tabQueueCalls, ['available'])
  assert.equal(queueCalls(), beforeCaughtUp + 1, 'the other tab owns its queue check')
  await otherTab.close()
  await alice.bringToFront()
  // Headless tabs can stay visible simultaneously. Resume the board the other tab saved.
  await alice.reload()
  await alice.getByRole('dialog', { name: 'Install Queens' }).getByRole('button', { name: 'Not now' }).click()
  const promotionCalls = () => calls.filter(call => call.page === alice && call.path === 'publish').length
  const beforeOpening = promotionCalls()
  await placeQueens(alice, await session(alice))
  const opening = alice.getByRole('dialog', { name: 'Leaderboard', exact: true })
  await opening.getByText('Opening time', { exact: true }).waitFor()
  assert.equal(await alice.getByRole('dialog', { name: 'Promote this board?' }).count(), 0)
  assert.equal(promotionCalls(), beforeOpening + 1)
  assert.match(await alice.locator('.your-rank').innerText(), /#1 of 1/)
  const firstPromoted = (await session(alice)).promoted
  await opening.getByRole('button', { name: 'Next board', exact: true }).click()
  await alice.getByText(/Ranked queue caught up/).waitFor()
  const secondPromoted = await publishEarly(alice)
  assert.ok(secondPromoted > firstPromoted)
  await alice.reload()
  await alice.getByRole('button', { name: 'Not now' }).click()
  await newBoard(alice)
  await alice.getByText(/Ranked queue caught up/).waitFor()

  await newBoard(bob)
  const next = await start(bob)
  assert.equal(next.ranked.board, firstPromoted)
  const rankedScores = await solve(bob, next)
  assert.match(await rankedScores.innerText(), /Opening time/)
  assert.match(await rankedScores.locator('.your-rank').innerText(), /of 2/)
  await rankedScores.getByRole('button', { name: 'Close leaderboard', exact: true }).click()
  await bob.getByRole('navigation', { name: 'Game controls' }).getByRole('button', { name: 'Leaderboard history' }).click()
  const bobHistory = bob.getByRole('dialog', { name: 'Leaderboard history' })
  await bobHistory.getByText(/Promoted by Ruby/).waitFor()
  await bobHistory.getByRole('button', { name: 'Close history', exact: true }).click()
  await alice.getByRole('navigation', { name: 'Game controls' }).getByRole('button', { name: 'Leaderboard history' }).click()
  const history = alice.getByRole('dialog', { name: 'Leaderboard history' })
  assert.equal(await history.getByLabel('Sort by').inputValue(), 'newest')
  await history.getByLabel('Show', { exact: true }).selectOption('unscored')
  await history.getByRole('button', { name: /No personal time/ }).waitFor()
  await history.getByText(/Promoted by you/).waitFor()
  assert.equal(await history.getByRole('button', { name: /#\d of/ }).count(), 0)
  await history.getByLabel('Show', { exact: true }).selectOption('promoted')
  for (const sort of ['shortest', 'longest']) {
    await history.getByLabel('Sort by').selectOption(sort)
    assert.match(await history.locator('li').first().innerText(), /#\d of 2/)
  }
  await history.getByLabel('Sort by').selectOption('oldest')
  const promotedWithTime = history.getByRole('button', { name: /#\d of 2/ })
  assert.match(await history.locator('li').first().innerText(), /#\d of 2/)
  await promotedWithTime.click()
  const updated = alice.getByRole('dialog', { name: 'Leaderboard', exact: true })
  const closeLeaderboard = updated.getByRole('button', { name: 'Close leaderboard', exact: true })
  await updated.getByRole('heading', { name: 'Leaderboard', exact: true }).waitFor()
  assert.match(await updated.locator('.your-rank').innerText(), /of 2/)
  assert.match(await updated.innerText(), /Violet/)
  const scoresBeforeReplay = await updated.locator('table').innerText()
  const activeGame = await session(alice)
  const [replay] = await Promise.all([alice.waitForEvent('popup'), updated.getByRole('link', { name: /Replay board/ }).click()])
  const replayPosts = []
  replay.on('request', request => { if (request.method() === 'POST') replayPosts.push(request.url()) })
  await replay.getByRole('heading', { name: 'Practice replay' }).waitFor()
  assert.equal(new URL(replay.url()).searchParams.get('replay'), String(next.seed))
  await replay.getByRole('button', { name: 'Hint', exact: true }).click()
  await placeQueens(replay, next)
  await replay.getByRole('heading', { name: 'Court complete!' }).waitFor()
  assert.deepEqual(replayPosts, [])
  await replay.close()
  await alice.bringToFront()
  const activeAfterReplay = await session(alice)
  assert.equal(activeAfterReplay.seed, activeGame.seed)
  assert.deepEqual(activeAfterReplay.marks, activeGame.marks)
  await updated.getByRole('button', { name: 'Back', exact: true }).click()
  await promotedWithTime.click()
  assert.equal(await updated.locator('table').innerText(), scoresBeforeReplay)
  await closeLeaderboard.click()
  await history.getByRole('button', { name: 'Close history', exact: true }).click()
  await newBoard(bob)
  assert.equal((await start(bob)).ranked.board, secondPromoted)
  // The next new game can play another browser's promotion immediately.
  await newBoard(bob)
  await bob.getByRole('dialog').getByRole('button', { name: 'New board' }).click()
  await bob.getByText(/Ranked queue caught up/).waitFor()
  const fromBob = await publishEarly(bob)
  const beforePromotionCheck = queueCalls()
  await newBoard(alice)
  const newcomer = await start(alice)
  assert.equal(newcomer.ranked.board, fromBob, 'own promotions are skipped')
  assert.equal(queueCalls(), beforePromotionCheck + 1)

  const preferredCalls = () => calls.filter(call => call.page === preferred).map(call => call.path)
  const beforeAutoStart = preferredCalls().length
  await newBoard(preferred)
  await rankedTimer.waitFor()
  assert.equal((await session(preferred)).ranked.board, firstPromoted)
  assert.deepEqual(preferredCalls().slice(beforeAutoStart), ['start'])
  await settingsPreference(await openSettings(preferred)).uncheck()
  await settings.getByRole('button', { name: 'Done' }).click()
  await leaveRanked(preferred)
  await mode.getByRole('button', { name: /^Leaderboard\b/ }).waitFor()
  assert.equal(await preference.isChecked(), false)

  for (const [action, button, reason] of [['Hint', 'Use hint', 'used a hint'], ['Reset', 'Reset', 'reset the board']]) {
    const practice = await player(360, 640)
    const game = await start(practice, 'Practice ' + action)
    await practice.locator('[data-index="0"]').click()
    await practice.getByRole('button', { name: action, exact: true }).click()
    await practice.getByRole('dialog').getByRole('button', { name: button, exact: true }).click()
    await practice.getByRole('timer', { name: 'Elapsed time', exact: true }).waitFor()
    if (action === 'Hint') await practice.locator('[data-hinted="true"]').waitFor()
    const forfeited = await session(practice)
    assert.deepEqual(forfeited.ranked, game.ranked)
    assert.equal(forfeited.rankedForfeit, action.toLowerCase())
    assert.equal(forfeited.marks[0], action === 'Hint' ? 'x' : 'empty')

    await practice.reload()
    await practice.getByRole('button', { name: 'Not now' }).click()
    if (action === 'Hint') await practice.getByRole('button', { name: 'Undo', exact: true }).click()
    await placeQueens(practice, game)
    const standings = practice.getByRole('dialog', { name: 'Leaderboard', exact: true })
    await standings.getByText(`Your time wasn’t posted because you ${reason}.`, { exact: true }).waitFor()
    await standings.getByRole('table').waitFor()
    assert.equal(await standings.getByText('Practice ' + action).count(), 0)
    assert.equal(calls.filter(call => call.page === practice && call.path === 'finish').length, 0)
    await standings.getByRole('button', { name: 'Next board', exact: true }).click()
    await standings.waitFor({ state: 'hidden' })
    await chooser(practice).waitFor()
  }
  assert.deepEqual(errors, [])
})

test('mobile Standard wins promote automatically and support naming, retry, hints, resets and older saves', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--disable-dev-shm-usage'] })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 360, height: 640 } })
  page.setDefaultTimeout(10000)
  await page.goto(process.env.QUEENS_URL || 'http://localhost:8085/')
  await page.getByRole('button', { name: 'Not now' }).click()
  const choose = () => page.getByRole('button', { name: /^Standard\b/ }).click()
  await choose()
  async function nextBoard() {
    await page.getByRole('button', { name: 'New board', exact: true }).click()
    await choose()
  }
  // Use a newly generated board, so the shared introductory seed is immaterial.
  await nextBoard()
  await placeQueens(page, await session(page))
  const prompt = page.getByRole('dialog', { name: 'Promote this board?' })
  const scores = page.getByRole('dialog', { name: 'Leaderboard', exact: true })
  await scores.getByLabel('Public name').fill('Sage')
  assert.equal(await prompt.count(), 0)
  assert.ok((await session(page)).promoted, 'the board is published before a name is entered')
  const postTime = scores.getByRole('button', { name: 'Post time', exact: true })
  const bounds = await postTime.boundingBox()
  assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 640)
  await page.route('**/api/leaderboard/publish', route => route.abort(), { times: 1 })
  await postTime.click()
  await scores.getByRole('alert').waitFor()
  await scores.getByRole('button', { name: 'Try again', exact: true }).click()
  await scores.getByText('Opening time', { exact: true }).waitFor()
  await scores.getByRole('heading', { name: 'Leaderboard', exact: true }).waitFor()
  await scores.getByText('Opening time posted.', { exact: true }).waitFor()
  // A narrow rank column must still allow the header and rank to fit on one line.
  assert.ok(await scores.locator('tr > :first-child').evaluateAll(cells => cells.length > 1 && cells.every(cell => {
    const text = document.createRange()
    text.selectNodeContents(cell)
    return new Set(Array.from(text.getClientRects(), rect => rect.top)).size === 1
  })))
  assert.match(await scores.innerText(), /Sage \(you\)/)
  const captured = Math.round((await session(page)).elapsedMs)
  assert.equal(await scores.locator('.your-entry td').last().innerText(),
    Math.floor(captured / 60000) + ':' + String(Math.floor(captured / 1000) % 60).padStart(2,'0') + '.' + String(captured % 1000).padStart(3,'0'))
  const challengeButton = scores.getByRole('button', { name: 'Challenge', exact: true })
  const historyButton = scores.getByRole('button', { name: 'History', exact: true })
  const nextButton = scores.getByRole('button', { name: 'Next board', exact: true })
  assert.ok(await scores.getByRole('heading', { name: 'Leaderboard' }).locator('.crown-icon').isVisible())
  for (const width of [320, 425, 360]) {
    await page.setViewportSize({ width, height: 640 })
    const [challengeBounds, historyBounds, nextBounds] = await Promise.all([challengeButton, historyButton, nextButton].map(button => button.boundingBox()))
    assert.equal(challengeBounds.y, historyBounds.y)
    assert.equal(historyBounds.y, nextBounds.y)
    assert.ok(challengeBounds.x < historyBounds.x && historyBounds.x < nextBounds.x)
  }
  const background = button => button.evaluate(element => getComputedStyle(element).backgroundColor)
  assert.equal(await background(challengeButton), await background(historyButton))
  assert.notEqual(await background(nextButton), await background(historyButton))
  const standingsState = await page.evaluate(() => JSON.stringify(window.history.state))
  const standingsUrl = page.url()
  assert.equal(await scores.getByRole('textbox').count(), 0)
  await challengeButton.click()
  const challenge = page.getByRole('dialog', { name: 'Challenge a friend' })
  await challenge.getByRole('img', { name: /QR code/ }).evaluate(image => image.decode())
  assert.equal(await challenge.getByRole('textbox').count(), 0)
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true })
    Object.defineProperty(navigator, 'share', { configurable: true, value: async data => {
      window.queensSharedChallenge = data.url
    } })
  })
  await challenge.getByRole('button', { name: 'Share', exact: true }).click()
  const link = await page.evaluate(() => window.queensSharedChallenge)
  assert.equal(new URL(link).hash, '#leaderboard=' + (await session(page)).promoted)
  await page.evaluate(() => Object.defineProperty(navigator, 'share', { configurable: true, value: undefined }))
  await challenge.getByRole('button', { name: 'Share', exact: true }).click()
  await challenge.getByText('Use Copy link to send this challenge.').waitFor()
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }))
  await challenge.getByRole('button', { name: 'Copy link' }).click()
  await challenge.getByText(/copy the selected link/).waitFor()
  assert.equal(await challenge.getByRole('textbox').evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd)), link)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.evaluate(() => delete navigator.clipboard)
  await challenge.getByRole('button', { name: 'Copy link' }).click()
  await challenge.getByText('Link copied.').waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), link)
  await challenge.getByRole('button', { name: 'Close challenge', exact: true }).click()
  await challenge.waitFor({ state: 'hidden' })
  await page.waitForFunction(state => JSON.stringify(window.history.state) === state, standingsState)
  assert.ok(await challengeButton.evaluate(button => document.activeElement === button))

  await challengeButton.click()
  await challenge.waitFor()
  await page.evaluate(() => window.history.back())
  await challenge.waitFor({ state: 'hidden' })
  assert.ok(await scores.isVisible())
  assert.equal(page.url(), standingsUrl)
  assert.ok(await challengeButton.evaluate(button => document.activeElement === button))

  await page.evaluate(() => window.history.forward())
  await challenge.waitFor()
  await page.keyboard.press('Escape')
  await challenge.waitFor({ state: 'hidden' })
  await page.waitForFunction(state => JSON.stringify(window.history.state) === state, standingsState)
  const guest = await browser.newPage()
  guest.setDefaultTimeout(10000)
  const requests = []
  guest.on('request', request => {
    if (request.url().includes('/api/leaderboard/')) requests.push([request.method(), request.headers().authorization])
  })
  await guest.goto(link)
  const shared = guest.getByRole('dialog', { name: 'Leaderboard', exact: true })
  await shared.getByRole('row').filter({ hasText: 'Sage' }).waitFor()
  assert.deepEqual(requests, [['GET', undefined]])
  await shared.getByRole('button', { name: 'Back', exact: true }).click()
  // The native dialog's close event clears the shared URL after the click.
  await guest.waitForURL(url => url.hash === '')
  assert.equal(new URL(guest.url()).hash, '')
  await guest.getByRole('dialog', { name: 'Install Queens' }).getByRole('button', { name: 'Not now' }).click()
  await guest.evaluate(() => { location.hash = 'leaderboard=9007199254740991' })
  await shared.getByText('This board could not be found.').waitFor()
  assert.equal(await shared.getByRole('button', { name: 'Challenge', exact: true }).count(), 0)
  await guest.close()
  await nextButton.click()
  await choose()
  assert.equal(await page.getByRole('region', { name: 'Your court' }).getByRole('button').count(), 0)
  await publishEarly(page)
  await placeQueens(page, await session(page))
  await scores.getByText('Opening time', { exact: true }).waitFor()
  await scores.getByRole('button', { name: 'Close leaderboard', exact: true }).click()
  const reasons = { hint: 'you used a hint', reset: 'you reset the board', replay: 'this was a replay',
    legacy: 'this save has no record of a first run without hints' }
  for (const caseName of Object.keys(reasons)) {
    await nextBoard()
    if (caseName === 'hint') await page.getByRole('button', { name: 'Hint', exact: true }).click()
    if (caseName === 'reset') {
      await page.locator('[data-index="0"]').click()
      await page.getByRole('button', { name: 'Reset', exact: true }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Reset', exact: true }).click()
      // Wait for the confirmed reset to take effect before reloading the save.
      await page.locator('[data-index="0"][data-mark="empty"]').waitFor()
    }
    const game = await session(page)
    if (caseName === 'reset') assert.equal(game.openingSkipped, 'reset')
    if (caseName === 'legacy') {
      await page.evaluate(solution => {
        const key = 'queens.session.v1'
        const game = JSON.parse(localStorage.getItem(key))
        delete game.standardRun
        game.marks = game.marks.map((_, cell) => solution.includes(cell) ? 'queen' : 'empty')
        game.finished = true
        game.elapsedMs = 42000
        localStorage.setItem(key, JSON.stringify(game))
      }, generatePuzzle(game.seed).solution)
      await page.reload()
      const install = page.getByRole('dialog', { name: 'Install Queens' })
      await scores.or(install).first().waitFor()
      if (await install.isVisible()) await install.getByRole('button', { name: 'Not now' }).click()
    } else {
      await page.reload()
      await page.getByRole('button', { name: 'Not now' }).click()
      if (caseName === 'hint' || caseName === 'replay') {
        await page.route('**/api/leaderboard/publish', route => route.abort(), { times: 1 })
      }
      await placeQueens(page, game)
      if (caseName === 'hint') await page.getByRole('button', { name: 'Retry leaderboard promotion' }).click()
      if (caseName === 'replay') {
        await scores.getByRole('alert').waitFor()
        await scores.getByRole('button', { name: 'Close leaderboard', exact: true }).click()
        await scores.waitFor({ state: 'hidden' })
        await page.getByRole('button', { name: 'Undo' }).click()
        const last = generatePuzzle(game.seed).solution.at(-1)
        await page.locator('[data-index="' + last + '"]').click()
      }
    }
    await scores.getByText('Your time wasn’t posted because ' + reasons[caseName] + '.', { exact: false }).waitFor()
    assert.equal(await prompt.count(), 0)
    assert.equal(await scores.getByLabel('Public name').count(), 0)
    assert.ok((await session(page)).promoted)
    await scores.getByRole('button', { name: 'Challenge', exact: true }).waitFor()
    await scores.getByRole('button', { name: 'Close leaderboard', exact: true }).click()
  }
})
