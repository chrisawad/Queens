import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { chromium, devices } from 'playwright-core'

const base = new URL(process.env.QUEENS_URL || 'http://localhost:8085/').href
const publicShareUrl = 'https://queens.chrisawad.com/'
const executablePath = process.env.CHROMIUM_PATH || [
  '/usr/bin/chromium',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync)
const launchOptions = { executablePath, args: ['--disable-dev-shm-usage'] }
const cells = '[data-index][data-region][data-mark]'
let browser

before(async () => { browser = await chromium.launch(launchOptions) })
after(async () => { await browser?.close() })

function button(page, name) {
  return page.getByRole('button', { name, exact: true })
}

function cell(page, index) {
  return page.locator(`${cells}[data-index="${index}"]`)
}

async function ready(page) {
  await page.waitForFunction(selector => document.querySelectorAll(selector).length === 49, cells)
}

async function expectNoInstall(page) {
  await ready(page)
  assert.equal(await page.getByRole('dialog', { name: /install/i }).isVisible(), false)
}

async function dismissInstall(page) {
  await button(page.getByRole('dialog', { name: /install/i }), 'Not now').click()
}

async function openGame(t, options = {}, url = base) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options })
  context.setDefaultTimeout(12000)
  t.after(() => context.close())
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  t.after(() => assert.deepEqual(errors, []))
  await page.goto(url)
  await ready(page)
  await expectNoInstall(page)
  if (options.viewport?.width === 390) {
    await button(page, 'Install Queens').click()
    await page.getByRole('dialog', { name: 'Install Queens' }).waitFor()
    await screenshot(page, 'phone-install')
    await dismissInstall(page)
  }
  await page.getByRole('button', { name: /^Standard\b/ }).click()
  return { page, context }
}

async function regions(page) {
  return page.locator(cells).evaluateAll(nodes => nodes
    .toSorted((a, b) => Number(a.dataset.index) - Number(b.dataset.index))
    .map(node => node.dataset.region))
}

// Solve only the region layout a player sees. Count all solutions so a correct-looking win
// on an ambiguous puzzle cannot pass this test.
function solve(layout) {
  const solutions = []
  const usedColumns = new Set()
  const usedRegions = new Set()
  const chosen = []
  function search(row) {
    if (row === 7) {
      solutions.push([...chosen])
      return
    }
    for (let col = 0; col < 7; col++) {
      const index = row * 7 + col
      const region = layout[index]
      if (usedColumns.has(col) || usedRegions.has(region)) continue
      if (row && Math.abs(col - chosen[row - 1] % 7) <= 1) continue
      chosen.push(index)
      usedColumns.add(col)
      usedRegions.add(region)
      search(row + 1)
      chosen.pop()
      usedColumns.delete(col)
      usedRegions.delete(region)
    }
  }
  search(0)
  assert.equal(solutions.length, 1, 'the rendered board has exactly one solution')
  return solutions[0]
}

async function screenshot(page, filename) {
  if (!process.env.QUEENS_SCREENSHOTS) return
  await mkdir(process.env.QUEENS_SCREENSHOTS, { recursive: true })
  await page.screenshot({ path: path.join(process.env.QUEENS_SCREENSHOTS, filename + '.png') })
}

async function waitMark(page, index, mark) {
  await cell(page, index).and(page.locator(`[data-mark="${mark}"]`)).waitFor()
}

async function doubleMark(page, index) {
  await cell(page, index).click()
  await cell(page, index).click()
  await waitMark(page, index, 'queen')
}

async function elapsedSeconds(page) {
  const text = await page.getByRole('timer').innerText()
  const match = /^(\d+):(\d{2})$/.exec(text.trim())
  assert.ok(match, 'timer uses minutes and seconds')
  return Number(match[1]) * 60 + Number(match[2])
}

test('mouse and keyboard cycle marks, undo, and reach the rules', async t => {
  const { page } = await openGame(t)
  await screenshot(page, 'desktop')
  const help = button(page, 'How to play')
  await help.click()
  const rules = page.getByRole('dialog')
  await rules.waitFor()
  assert.match(await rules.innerText(), /row/i)
  assert.match(await rules.innerText(), /column/i)
  assert.match(await rules.innerText(), /region/i)
  await page.keyboard.press('Escape')
  await rules.waitFor({ state: 'hidden' })

  await cell(page, 0).click()
  await waitMark(page, 0, 'x')
  await page.keyboard.press('Enter')
  await waitMark(page, 0, 'queen')
  await page.keyboard.press('Space')
  await waitMark(page, 0, 'empty')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Space')
  await waitMark(page, 8, 'x')
  await button(page, 'Undo').click()
  await waitMark(page, 8, 'empty')
  await button(page, 'Undo').click()
  await waitMark(page, 0, 'queen')
})

async function cellCenter(page, index) {
  const box = await cell(page, index).boundingBox()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

test('a mouse drag crosses empty squares once and Undo restores the stroke after reload', async t => {
  const { page } = await openGame(t)
  await doubleMark(page, 2)
  await cell(page, 4).click()
  const first = await cellCenter(page, 0)
  const last = await cellCenter(page, 6)
  await page.mouse.move(first.x, first.y)
  await page.mouse.down()
  await page.mouse.move(last.x, last.y)
  await waitMark(page, 5, 'x') // The marks are visible before release.
  await page.mouse.move(first.x, first.y)
  await page.mouse.up()

  const row = page.locator('.board-grid [role="row"]').first().locator('.cell')
  assert.deepEqual(await row.evaluateAll(nodes => nodes.map(node => node.dataset.mark)),
    ['x', 'x', 'queen', 'x', 'x', 'x', 'x'])
  await page.reload()
  await expectNoInstall(page)
  await button(page, 'Undo').click()
  assert.deepEqual(await row.evaluateAll(nodes => nodes.map(node => node.dataset.mark)),
    ['empty', 'empty', 'queen', 'empty', 'x', 'empty', 'empty'])
  await cell(page, 0).click()
  await waitMark(page, 0, 'x')
})

test('touch drags can turn, cancel, and finish outside without scrolling the page', async t => {
  const { page, context } = await openGame(t, { ...devices['Pixel 7'] })
  await cell(page, 0).scrollIntoViewIfNeeded()
  const client = await context.newCDPSession(page)
  const touch = (type, point) => client.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] })
  const first = await cellCenter(page, 0)
  const corner = await cellCenter(page, 2)
  const lower = await cellCenter(page, 16)
  await touch('touchStart', first)
  await touch('touchMove', corner)
  await waitMark(page, 1, 'x')
  await touch('touchCancel')
  await waitMark(page, 1, 'empty')
  assert.ok(await button(page, 'Undo').isDisabled())

  const scrollY = await page.evaluate(() => window.scrollY)
  await touch('touchStart', first)
  await touch('touchMove', corner)
  await touch('touchMove', lower)
  await touch('touchMove', { x: 1, y: lower.y })
  await touch('touchEnd')
  assert.equal(await page.evaluate(() => window.scrollY), scrollY)
  const crossed = page.locator('[data-mark="x"]')
  assert.deepEqual(await crossed.evaluateAll(nodes => nodes.map(node => Number(node.dataset.index))), [0, 1, 2, 9, 14, 15, 16])
  await button(page, 'Undo').tap()
  await waitMark(page, 0, 'empty')
  assert.equal(await crossed.count(), 0)
  await cell(page, 9).tap()
  await waitMark(page, 9, 'x')
})

