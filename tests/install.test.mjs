import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright-core'

const base = new URL(process.env.QUEENS_URL || 'http://localhost:8085/').href
const publicLink = 'https://queens.chrisawad.com/'
const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'
const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15'
const android = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/148.0.0.0 Mobile Safari/537.36'
const androidWebView = 'Mozilla/5.0 (Linux; Android 15; Pixel 7 Build/AP3A; wv) AppleWebKit/537.36 Version/4.0 Chrome/148.0.0.0 Mobile Safari/537.36'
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

async function mobileContext(t, userAgent, capabilities) {
  const context = await browser.newContext({ userAgent, hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
  t.after(() => context.close())
  await context.addInitScript(suppressBrowserPrompt)
  await context.addInitScript(({ capabilities, appId }) => {
    const { lookup, marker, standalone, displayMode, platform, worker } = capabilities
    if (marker) localStorage.setItem('queens.installed.v1', marker)
    if (platform) Object.defineProperty(navigator, 'platform', { value: platform })
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 })
    Object.defineProperty(navigator, 'standalone', { value: standalone })
    Object.defineProperty(navigator, 'install', { value: undefined })
    if (worker === 'denied') {
      Object.defineProperty(navigator, 'serviceWorker', {
        get() { throw new DOMException('Service workers blocked by host', 'SecurityError') },
      })
    }
    if (worker === 'pending') {
      Object.defineProperty(navigator.serviceWorker, 'register', { value: () => new Promise(() => {}) })
    }
    if (displayMode) {
      const matchMedia = window.matchMedia.bind(window)
      window.matchMedia = query => {
        const result = matchMedia(query)
        if (query.includes('display-mode: standalone')) Object.defineProperty(result, 'matches', { value: true })
        return result
      }
    }
    Object.defineProperty(navigator, 'getInstalledRelatedApps', { value: lookup && (async () => {
      window.relatedLookupCalled = true
      if (lookup === 'pending') return new Promise(() => {})
      if (lookup === 'reject') throw new Error('Related app lookup unavailable')
      if (lookup === 'queens') return [{ platform: 'webapp', id: appId }]
      return [{ platform: 'webapp', id: new URL('/games-dashboard/', appId).href, url: new URL('manifest.webmanifest', appId).href }]
    }) })
  }, { capabilities, appId: base })
  return context
}

function gameEntry(fragment) {
  const entry = new URL(base)
  entry.search = '?board=violet&round=2'
  entry.hash = fragment
  return entry.href
}

async function checkMobileDirections(offer, system) {
  assert.equal(await offer.getByRole('button', { name: 'Install app', exact: true }).count(), 0)
  const instructions = await offer.innerText()
  if (system === 'iOS') {
    assert.match(instructions, /Safari/i)
    assert.match(instructions, /Share[\s\S]*Add to Home Screen[\s\S]*\bAdd\b/i)
  } else {
    assert.match(instructions, /Open in browser/i)
    assert.match(instructions, /copy[\s\S]*Chrome/i)
    assert.match(instructions, /Chrome[\s\S]*menu/i)
    assert.match(instructions, /Install app|Install Queens/i)
    assert.match(instructions, /Add to Home screen/i)
  }
  const link = offer.getByLabel('Game link')
  if (!await link.isVisible()) await offer.getByText('Copy the game link', { exact: true }).click()
  assert.equal(await link.inputValue(), publicLink)
}

async function checkCompactOffer(offer) {
  await offer.getByRole('button', { name: 'Install app', exact: true }).waitFor()
  assert.ok(await offer.getByRole('heading', { name: 'Install Queens', exact: true }).isVisible())
  const description = (await offer.locator('p').first().innerText()).trim()
  assert.ok(description.length > 0 && description.split(/\s+/).length <= 25, 'a short explanation is visible')
  assert.deepEqual(await offer.getByRole('button').allTextContents(), ['Install app', 'Not now'])
  assert.equal(await offer.getByLabel('Game link').count(), 0)
  assert.doesNotMatch(await offer.innerText(), /Installation help|Safari|Chrome|Add to Home Screen|Open in browser|Copy the game link/i)
}

