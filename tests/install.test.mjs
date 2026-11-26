import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright-core'

const base = new URL(process.env.QUEENS_URL || 'http://localhost:8085/').href
const executablePath = process.env.CHROMIUM_PATH || [
  '/usr/bin/chromium',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync)
let browser
before(async () => { browser = await chromium.launch({ executablePath, args: ['--disable-dev-shm-usage'] }) })
after(async () => { await browser?.close() })

function suppressBrowserPrompt() {
  window.addEventListener('beforeinstallprompt', event => {
    if (event.isTrusted) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
  }, true)
}

test('returning through browser history offers installation again without interrupting ordinary refocus', async t => {
  // Playwright disables the back/forward cache by default. A normal reload
  // creates a new document and cannot reveal a stale, per-visit install flag.
  const historyBrowser = await chromium.launch({
    executablePath,
    ignoreDefaultArgs: ['--disable-back-forward-cache'],
    args: ['--disable-dev-shm-usage'],
  })
  t.after(() => historyBrowser.close())
  const context = await historyBrowser.newContext()
  await context.addInitScript(() => {
    window.addEventListener('pageshow', event => { window.restoredFromHistory = event.persisted })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  await page.goto(base)
  const offer = page.getByRole('dialog', { name: 'Install Queens' })
  const dismiss = offer.getByRole('button', { name: 'Not now' })
  await dismiss.click()
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
  const cell = page.locator('[data-index="0"]')
  await cell.click()
  assert.equal(await cell.getAttribute('data-mark'), 'x')

  const otherTab = await context.newPage()
  await otherTab.goto('data:text/html,<title>Other tab</title>')
  await otherTab.bringToFront()
  await page.bringToFront()
  await otherTab.close()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Done' }).click()
  assert.equal(await offer.isVisible(), false)

  await page.goto('data:text/html,<title>Other page</title>')
  await page.goBack({ waitUntil: 'commit' })
  await page.waitForFunction(() => window.restoredFromHistory === true)
  await dismiss.click()
  assert.equal(await cell.getAttribute('data-mark'), 'x')
  await cell.click()
  assert.equal(await cell.getAttribute('data-mark'), 'queen')
})

test('native installation failure preserves a deferred browser prompt for the next tap', async t => {
  const context = await browser.newContext()
  t.after(() => context.close())
  await context.addInitScript(suppressBrowserPrompt)
  await context.addInitScript(() => {
    window.calls = []
    Object.defineProperty(navigator, 'install', { value: async () => {
      window.calls.push('native')
      throw new DOMException('Unsupported', 'AbortError')
    } })
    Object.defineProperty(navigator, 'getInstalledRelatedApps', { value: async () => [] })
  })
  const page = await context.newPage()
  await page.goto(base)
  const offer = page.getByRole('dialog', { name: 'Install Queens' })
  const install = offer.getByRole('button', { name: 'Install app' })
  await offer.waitFor()
  await page.evaluate(() => {
    const deferred = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: async () => { window.calls.push('deferred') },
      userChoice: Promise.resolve({ outcome: 'dismissed' }),
    })
    window.dispatchEvent(deferred)
  })
  await install.click()
  await offer.getByText('Installation canceled.', { exact: true }).waitFor()
  await install.click()
  await offer.getByText('Installation canceled. You can keep playing here.').waitFor()
  assert.deepEqual(await page.evaluate(() => window.calls), ['native', 'deferred'])
  assert.equal(await install.count(), 0)
  await offer.getByRole('button', { name: 'Not now' }).click()
  await page.locator('[data-index="0"]').click()
  assert.equal(await page.locator('[data-index="0"]').getAttribute('data-mark'), 'x')
})

for (const [platform, userAgent, instructions] of [
  ['iOS', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1', /Add to Home Screen/],
  ['Android', 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/148.0.0.0 Mobile Safari/537.36', /Open in browser/],
]) {
  test('embedded ' + platform + ' launch offers working instructions and preserves gameplay', async t => {
    const context = await browser.newContext({ userAgent })
    t.after(() => context.close())
    await context.addInitScript(suppressBrowserPrompt)
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'getInstalledRelatedApps', { value: async () => [] })
      Object.defineProperty(navigator, 'install', { value: () => { throw new Error('Native install is unavailable in iframe') } })
    })
    const fixture = new URL('install-test-frame', base).href
    await context.route(fixture, route => route.fulfill({
      contentType: 'text/html', body: '<!doctype html><iframe title="Queens"></iframe>',
    }))
    const page = await context.newPage()
    await page.goto(fixture)
    await page.locator('iframe').evaluate((frame, game) => { frame.src = game }, base)
    const frame = page.frameLocator('iframe')
    const offer = frame.getByRole('dialog', { name: 'Install Queens' })
    await offer.waitFor()
    assert.match(await offer.innerText(), instructions)
    assert.equal(await offer.getByRole('button', { name: 'Install app' }).count(), 0)
    await offer.getByRole('button', { name: 'Not now' }).click()
    await frame.locator('[data-index="0"]').click()
    assert.equal(await frame.locator('[data-index="0"]').getAttribute('data-mark'), 'x')
    await page.locator('iframe').evaluate(el => el.contentWindow.location.reload())
    await offer.waitFor()
  })
}