test('row, column, region and touching queens show conflicts while longer diagonals remain legal', async t => {
  const { page } = await openGame(t)
  const layout = await regions(page)
  const cases = [
    ['same row', (r, c, same) => r === 0 && c > 1 && !same, true],
    ['same column', (r, c, same) => c === 0 && r > 1 && !same, true],
    ['same region', (r, c, same) => r > 0 && c > 0 && (r > 1 || c > 1) && same, true],
    ['touching corners', (r, c, same) => r === 1 && c === 1 && !same, true],
    ['long diagonal', (r, c, same) => r >= 2 && r === c && !same, false],
  ]
  for (const [name, matches, invalid] of cases) {
    let pair
    for (let a = 0; a < 49 && !pair; a++) {
      for (let b = a + 1; b < 49; b++) {
        const r = Math.floor(b / 7) - Math.floor(a / 7)
        const c = Math.abs(b % 7 - a % 7)
        if (matches(r, c, layout[a] === layout[b])) { pair = [a, b]; break }
      }
    }
    assert.ok(pair, name)
    for (const index of pair) await doubleMark(page, index)
    for (const index of pair) {
      assert.equal((await cell(page, index).getAttribute('aria-invalid')) === 'true', invalid, name)
    }
    for (const index of pair) await cell(page, index).click()
  }
})

test('paired rows show the evidence and keep outstanding exclusions visible through taps', async t => {
  const { page } = await openGame(t, { viewport: { width: 412, height: 860 } })
  await page.evaluate(() => {
    const rows = ['.....x.', '.x...x.', '.xx.xxx', 'xxxxxQx', '....xxx', '.xx.xxx', '.....xx']
    const marks = Array.from(rows.join(''), c => c === 'Q' ? 'queen' : c === 'x' ? 'x' : 'empty')
    localStorage.setItem('queens.session.v1', JSON.stringify({
      seed: 1472222626, number: 2440, marks, history: [], elapsedMs: 92000, finished: false,
    }))
  })
  await page.reload()
  await button(page, 'Hint').click()
  assert.match(await page.locator('.hint-note').innerText(), /Rows 3 and 6 can only use columns 1 and 4/)
  const sources = page.locator('[data-hint-source="true"]')
  const targets = page.locator('[data-hint-action="exclude"]')
  assert.equal(await sources.count(), 4)
  assert.equal(await targets.count(), 8)
  assert.equal(await page.locator('[data-mark="queen"]').count(), 1)
  await screenshot(page, 'paired-columns-hint')
  for (let left = 8; left; left--) {
    await targets.first().click()
    await page.waitForFunction(n => document.querySelectorAll('[data-hint-action="exclude"]').length === n, left - 1)
  }
  assert.equal(await sources.count(), 0)
  assert.equal(await page.locator('.hint-note').count(), 0)
})

test('a three-region hint leaves the short landscape board and all controls in view', async t => {
  const { page } = await openGame(t, { viewport: { width: 568, height: 320 } })
  await page.evaluate(() => localStorage.setItem('queens.session.v1', JSON.stringify({
    seed: 7, number: 7, marks: Array(49).fill('empty'), history: [], elapsedMs: 0, finished: false,
  })))
  await page.reload()
  await button(page, 'Hint').click()
  await page.getByText(/Lilac, Rose and Marigold regions/).waitFor()
  await page.evaluate(() => document.fonts.ready)
  await assertStatusAboveActions(page)
  for (const name of ['Undo', 'Hint', 'Reset']) await screenTarget(button(page, name), 568, 320)
  assert.equal(await page.evaluate(() => document.body.scrollHeight), 320)
})

test('a wrong queen explains every branch without changing any marks', async t => {
  const { page } = await openGame(t)
  await page.evaluate(() => {
    const marks = Array(49).fill('empty')
    marks[2] = 'queen'
    localStorage.setItem('queens.session.v1', JSON.stringify({
      seed: 3, number: 3, marks, history: [], elapsedMs: 1000, finished: false,
    }))
  })
  await page.reload()
  await button(page, 'Hint').click()
  await button(page, 'See steps').click()
  const dialog = page.getByRole('dialog', { name: 'Why this square?' })
  await dialog.waitFor()
  assert.match(await dialog.innerText(), /row 1, column 3/)
  const trials = dialog.locator('details')
  assert.equal(await trials.count(), 2)
  for (const trial of await trials.all()) {
    await trial.locator('summary').click()
    await trial.locator('.hint-blocked').waitFor()
  }
  await button(dialog, 'Back to board').click()
  await waitMark(page, 2, 'queen')
  assert.equal(await page.locator('[data-hint-action="remove"]').count(), 1)
})