for (const scenario of [
  {
    name: 'Dashboard on iPhone with host standalone and cached yes',
    system: 'iOS', ua: iphone, hash: 'from=games-dashboard', revisit: true,
    api: { standalone: true, marker: 'yes' },
  },
  {
    name: 'Dashboard on desktop-style iPad with a rejected lookup and blocked service workers',
    system: 'iOS', ua: ipad, hash: 'tab=court&from=games-dashboard&color=mint',
    api: { platform: 'MacIntel', displayMode: true, marker: 'listed', lookup: 'reject', worker: 'denied' },
  },
  {
    name: 'Dashboard on Android with pending related app and service worker checks',
    system: 'Android', ua: android, hash: 'from=games-dashboard',
    api: { displayMode: true, marker: 'yes', lookup: 'pending', worker: 'pending' },
  },
  {
    name: 'unmarked Android WebView listing a different installed web app',
    system: 'Android', ua: androidWebView, hash: 'tab=court',
    api: { displayMode: true, marker: 'listed', lookup: 'other' },
  },
  {
    name: 'unmarked iPhone WebView without install APIs',
    system: 'iOS', ua: iphone.replace(' Safari/604.1', ''), hash: 'tab=court',
    api: { displayMode: true, marker: 'yes' },
  },
]) {
  test(scenario.name + ' offers mobile install directions and keeps the entry URL', async t => {
    const context = await mobileContext(t, scenario.ua, scenario.api)
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    page.setDefaultNavigationTimeout(60000)
    const entry = gameEntry(scenario.hash)
    const failures = []
    page.on('pageerror', error => failures.push(error.message))
    page.on('requestfailed', request => failures.push(request.url() + ' ' + request.failure()?.errorText))
    const offer = page.getByRole('dialog', { name: 'Install Queens' })
    try {
      const response = await page.goto(entry, { waitUntil: 'domcontentloaded' })
      assert.equal(response.status(), 200)
      await page.locator('[data-index="0"]').waitFor({ timeout: 60000 })
      await page.waitForFunction(() => !document.hidden, undefined, { timeout: 60000 })
      await offer.waitFor()
    } catch (error) {
      t.diagnostic(JSON.stringify({ failures, page: await page.evaluate(() => ({
        location: location.href, readyState: document.readyState, hidden: document.hidden,
        title: document.title, bundles: [...document.scripts].map(script => script.src).filter(Boolean),
        board: document.querySelectorAll('.board-grid').length, cells: document.querySelectorAll('[data-index]').length,
        dialogs: [...document.querySelectorAll('[role="dialog"], dialog[open]')].map(dialog => dialog.innerText.slice(0, 120)),
      })) }))
      throw error
    }
    await checkMobileDirections(offer, scenario.system)
    assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), publicLink)
    assert.equal(page.url(), entry)
    if (scenario.revisit) {
      const dismiss = offer.getByRole('button', { name: 'Not now' })
      await dismiss.click()
      const cell = page.locator('[data-index="0"]')
      await cell.click()
      assert.equal(await cell.getAttribute('data-mark'), 'x')
      await page.getByRole('button', { name: 'Settings' }).click()
      await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Install Queens' }).click()
      await checkMobileDirections(offer, scenario.system)
      await dismiss.click()
      await page.reload()
      await dismiss.click()
      assert.equal(await cell.getAttribute('data-mark'), 'x')
      assert.equal(page.url(), entry)
      await page.goto(gameEntry('tab=court'))
      assert.equal(await offer.isVisible(), false)
      const dashboardReturn = gameEntry('tab=court&from=games-dashboard&color=violet')
      await page.goto(dashboardReturn)
      await dismiss.click()
      assert.equal(page.url(), dashboardReturn)
    }
  })
}

test('Dashboard with a verified installation of Queens suppresses the offer', async t => {
  const context = await mobileContext(t, android, { lookup: 'queens' })
  const page = await context.newPage()
  const entry = gameEntry('from=games-dashboard')
  await page.goto(entry)
  await page.waitForFunction(() => window.relatedLookupCalled === true)
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await page.getByRole('button', { name: 'Settings' }).click()
  await settings.waitFor()
  assert.equal(await settings.getByRole('button', { name: 'Install Queens' }).count(), 0)
  assert.equal(page.url(), entry)
})

for (const outcome of ['dismissed', 'unavailable']) {
  test('Dashboard on Android restores manual help after a compact deferred install offer is ' + outcome, async t => {
    const context = await mobileContext(t, android, {})
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    page.setDefaultNavigationTimeout(60000)
    await page.goto(gameEntry('from=games-dashboard'))
    const offer = page.getByRole('dialog', { name: 'Install Queens' })
    await offer.waitFor()
    await checkMobileDirections(offer, 'Android')
    await page.evaluate(outcome => {
      window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        prompt: async () => {
          window.nativePromptInvoked = true
          if (outcome === 'unavailable') throw new DOMException('Unavailable', 'InvalidStateError')
        },
        userChoice: Promise.resolve({ outcome: 'dismissed' }),
      }))
    }, outcome)
    await checkCompactOffer(offer)
    await offer.getByRole('button', { name: 'Install app', exact: true }).click()
    assert.equal(await page.evaluate(() => window.nativePromptInvoked), true)
    await offer.getByText('Copy the game link', { exact: true }).waitFor()
    await checkMobileDirections(offer, 'Android')
  })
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

test('Dashboard uses a compact navigator.install offer and preserves a deferred prompt for the next tap', async t => {
  const context = await browser.newContext({ userAgent: android })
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
  await page.goto(gameEntry('from=games-dashboard'))
  const offer = page.getByRole('dialog', { name: 'Install Queens' })
  const install = offer.getByRole('button', { name: 'Install app' })
  await checkCompactOffer(offer)
  await page.evaluate(() => {
    const deferred = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: async () => { window.calls.push('deferred') },
      userChoice: Promise.resolve({ outcome: 'dismissed' }),
    })
    window.dispatchEvent(deferred)
  })
  await install.click()
  await offer.getByText('Installation canceled.', { exact: true }).waitFor()
  assert.ok(await install.isVisible())
  const help = offer.getByText('Installation help', { exact: true })
  assert.equal(await offer.getByLabel('Game link').isVisible(), false)
  await help.click()
  await checkMobileDirections(offer.locator('details[open]'), 'Android')
  await help.click()
  await install.click()
  await offer.getByText('Installation canceled. You can keep playing here.').waitFor()
  assert.deepEqual(await page.evaluate(() => window.calls), ['native', 'deferred'])
  await checkMobileDirections(offer, 'Android')
  await offer.getByRole('button', { name: 'Not now' }).click()
  await page.locator('[data-index="0"]').click()
  assert.equal(await page.locator('[data-index="0"]').getAttribute('data-mark'), 'x')
})

for (const [platform, userAgent, instructions] of [
  ['iOS', iphone, /Add to Home Screen/i],
  ['Android', android, /Open in browser/i],
]) {
  test('embedded ' + platform + ' launch offers working instructions and preserves gameplay', async t => {
    const context = await browser.newContext({ userAgent })
    t.after(() => context.close())
    await context.addInitScript(suppressBrowserPrompt)
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'standalone', { value: true })
      localStorage.setItem('queens.installed.v1', 'listed')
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