test('hints preserve marks, reset preserves the board, and replacing a game requires confirmation', async t => {
  const { page } = await openGame(t)
  const original = await regions(page)
  const solution = solve(original)
  await button(page, 'Hint').click()
  const suggested = page.locator(`${cells}[data-hinted="true"]`)
  assert.ok(solution.includes(Number(await suggested.getAttribute('data-index'))), 'fresh hints point to a legal queen')
  assert.equal(await page.locator(`${cells}[data-mark="empty"]`).count(), 49)
  await cell(page, solution[0]).click()
  await button(page, 'Hint').click()
  await cell(page, solution[0]).and(page.locator('[data-hinted="true"]')).waitFor()
  await waitMark(page, solution[0], 'x')
  await button(page, 'Undo').click()
  const wrong = original.findIndex((_, i) => !solution.includes(i))
  await doubleMark(page, wrong)
  await button(page, 'Hint').click()
  await cell(page, wrong).and(page.locator('[data-hinted="true"]')).waitFor()
  await waitMark(page, wrong, 'queen')
  assert.equal(await page.locator(`${cells}[data-mark="queen"]`).count(), 1)
  await button(page, 'Reset').click()
  await waitMark(page, wrong, 'empty')
  assert.equal(await page.getByRole('dialog').count(), 0)
  assert.equal(await suggested.count(), 0)
  assert.ok(await button(page, 'Undo').isDisabled())
  assert.ok(await button(page, 'Reset').isDisabled())
  assert.deepEqual(await regions(page), original)
  assert.equal(await page.locator(`${cells}[data-mark="empty"]`).count(), 49)

  await cell(page, 0).click()
  await button(page, 'New board').click()
  const replace = page.getByRole('dialog', { name: 'Start a new board?' })
  await button(replace, 'Cancel').click()
  assert.deepEqual(await regions(page), original)
  await waitMark(page, 0, 'x')
  await button(page, 'New board').click()
  await button(replace, 'New board').click()
  await page.getByRole('button', { name: /^Standard\b/ }).click()
  await page.getByRole('heading', { name: 'Board 002' }).waitFor()
  const next = await regions(page)
  assert.notDeepEqual(next, original)
  solve(next)
  assert.equal(await page.locator(`${cells}[data-mark="empty"]`).count(), 49)
})

test('the timer keeps fractional seconds through a move and reset, and a new replay starts at zero', async t => {
  const page = await browser.newPage()
  t.after(() => page.close())
  const start = new Date('2026-01-01T12:00:00Z')
  await page.clock.install({ time: start })
  await page.clock.pauseAt(new Date(start.getTime() + 60000))
  await page.goto(base + '?replay=10')
  await page.getByRole('timer').waitFor()
  await page.clock.runFor(750)
  await cell(page, 0).press('Space')
  await waitMark(page, 0, 'x')
  assert.equal(await elapsedSeconds(page), 0)
  await page.clock.runFor(300)
  assert.equal(await elapsedSeconds(page), 1)
  await page.clock.runFor(800)
  await button(page, 'Reset').press('Space')
  await waitMark(page, 0, 'empty')
  assert.equal(await elapsedSeconds(page), 1)
  await page.clock.runFor(200)
  assert.equal(await elapsedSeconds(page), 2)
  await button(page, 'Restart replay').press('Space')
  await page.clock.runFor(100)
  assert.equal(await elapsedSeconds(page), 0)
})

test('history cancels superseded filters and closes without waiting for a response', async t => {
  const { page } = await openGame(t)
  await page.evaluate(() => {
    const fetch = window.fetch
    window.historySignals = []
    window.fetch = (url, options) => {
      if (!String(url).includes('/history?')) return fetch(url, options)
      const { signal } = options
      window.historySignals.push(signal)
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    }
  })
  await button(page, 'Leaderboard history').click()
  const history = page.getByRole('dialog', { name: 'Leaderboard history' })
  await page.waitForFunction(() => window.historySignals.length === 1)
  await history.getByLabel('Sort by').selectOption('shortest')
  await page.waitForFunction(() => window.historySignals.length === 2)
  assert.deepEqual(await page.evaluate(() => window.historySignals.map(signal => signal.aborted)), [true, false])
  assert.equal(await history.getByRole('alert').count(), 0)
  await button(history, 'Close history').click()
  await page.waitForFunction(() => window.historySignals.every(signal => signal.aborted))
})

test('timer, saved game, and an independently solved win survive reload', async t => {
  const { page } = await openGame(t)
  const initial = await regions(page)
  const solution = solve(initial)
  await doubleMark(page, solution[0])
  const timer = page.getByRole('timer')
  const firstTime = await timer.innerText()
  await page.waitForFunction(text => document.querySelector('[role="timer"]').innerText !== text, firstTime)
  const elapsed = await elapsedSeconds(page)
  await page.reload()
  await ready(page)
  await expectNoInstall(page)
  assert.deepEqual(await regions(page), initial)
  await waitMark(page, solution[0], 'queen')
  assert.ok(await elapsedSeconds(page) >= elapsed, 'elapsed time survives refresh')
  for (const index of solution.slice(1)) await doubleMark(page, index)
  const leaderboard = page.getByRole('dialog', { name: 'Leaderboard', exact: true })
  await leaderboard.getByLabel('Public name').waitFor()
  await page.keyboard.press('Escape')
  const won = page.getByRole('heading', { name: 'Court complete!' })
  await won.waitFor()
  await page.waitForFunction(() => {
    const canvas = document.querySelector('canvas.win-confetti')
    if (!canvas?.width || !canvas.height) return false
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
    return pixels.some((alpha, i) => i % 4 === 3 && alpha > 64)
  })
  const finalTime = await timer.innerText()
  await screenshot(page, 'solved')
  await page.waitForTimeout(1200)
  assert.equal(await timer.innerText(), finalTime, 'timer stops on completion')
  await page.reload()
  await ready(page)
  await expectNoInstall(page)
  await won.waitFor()
  assert.equal(await page.locator(`${cells}[data-mark="queen"]`).count(), 7)
  assert.equal(await timer.innerText(), finalTime)
  await button(page, 'Post time').click()
  await leaderboard.getByLabel('Public name').waitFor()
  await button(leaderboard, 'Next board').click()
  await page.getByRole('button', { name: /^Standard\b/ }).click()
  await page.getByRole('heading', { name: 'Board 002' }).waitFor()
  assert.equal(await page.locator(`${cells}[data-mark="empty"]`).count(), 49)
})

test('Share and the canonical link use the public Queens URL, and Settings retains win choices', async t => {
  const { page, context } = await openGame(t)
  assert.equal(await page.locator('link[rel~="canonical"]').getAttribute('href'), publicShareUrl)
  const share = button(page, 'Share')
  const settings = button(page, 'Settings')
  for (const topControl of [share, settings]) {
    const box = await topControl.boundingBox()
    assert.ok(box.x > 720 && box.y < 125, 'control is in the upper-right of the desktop viewport')
  }
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: async data => { window.sharedGame = data } })
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true })
  })
  await share.click()
  const shared = await page.evaluate(() => window.sharedGame)
  assert.equal(shared.url, publicShareUrl)
  assert.match(shared.title, /Queens/i)
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
  })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await share.click()
  const sharing = page.getByRole('dialog', { name: 'Share Queens' })
  const linkField = sharing.getByLabel('Game link')
  assert.equal(await linkField.inputValue(), publicShareUrl)
  await button(sharing, 'Copy link').click()
  await sharing.getByText('Link copied.').waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), publicShareUrl)
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      configurable: true,
      value: () => Promise.reject(new DOMException('Clipboard unavailable', 'NotAllowedError')),
    })
  })
  await button(sharing, 'Copy link').click()
  await sharing.getByText('Use your device’s Copy command to copy the selected link.', { exact: true }).waitFor()
  const selected = await linkField.evaluate(field =>
    field.value.slice(field.selectionStart, field.selectionEnd))
  assert.equal(selected, publicShareUrl)
  await button(sharing, 'Done').click()
  await settings.click()
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true })
  const sound = dialog.getByRole('checkbox', { name: 'Win sound' })
  const confetti = dialog.getByRole('checkbox', { name: 'Win confetti' })
  const originalSound = await sound.isChecked()
  const originalConfetti = await confetti.isChecked()
  await sound.setChecked(!originalSound)
  await confetti.setChecked(!originalConfetti)
  await page.keyboard.press('Escape')
  await page.reload()
  await ready(page)
  await expectNoInstall(page)
  await settings.click()
  assert.equal(await sound.isChecked(), !originalSound)
  assert.equal(await confetti.isChecked(), !originalConfetti)
})

test('manual installation instructions offer the public link', async t => {
  const context = await browser.newContext()
  t.after(() => context.close())
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'install', { configurable: true, value: undefined })
    window.addEventListener('beforeinstallprompt', event => {
      event.preventDefault()
      event.stopImmediatePropagation()
    })
  })
  const page = await context.newPage()
  await page.goto(base)
  await button(page, 'Install Queens').click()
  const offer = page.getByRole('dialog', { name: 'Install Queens' })
  await offer.getByText('Copy the game link', { exact: true }).click()
  assert.equal(await offer.getByLabel('Game link').inputValue(), publicShareUrl)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await button(offer, 'Copy link').click()
  await offer.getByText('Link copied.').waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), publicShareUrl)
})

test('a declined install remains available on demand across reloads and new visits', async t => {
  const context = await browser.newContext()
  t.after(() => context.close())
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'getInstalledRelatedApps', { value: async () => [] })
    Object.defineProperty(navigator, 'install', {
      value: async () => { throw new DOMException('User canceled the prompt', 'AbortError') },
    })
  })
  const page = await context.newPage()
  await page.goto(base)
  await button(page, 'Install Queens').click()
  const offer = page.getByRole('dialog', { name: 'Install Queens' })
  await button(offer, 'Install app').click()
  await offer.getByText('Installation canceled. You can keep playing here.', { exact: true }).waitFor()
  await dismissInstall(page)
  await page.reload()
  await expectNoInstall(page)
  await button(page, 'Install Queens').waitFor()
  const nextVisit = await context.newPage()
  await nextVisit.goto(base)
  await expectNoInstall(nextVisit)
  await button(nextVisit, 'Install Queens').waitFor()
})

test('installed-app detection recognizes the served app ID without a manifest URL', async t => {
  const context = await browser.newContext()
  t.after(() => context.close())
  await context.addInitScript(appId => {
    Object.defineProperty(navigator, 'getInstalledRelatedApps', {
      configurable: true,
      value: async () => {
        window.queriedInstalledApps = true
        return [{ platform: 'webapp', id: appId }]
      },
    })
  }, base)
  const page = await context.newPage()
  await page.goto(base)
  await ready(page)
  await page.waitForFunction(() => window.queriedInstalledApps)
  await button(page, 'Settings').click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings.waitFor()
  await button(settings, 'Install Queens').waitFor({ state: 'hidden' })
})

test('one move writes a single complete session before the next clock tick', async t => {
  const { page } = await openGame(t)
  await page.evaluate(() => {
    const set = Storage.prototype.setItem
    window.savedMoves = []
    Storage.prototype.setItem = function (key, value) {
      if (key === 'queens.session.v1' && JSON.parse(value).marks[0] === 'x') window.savedMoves.push(value)
      return set.call(this, key, value)
    }
  })
  await cell(page, 0).click()
  await waitMark(page, 0, 'x')
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const writes = await page.evaluate(() => window.savedMoves.map(value => JSON.parse(value)))
  assert.ok(writes.length)
  assert.equal(writes.filter(game => Math.floor(game.elapsedMs / 1000) === Math.floor(writes[0].elapsedMs / 1000)).length, 1)
})

test('a late ranked start cannot replace another window’s newer Standard game', async t => {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  t.after(() => context.close())
  async function chooser() {
    const page = await context.newPage()
    await page.goto(base)
    await expectNoInstall(page)
    await page.locator('.mode-option.ranked').waitFor()
    return page
  }
  const older = await chooser()
  const newer = await chooser()
  let release
  const delayed = new Promise(resolve => { release = resolve })
  await older.route('**/api/leaderboard/start', async route => {
    await delayed
    const { requestId } = route.request().postDataJSON()
    await route.fulfill({ json: { id: requestId, board: 12, version: 1, seed: 220, elapsedMs: 3500, name: 'Test' } })
  })
  await older.bringToFront()
  await older.locator('.mode-option.ranked').click()
  await older.getByLabel('Public name').fill('Test')
  await Promise.all([older.waitForRequest('**/start'), button(older, 'Start leaderboard game').click()])
  await newer.bringToFront()
  await newer.getByRole('button', { name: /^Standard\b/ }).click()
  await cell(newer, 0).click()
  await cell(newer, 1).click()
  const response = older.waitForResponse('**/start')
  release()
  await response
  await older.bringToFront()
  await waitMark(older, 1, 'x')
  const saved = await older.evaluate(() => JSON.parse(localStorage.getItem('queens.session.v1')))
  assert.equal(saved.ranked, undefined)
  assert.deepEqual(saved.marks.slice(0, 2), ['x', 'x'])
})

test('closing an older window preserves the moves made in a newer window', async t => {
  const { page: older, context } = await openGame(t)
  const original = await regions(older)
  await cell(older, 4).click()
  const newer = await context.newPage()
  await newer.goto(base)
  await ready(newer)
  await expectNoInstall(newer)
  await waitMark(newer, 4, 'x')
  await doubleMark(newer, 13)
  await older.close()
  await newer.reload()
  await ready(newer)
  await expectNoInstall(newer)
  assert.deepEqual(await regions(newer), original)
  await waitMark(newer, 4, 'x')
  await waitMark(newer, 13, 'queen')
  await button(newer, 'Undo').click()
  await waitMark(newer, 13, 'x')
})

async function screenTarget(locator, width, height) {
  const box = await locator.boundingBox()
  assert.ok(box && box.width > 0 && box.height > 0, locator + ' is visible')
  assert.ok(box.x >= -1 && box.x + box.width <= width + 1, locator + ' fits across the viewport')
  assert.ok(box.y >= -1 && box.y + box.height <= height + 1, locator + ' fits without scrolling')
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  assert.ok(await locator.evaluate((element, point) =>
    element.contains(document.elementFromPoint(point.x, point.y)), center), locator + ' is unobscured')
  return center
}

async function assertBoardSide(page, side) {
  const grid = await page.locator('.board-grid').boundingBox()
  for (const controls of [
    page.getByRole('navigation', { name: 'Game controls' }),
    page.getByRole('group', { name: 'Board controls' }),
  ]) {
    const rail = await controls.boundingBox()
    if (side === 'Right') assert.ok(grid.x >= rail.x + rail.width, 'board sits to the right of the controls')
    else assert.ok(grid.x + grid.width <= rail.x, 'board sits to the left of the controls')
  }
}

async function assertStatusAboveActions(page) {
  const status = await page.locator('.board-note[role="status"]').boundingBox()
  const actions = await page.getByRole('group', { name: 'Board controls' }).boundingBox()
  assert.ok(status.y + status.height <= actions.y + 1, 'the instruction or hint is above Undo, Hint and Reset')
  return actions
}

async function assertRegionProgress(page, count) {
  const card = page.getByRole('region', { name: 'Your court', exact: true })
  const frame = await card.evaluate(element => {
    const style = getComputedStyle(element)
    return parseFloat(style.borderTopWidth) > 0 && style.backgroundColor !== 'rgba(0, 0, 0, 0)'
  })
  assert.ok(frame, 'Your court has a visible background and border')
  const track = card.locator('.crown-track:visible')
  assert.equal((await card.locator('.court-count:visible').innerText()).replace(/\s/g, ''), count + '/7')
  assert.equal(await track.getByRole('img').count(), 7, 'each region has a visible progress indicator')
  assert.equal(await track.getByRole('img').locator('svg.crown-icon:visible').count(), 7, 'each labeled slot displays its crown')
  assert.equal(await track.getByRole('img', { name: /region [A-G]: 1 queen$/i }).count(), count)
  assert.equal(await track.getByRole('img', { name: /region [A-G]: 0 queens$/i }).count(), 7 - count)
}

async function assertLandscapePanel(page, viewportHeight) {
  const toolbar = await page.getByRole('navigation', { name: 'Game controls' }).boundingBox()
  const title = await page.locator('.board-heading').boundingBox()
  const card = await page.getByRole('region', { name: 'Your court', exact: true }).boundingBox()
  const headingGap = title.y - toolbar.y - toolbar.height
  const cardGap = card.y - title.y - title.height
  assert.ok(headingGap >= -1 && headingGap <= 20, `gap from toolbar to board heading is ${headingGap}px`)
  assert.ok(cardGap >= -1 && cardGap <= 10, `gap from board heading to Your court is ${cardGap}px`)
  const controls = await assertStatusAboveActions(page)
  const status = await page.locator('.board-note[role="status"]').boundingBox()
  assert.ok(card.y + card.height <= status.y + 1, 'progress and feedback stay separate')
  assert.ok(viewportHeight - controls.y - controls.height < 32 && controls.y + controls.height <= viewportHeight + 1,
    'the action row fits at the bottom of the landscape panel')
}

for (const [label, width, height] of [
  ['phone', 390, 844], ['small-phone', 320, 568], ['compact-phone', 371, 640],
  ['landscape', 568, 320], ['landscape-667', 667, 375], ['landscape-844', 844, 390],
]) {
  test(`${label} layout fits the width and accepts touch input`, async t => {
    const { page } = await openGame(t, {
      viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: devices['Pixel 7'].userAgent,
    })
    const layout = await page.evaluate(() => {
      const shell = document.querySelector('.app-shell')
      const backdrop = getComputedStyle(shell, '::before')
      return {
        documentWidth: document.documentElement.scrollWidth,
        viewport: document.documentElement.clientWidth,
        shell: getComputedStyle(shell).background,
        backdrop: backdrop.backgroundImage,
        backdropVisible: backdrop.content !== 'none' && backdrop.display !== 'none' && Number(backdrop.opacity) > 0,
      }
    })
    assert.ok(layout.documentWidth <= layout.viewport + 1, JSON.stringify(layout))
    assert.ok(layout.viewport <= width + 1, 'device-width viewport')
    const castle = /url\([^)]*moonlit-court[^)]*\.webp/
    const landscape = width > height
    const controls = await assertStatusAboveActions(page)
    await assertRegionProgress(page, 0)
    if (landscape) {
      assert.ok(layout.backdropVisible)
      assert.match(layout.backdrop, castle, 'landscape uses the castle as a page background')
      assert.equal(await page.locator('.court-art:visible').count(), 0)
      await assertLandscapePanel(page, height)
      await assertBoardSide(page, 'Right')
      const first = await cell(page, 0).boundingBox()
      const last = await cell(page, 48).boundingBox()
      const gridWidth = last.x + last.width - first.x
      const gridHeight = last.y + last.height - first.y
      assert.ok(Math.min(gridWidth, gridHeight) >= height * 0.8,
        `playable grid is ${gridWidth}×${gridHeight} at ${width}×${height}; it should occupy at least 80% of the height`)
      assert.ok(Math.abs(gridWidth - gridHeight) < 2, 'playable grid stays square')
      const nav = await page.getByRole('navigation', { name: 'Game controls' }).boundingBox()
      assert.ok(controls.y + controls.height - nav.y >= gridHeight * 0.9,
        'the landscape control panel spans at least 90% of the playable board height')
      await screenTarget(page.locator('.board-note[role="status"]'), width, height)
    } else {
      assert.doesNotMatch(layout.shell + (layout.backdropVisible ? layout.backdrop : ''), castle,
        'portrait keeps the castle within the progress card')
      const colors = (layout.shell + layout.backdrop).replaceAll(' ', '')
      assert.match(colors, /rgb\((32,29,60|34,30,66|40,32,68)\)/, 'portrait uses the night palette')
      const art = page.locator('.court-card:visible .court-art:visible')
      assert.match(await art.evaluate(element => getComputedStyle(element).backgroundImage), castle)
      assert.ok((await art.boundingBox()).height > 0)
    }
    for (const i of [0, 6, 42, 48]) {
      const rect = await cell(page, i).boundingBox()
      assert.ok(rect.width >= 24 && rect.height >= 24)
      assert.ok(rect.x >= -1 && rect.x + rect.width <= width + 1)
    }
    for (const name of ['Undo', 'Hint', 'Reset']) await screenTarget(button(page, name), width, height)
    for (const name of ['How to play', 'New board', 'Leaderboard history', 'Share', 'Settings']) {
      await screenTarget(button(page, name), width, height)
    }
    const masthead = await page.locator('.masthead-inner').boundingBox()
    const nav = await page.getByRole('navigation', { name: 'Game controls' }).boundingBox()
    assert.ok(nav.x + nav.width <= masthead.x + masthead.width + 1, 'top-bar buttons fit in the masthead')
    if (width === 390) {
      const lines = await button(page, 'New board').locator('.new-label').evaluate(label => {
        const range = document.createRange()
        range.selectNodeContents(label)
        return range.getClientRects().length
      })
      assert.equal(lines, 1, 'New board label fits on one line')
    }
    await screenshot(page, label)
    if (landscape) {
      for (const index of [0, 6, 42, 48]) {
        const point = await screenTarget(cell(page, index), width, height)
        await page.touchscreen.tap(point.x, point.y)
        await waitMark(page, index, 'x')
      }
    } else {
      await cell(page, 48).tap()
    }
    const hint = await screenTarget(button(page, 'Hint'), width, height)
    await page.touchscreen.tap(hint.x, hint.y)
    await page.locator(`${cells}[data-hinted="true"]`).waitFor()
    const feedback = page.locator('.board-note[role="status"]')
    assert.match(await feedback.innerText(), /highlighted/i)
    await assertStatusAboveActions(page)
    if (landscape) {
      await assertLandscapePanel(page, height)
      await screenTarget(feedback, width, height)
      for (const name of ['Undo', 'Hint', 'Reset']) await screenTarget(button(page, name), width, height)
      assert.equal(await page.evaluate(() => window.scrollY), 0, 'corner moves and hint require no scrolling')
    }
    await waitMark(page, 48, 'x')
    await cell(page, 48).tap()
    await waitMark(page, 48, 'queen')
    await assertRegionProgress(page, 1)
    await button(page, 'Undo').tap()
    await waitMark(page, 48, 'x')
    await assertRegionProgress(page, 0)
    if (landscape && width === 568) {
      await button(page, 'Settings').tap()
      const dialog = page.getByRole('dialog', { name: 'Settings' })
      const position = dialog.getByRole('group', { name: 'Landscape board position' })
      for (const side of ['Left', 'Right']) await screenTarget(position.getByRole('radio', { name: side }), width, height)
      await screenTarget(dialog.getByRole('checkbox', { name: 'Play leaderboard first', exact: true }), width, height)
      await screenTarget(button(dialog, 'Done'), width, height)
      await screenshot(page, 'landscape-settings')
    }
  })
}

test('landscape board position persists, keeps the same game, and leaves portrait stacked', async t => {
  const landscape = { width: 844, height: 390 }
  const portrait = { width: 390, height: 844 }
  const { page } = await openGame(t, {
    viewport: landscape, isMobile: true, hasTouch: true, userAgent: devices['Pixel 7'].userAgent,
  })
  const layout = await regions(page)
  const queen = solve(layout)[0]
  await doubleMark(page, queen)
  await assertBoardSide(page, 'Right')
  await assertLandscapePanel(page, landscape.height)
  await assertRegionProgress(page, 1)
  await screenshot(page, 'landscape-board-right')

  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  const position = settings.getByRole('group', { name: 'Landscape board position', exact: true })
  async function changeSide(from, to) {
    await button(page, 'Settings').tap()
    assert.ok(await position.getByRole('radio', { name: from, exact: true }).isChecked(), from + ' is selected')
    const target = position.getByRole('radio', { name: to, exact: true })
    await target.check()
    assert.ok(await target.isChecked())
    await button(settings, 'Done').tap()
    await settings.waitFor({ state: 'hidden' })
    await assertBoardSide(page, to)
    assert.deepEqual(await regions(page), layout)
    await waitMark(page, queen, 'queen')
  }
  async function reloadGame() {
    await page.reload()
    await ready(page)
    await expectNoInstall(page)
  }

  await changeSide('Right', 'Left')
  await assertLandscapePanel(page, landscape.height)
  await assertRegionProgress(page, 1)
  await screenshot(page, 'landscape-board-left')
  await button(page, 'Hint').tap()
  await page.locator(`${cells}[data-hinted="true"]`).waitFor()
  await assertLandscapePanel(page, landscape.height)
  await screenTarget(page.locator('.board-note[role="status"]'), landscape.width, landscape.height)
  for (const name of ['Undo', 'Hint', 'Reset']) await screenTarget(button(page, name), landscape.width, landscape.height)
  await screenshot(page, 'landscape-board-left-hint')
  await reloadGame()
  await assertBoardSide(page, 'Left')
  await page.setViewportSize(portrait)
  const board = page.locator('.board-grid')
  const grid = await board.boundingBox()
  const tools = await page.getByRole('group', { name: 'Board controls' }).boundingBox()
  const header = await page.getByRole('navigation', { name: 'Game controls' }).boundingBox()
  assert.ok(header.y + header.height <= grid.y && grid.y + grid.height <= tools.y,
    'portrait keeps the game controls above the board and the board controls below it')
  assert.ok(Math.abs(grid.x + grid.width / 2 - portrait.width / 2) < 2, 'portrait board stays centered')
  await waitMark(page, queen, 'queen')

  await page.setViewportSize(landscape)
  await changeSide('Left', 'Right')
  await reloadGame()
  await assertBoardSide(page, 'Right')
  assert.deepEqual(await regions(page), layout)
  await waitMark(page, queen, 'queen')
  await button(page, 'Undo').tap()
  await waitMark(page, queen, 'x')
})

for (const [width, height] of [[740, 720], [960, 600], [1024, 768], [1280, 800]]) {
  test(`tablet landscape ${width}×${height} keeps the selected board side through reload and rotation`, async t => {
    const landscape = { width, height }
    const portrait = { width: height, height: width }
    const { page } = await openGame(t, {
      viewport: landscape, isMobile: true, hasTouch: true, userAgent: devices['iPad Mini'].userAgent,
    })
    const board = page.locator('.board-grid')
    const court = page.getByRole('region', { name: 'Your court', exact: true })
    async function assertTabletSide(side) {
      const grid = await board.boundingBox()
      const frame = await page.locator('.board-frame').boundingBox()
      const card = await court.boundingBox()
      const header = await page.locator('.masthead-inner').boundingBox()
      const edge = side === 'Right' ? width - frame.x - frame.width : frame.x
      assert.ok(edge >= 0 && edge <= 32, 'the frame is pinned to the selected edge')
      assert.ok(header.x <= 32 && header.x + header.width >= width - 32, 'the toolbar spans both columns')
      assert.ok(header.y + header.height <= Math.min(frame.y, card.y), 'the toolbar stays above the game')
      const feedback = page.locator('.board-note[role="status"]')
      const note = await feedback.boundingBox()
      for (const panel of [card, note]) {
        if (side === 'Right') assert.ok(panel.x + panel.width <= frame.x, 'progress and feedback stay left of the board')
        else assert.ok(frame.x + frame.width <= panel.x, 'progress and feedback stay right of the board')
      }
      assert.ok(frame.width + card.width >= width * .9, 'the panel fills the remaining space')
      assert.ok(Math.abs(grid.width - grid.height) < 2, 'the board remains square')
      const actions = await page.getByRole('group', { name: 'Board controls' }).boundingBox()
      const gap = actions.y - frame.y - frame.height
      assert.ok(gap >= 8 && gap <= 24, `actions sit directly below the board (gap ${gap}px)`)
      assert.ok(Math.abs(actions.x - frame.x) <= 1 && Math.abs(actions.width - frame.width) <= 1,
        'the action row aligns with both edges of the board')
      const spaceAbove = frame.y - header.y - header.height
      const spaceBelow = height - actions.y - actions.height
      assert.ok(Math.abs(spaceAbove - spaceBelow) <= 3, 'board and controls are vertically centered together')
      await screenTarget(feedback, width, height)
      for (const name of ['Undo', 'Hint', 'Reset']) await screenTarget(button(page, name), width, height)
      for (const index of [0, 48]) await screenTarget(cell(page, index), width, height)
    }

    await assertTabletSide('Right')
    await cell(page, 0).tap()
    await waitMark(page, 0, 'x')
    await page.setViewportSize(portrait)
    const portraitX = (await board.boundingBox()).x
    await page.setViewportSize(landscape)

    await button(page, 'Settings').tap()
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
    await settings.getByRole('radio', { name: 'Left', exact: true }).check()
    await button(settings, 'Done').tap()
    await settings.waitFor({ state: 'hidden' })
    await assertTabletSide('Left')
    await page.reload()
    await ready(page)
    await expectNoInstall(page)
    await assertTabletSide('Left')

    await page.setViewportSize(portrait)
    assert.equal((await board.boundingBox()).x, portraitX, 'the landscape preference leaves portrait unchanged')
    await page.setViewportSize(landscape)
    await assertTabletSide('Left')
    await waitMark(page, 0, 'x')
    await button(page, 'Hint').tap()
    await page.locator(`${cells}[data-hinted="true"]`).waitFor()
    await assertTabletSide('Left')
  })
}

test('offline reload restores progress, local fonts, and fresh-board generation', async t => {
  const { page, context } = await openGame(t)
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
  const registration = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)
  assert.equal(registration, base)
  await page.evaluate(() => document.fonts.ready)
  const fonts = await page.evaluate(() => [...document.fonts].filter(font => font.status === 'loaded').map(font => font.family))
  assert.ok(fonts.some(family => /Fredoka/i.test(family)))
  assert.ok(fonts.some(family => /Nunito/i.test(family)))
  const original = await regions(page)
  await cell(page, 0).click()
  await context.setOffline(true)
  const response = await page.reload()
  assert.ok(response?.fromServiceWorker())
  await ready(page)
  // These features may first be opened after a player has lost their connection.
  const lazyFeatures = await page.evaluate(async () => {
    const cacheNames = await caches.keys()
    const assets = await Promise.all(cacheNames.map(async name => (await caches.open(name)).keys()))
    const paths = assets.flat().map(request => request.url)
    return Promise.all(['ChallengeQR', 'HistoryDialog', 'WinConfetti'].map(async feature => {
      const chunk = paths.find(path => path.includes('/assets/' + feature + '-') && path.endsWith('.js'))
      return chunk && typeof (await import(chunk)).default === 'function'
    }))
  })
  assert.deepEqual(lazyFeatures, [true, true, true])
  await expectNoInstall(page)
  assert.deepEqual(await regions(page), original)
  await waitMark(page, 0, 'x')
  await button(page, 'New board').click()
  await button(page.getByRole('dialog'), 'New board').click()
  await page.getByRole('heading', { name: 'Board 002' }).waitFor()
  const generated = await regions(page)
  assert.notDeepEqual(generated, original)
  solve(generated)
})

test('Chromium installs Queens and launches a playable standalone window', async t => {
  const context = await chromium.launchPersistentContext('', launchOptions)
  context.setDefaultTimeout(15000)
  t.after(() => context.close())
  const page = await context.newPage()
  await page.goto(base)
  await ready(page)
  await expectNoInstall(page)
  await page.getByRole('button', { name: /^Standard\b/ }).click()
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
  const manifest = await page.evaluate(async () => {
    const url = document.querySelector('link[rel="manifest"]').href
    const data = await (await fetch(url)).json()
    return { url, data }
  })
  assert.equal(manifest.data.display, 'standalone')
  assert.equal(new URL(manifest.data.start_url, manifest.url).href, base)
  assert.equal(new URL(manifest.data.scope, manifest.url).href, base)
  for (const size of ['192x192', '512x512']) {
    assert.ok(manifest.data.icons.some(icon => icon.sizes.split(/\s+/).includes(size)))
  }
  const protocol = await context.newCDPSession(page)
  const { installabilityErrors } = await protocol.send('Page.getInstallabilityErrors')
  assert.deepEqual(installabilityErrors, [])
  const { appId } = await protocol.send('Page.getAppId')
  await protocol.send('PWA.install', { manifestId: appId, installUrlOrBundleUrl: base })
  try {
    const installedTab = await context.newPage()
    await installedTab.goto(base)
    await ready(installedTab)
    await installedTab.waitForFunction(async id =>
      (await navigator.getInstalledRelatedApps()).some(app => app.platform === 'webapp' && app.id === id), appId)
    await button(installedTab, 'Settings').click()
    await installedTab.getByRole('dialog', { name: 'Settings' }).waitFor()
    assert.equal(await button(installedTab, 'Install Queens').count(), 0)
    await installedTab.close()
    await protocol.send('PWA.changeAppUserSettings', { manifestId: appId, displayMode: 'standalone' })
    const opening = context.waitForEvent('page')
    await protocol.send('PWA.launch', { manifestId: appId })
    const standalone = await opening
    await ready(standalone)
    assert.ok(await standalone.evaluate(() => matchMedia('(display-mode: standalone)').matches))
    assert.equal(await standalone.getByRole('dialog', { name: /install/i }).count(), 0)
    await cell(standalone, 0).click()
    await waitMark(standalone, 0, 'x')
    const returningTab = await context.newPage()
    await returningTab.goto(base)
    await ready(returningTab)
    await button(returningTab, 'Settings').click()
    await returningTab.getByRole('dialog', { name: 'Settings' }).waitFor()
    assert.equal(await button(returningTab, 'Install Queens').count(), 0)
  } finally {
    await protocol.send('PWA.uninstall', { manifestId: appId })
  }
  const afterUninstall = await context.newPage()
  await afterUninstall.goto(base)
  await ready(afterUninstall)
  await expectNoInstall(afterUninstall)
  await button(afterUninstall, 'Settings').click()
  await button(afterUninstall.getByRole('dialog', { name: 'Settings' }), 'Install Queens').waitFor()
})

// Serve two successive versions of the tested build from an isolated loopback origin.
// A distinct worker revision and an observable HTML change exercise the real install,
// waiting, activation, cache replacement, and document reload lifecycle.
async function releaseServer(t) {
  let release = 1
  const server = createServer(async (request, response) => {
    try {
      const incoming = new URL(request.url, 'http://localhost/')
      const target = new URL(base)
      target.pathname = incoming.pathname
      target.search = incoming.search
      const upstream = await fetch(target)
      const type = upstream.headers.get('content-type') || 'application/octet-stream'
      let content = Buffer.from(await upstream.arrayBuffer())
      if (incoming.pathname.endsWith('/sw.js') && release === 2) {
        const script = content.toString()
        const revised = script.replace(/(const cacheName = prefix \+ ')[a-f\d]{16}(')/, '$1qa-release-two$2')
        assert.notEqual(script, revised, 'matched the production worker cache revision')
        content = Buffer.from(revised)
      } else if (type.includes('text/html')) {
        content = Buffer.from(content.toString().replace('<html ', `<html data-release="${release}" `))
      }
      response.writeHead(upstream.status, { 'Content-Type': type, 'Cache-Control': 'no-store' })
      response.end(content)
    } catch (error) {
      response.writeHead(500)
      response.end(String(error))
    }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  t.after(() => {
    server.closeAllConnections()
    return new Promise(resolve => server.close(resolve))
  })
  const url = new URL(new URL(base).pathname, 'http://127.0.0.1:' + server.address().port)
  return { url: url.href, publish: () => { release = 2 } }
}

test('an actual worker update can be deferred, resumed in Settings, and applied with progress intact', async t => {
  const release = await releaseServer(t)
  const { page } = await openGame(t, {}, release.url)
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
  assert.equal(await page.locator('html').getAttribute('data-release'), '1')
  const original = await regions(page)
  await cell(page, 1).click()
  release.publish()
  await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update() })
  const update = page.getByRole('dialog', { name: 'Update available' })
  await update.waitFor()
  assert.match(await update.innerText(), /board|progress|game/i)
  await button(update, 'Cancel').click()
  await update.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('html').getAttribute('data-release'), '1')
  assert.ok(await page.evaluate(async () => Boolean((await navigator.serviceWorker.ready).waiting)))
  await cell(page, 2).click()
  await page.waitForFunction(() => document.querySelector('[role="timer"]').textContent.trim() !== '0:00')
  const elapsed = await elapsedSeconds(page)
  assert.ok(elapsed > 0)
  await button(page, 'Settings').click()
  await button(page.getByRole('dialog', { name: 'Settings' }), 'Update available').click()
  await button(update, 'Update now').click()
  await page.waitForFunction(() => document.documentElement.dataset.release === '2')
  await ready(page)
  await expectNoInstall(page)
  assert.deepEqual(await regions(page), original)
  await waitMark(page, 1, 'x')
  await waitMark(page, 2, 'x')
  assert.ok(await elapsedSeconds(page) >= elapsed, 'elapsed time survives update')
  assert.equal(await page.evaluate(async () => Boolean((await navigator.serviceWorker.ready).waiting)), false)
  await button(page, 'Undo').click()
  await waitMark(page, 2, 'empty')
  await waitMark(page, 1, 'x')
})

test('each region has one matching court letter and the display preference persists', async t => {
  const { page } = await openGame(t)
  assert.deepEqual(await page.locator('.slot-key').allTextContents(), [...'ABCDEFG'])
  for (let region = 0; region < 7; region++) {
    const letter = 'ABCDEFG'[region]
    const cells = page.locator('.cell[data-region="' + region + '"]')
    assert.deepEqual(await cells.locator('.region-key').allTextContents(), [letter])
    assert.ok((await cells.first().getAttribute('aria-label')).includes('region ' + letter))
    const slot = page.locator('.crown-slot').nth(region)
    await cells.first().click()
    await cells.first().click()
    assert.ok((await slot.getAttribute('aria-label')).includes('region ' + letter + ': 1 queen'))
    await cells.first().click()
  }
  await button(page, 'Settings').click()
  await page.getByLabel('Show region letters').uncheck()
  await button(page, 'Done').click()
  await page.reload()
  await ready(page)
  assert.equal(await page.locator('.slot-key, .region-key').count(), 0)
  assert.equal(await page.locator('.crown-slot').count(), 7)
})
