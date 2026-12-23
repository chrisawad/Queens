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

const installDescription = 'Keep Queens on your home screen and play offline after your first visit.'
const canceled = 'Installation canceled. You can keep playing here.'
const unavailable = 'The installer could not open. Try again or use your browser’s install menu.'

async function checkMobileDirections(offer, system, { embedded = true } = {}) {
  await offer.getByRole('heading', { name: 'Install Queens', exact: true }).waitFor()
  assert.ok(await offer.getByText(installDescription, { exact: true }).isVisible())
  assert.equal(await offer.getByRole('button', { name: 'Install app', exact: true }).count(), 0)
  const steps = system === 'iOS' ? [
    embedded ? 'Use Open in Safari in this window’s menu, or copy the game link below and open it in Safari. Tap Share.'
      : 'Open Queens in Safari and tap Share.',
    'Choose Add to Home Screen. Turn on Open as Web App if offered, then tap Add.',
  ] : [
    embedded ? 'Choose Open in Chrome in this window’s menu, or copy the game link below and open it in Chrome.'
      : 'Open Queens in Chrome.',
    'Tap Chrome’s ⋮ menu, choose Install app or Add to Home screen, and follow the prompt.',
  ]
  assert.deepEqual(await offer.getByRole('listitem').allTextContents(), steps)
  const summary = offer.getByText('Copy the game link', { exact: true })
  assert.ok(await summary.isVisible())
  const link = offer.getByLabel('Game link')
  assert.equal(await link.isVisible(), embedded)
  if (!embedded) await summary.click()
  assert.equal(await link.inputValue(), publicLink)
  assert.ok(await offer.getByRole('button', { name: 'Copy link', exact: true }).isVisible())
  if (!embedded) await summary.click()
}

async function checkCompactOffer(offer, { busy = false, message = '' } = {}) {
  const action = busy ? 'Installing…' : 'Install app'
  const button = offer.getByRole('button', { name: action, exact: true })
  await button.waitFor()
  assert.equal(await button.isDisabled(), busy)
  assert.ok(await offer.getByRole('heading', { name: 'Install Queens', exact: true }).isVisible())
  assert.ok(await offer.getByText(installDescription, { exact: true }).isVisible())
  assert.deepEqual(await offer.getByRole('button').allTextContents(), [action, 'Not now'])
  assert.equal(await offer.getByLabel('Game link').count(), 0)
  assert.equal(await offer.locator('details, ol').count(), 0)
  assert.deepEqual((await offer.getByRole('status').allTextContents()).filter(Boolean), message ? [message] : [])
  assert.doesNotMatch(await offer.innerText(), /Installation help|Safari|Chrome|Add to Home Screen|Open in browser|Copy the game link/i)
}

async function openInstall(page) {
  const action = page.getByRole('button', { name: 'Install Queens', exact: true })
  await action.waitFor()
  assert.equal(await page.getByRole('dialog', { name: 'Install Queens' }).isVisible(), false)
  await action.click()
}

async function reopenFromSettings(page, offer) {
  await offer.getByRole('button', { name: 'Not now' }).click()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Install Queens' }).click()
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
    name: 'unmarked iPhone launch referred by the Dashboard with host standalone mode',
    system: 'iOS', ua: iphone, hash: 'tab=court', referer: 'https://games.chrisawad.com/',
    api: { standalone: true, marker: 'listed' },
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
      const response = await page.goto(entry, { waitUntil: 'domcontentloaded', referer: scenario.referer })
      assert.equal(response.status(), 200)
      await page.locator('[data-index="0"]').waitFor({ timeout: 60000 })
      await page.waitForFunction(() => !document.hidden, undefined, { timeout: 60000 })
        await openInstall(page)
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
      await page.getByRole('button', { name: /^Standard\b/ }).click()
      const cell = page.locator('[data-index="0"]')
      await cell.click()
      assert.equal(await cell.getAttribute('data-mark'), 'x')
      const settings = page.getByRole('button', { name: 'Settings' })
      await settings.press('Enter')
      await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Install Queens' }).press('Enter')
      await checkMobileDirections(offer, scenario.system)
      assert.equal(await offer.evaluate(dialog => dialog.contains(document.activeElement)), true)
      await dismiss.press('Enter')
      await offer.waitFor({ state: 'hidden' })
      assert.equal(await settings.evaluate(button => document.activeElement === button), true)
      await page.reload()
      assert.equal(await offer.isVisible(), false)
      await cell.click()
      assert.equal(await cell.getAttribute('data-mark'), 'queen')
      await page.getByRole('button', { name: 'Undo' }).click()
      assert.equal(await cell.getAttribute('data-mark'), 'x')
      assert.equal(await offer.isVisible(), false)
      assert.equal(page.url(), entry)
      await page.goto(gameEntry('tab=court'))
      assert.equal(await offer.isVisible(), false)
      const dashboardReturn = gameEntry('tab=court&from=games-dashboard&color=violet')
      await page.goto(dashboardReturn)
      assert.equal(await offer.isVisible(), false)
      await page.getByRole('button', { name: 'Settings', exact: true }).click()
      await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Install Queens' }).click()
      await checkMobileDirections(offer, scenario.system)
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

test('a successful native install closes the dialog and removes the install action from Settings', async t => {
  const context = await browser.newContext()
  t.after(() => context.close())
  await context.addInitScript(suppressBrowserPrompt)
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'getInstalledRelatedApps', { value: async () => [] })
    Object.defineProperty(navigator, 'install', { value: async () => { window.installerCalled = true } })
  })
  const page = await context.newPage()
  await page.goto(base)
  await openInstall(page)
  const offer = page.getByRole('dialog', { name: 'Install Queens' })
  await checkCompactOffer(offer)
  await offer.getByRole('button', { name: 'Install app', exact: true }).click()
  await offer.waitFor({ state: 'hidden' })
  assert.equal(await page.evaluate(() => window.installerCalled), true)
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings.waitFor()
  assert.equal(await settings.getByRole('button', { name: 'Install Queens', exact: true }).count(), 0)
})

for (const [system, userAgent] of [['iOS', iphone], ['Android', android]]) {
  test('regular ' + system + ' offers the browser-specific steps with the game link initially collapsed', async t => {
    const context = await mobileContext(t, userAgent, {})
    const page = await context.newPage()
    await page.goto(base)
    await openInstall(page)
    await checkMobileDirections(page.getByRole('dialog', { name: 'Install Queens' }), system, { embedded: false })
  })
}

for (const [name, userAgent, instructions] of [
  ['Safari on Mac', ipad, 'In Safari, choose File → Add to Dock, then select Add.'],
  ['desktop Chrome', undefined, 'Open Queens in Chrome or Edge and choose the install option in the address bar or browser menu.'],
]) {
  test(name + ' shows desktop directions and offers a selectable link when copying is blocked', async t => {
    const context = await browser.newContext({ userAgent })
    t.after(() => context.close())
    await context.addInitScript(suppressBrowserPrompt)
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'install', { value: undefined })
      Object.defineProperty(navigator, 'getInstalledRelatedApps', { value: undefined })
      Object.defineProperty(navigator, 'clipboard', { value: undefined })
    })
    const page = await context.newPage()
    await page.goto(base)
    await openInstall(page)
    const offer = page.getByRole('dialog', { name: 'Install Queens' })
    await offer.getByText(instructions, { exact: true }).waitFor()
    const link = offer.getByLabel('Game link')
    assert.equal(await link.isVisible(), false)
    await offer.getByText('Copy the game link', { exact: true }).click()
    await offer.getByRole('button', { name: 'Copy link', exact: true }).click()
    await offer.getByText('Use your device’s Copy command to copy the selected link.', { exact: true }).waitFor()
    assert.equal(await link.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd)), publicLink)
  })
}

for (const outcome of ['dismissed', 'unavailable']) {
  test('Dashboard switches to the compact deferred offer and restores manual help when it is ' + outcome, async t => {
    const context = await mobileContext(t, android, {})
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    page.setDefaultNavigationTimeout(60000)
    await page.goto(gameEntry('from=games-dashboard'))
    await openInstall(page)
    const offer = page.getByRole('dialog', { name: 'Install Queens' })
    await offer.waitFor()
    await checkMobileDirections(offer, 'Android')
    await page.evaluate(outcome => {
      window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        prompt: async () => {
          window.nativePromptInvoked = true
          await new Promise(resolve => { window.releaseInstaller = resolve })
          if (outcome === 'unavailable') throw new DOMException('Unavailable', 'InvalidStateError')
        },
        userChoice: Promise.resolve({ outcome: 'dismissed' }),
      }))
    }, outcome)
    await checkCompactOffer(offer)
    await reopenFromSettings(page, offer)
    await checkCompactOffer(offer)
    await offer.getByRole('button', { name: 'Install app', exact: true }).click()
    await checkCompactOffer(offer, { busy: true })
    assert.equal(await page.evaluate(() => window.nativePromptInvoked), true)
    await page.evaluate(() => window.releaseInstaller())
    const message = outcome === 'dismissed' ? canceled : unavailable
    await offer.getByText(message, { exact: true }).waitFor()
    await checkMobileDirections(offer, 'Android')
    await reopenFromSettings(page, offer)
    await checkMobileDirections(offer, 'Android')
  })
}

for (const errorName of ['AbortError', 'NotAllowedError']) {
  test('embedded navigator.install handles ' + errorName + ' according to the remaining installer capability', async t => {
    const context = await browser.newContext({ userAgent: androidWebView })
    t.after(() => context.close())
    await context.addInitScript(suppressBrowserPrompt)
    await context.addInitScript(errorName => {
      window.installAttempts = 0
      Object.defineProperty(navigator, 'getInstalledRelatedApps', { value: async () => [] })
      Object.defineProperty(navigator, 'install', { value: async () => {
        if (++window.installAttempts > 1) return
        await new Promise(resolve => { window.releaseInstaller = resolve })
        throw new DOMException('Browser installer rejected the request', errorName)
      } })
    }, errorName)
    const page = await context.newPage()
    await page.goto(gameEntry('from=games-dashboard'))
    await openInstall(page)
    const offer = page.getByRole('dialog', { name: 'Install Queens' })
    const install = offer.getByRole('button', { name: 'Install app', exact: true })
    await checkCompactOffer(offer)
    await install.click()
    await checkCompactOffer(offer, { busy: true })
    await page.evaluate(() => window.releaseInstaller())
    if (errorName === 'AbortError') {
      await offer.getByText(canceled, { exact: true }).waitFor()
      await checkCompactOffer(offer, { message: canceled })
      await reopenFromSettings(page, offer)
      await checkCompactOffer(offer)
      await install.click()
      await offer.waitFor({ state: 'hidden' })
      assert.equal(await page.evaluate(() => window.installAttempts), 2)
    } else {
      await offer.getByText(unavailable, { exact: true }).waitFor()
      await checkMobileDirections(offer, 'Android')
      await page.evaluate(() => {
        window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
          prompt: async () => { window.deferredInstallerCalled = true },
          userChoice: Promise.resolve({ outcome: 'accepted' }),
        }))
      })
      await checkCompactOffer(offer)
      await install.click()
      await offer.waitFor({ state: 'hidden' })
      assert.equal(await page.evaluate(() => window.deferredInstallerCalled), true)
      assert.equal(await page.evaluate(() => window.installAttempts), 1)
    }
  })
}

test('history, fresh tabs and refocus keep installation on demand without interrupting play', async t => {
  // Exercise a restored document, not a fresh navigation.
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
  await openInstall(page)
  const offer = page.getByRole('dialog', { name: 'Install Queens' })
  const dismiss = offer.getByRole('button', { name: 'Not now' })
  await dismiss.click()
  await page.getByRole('button', { name: /^Standard\b/ }).click()
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
  const cell = page.locator('[data-index="0"]')
  await cell.click()
  assert.equal(await cell.getAttribute('data-mark'), 'x')

  const otherTab = await context.newPage()
  await otherTab.goto('data:text/html,<title>Other tab</title>')
  await otherTab.bringToFront()
  await otherTab.goto(base)
  await otherTab.locator('[data-index="0"][data-mark="x"]').waitFor()
  assert.equal(await otherTab.getByRole('dialog', { name: 'Install Queens' }).isVisible(), false)
  await otherTab.getByRole('button', { name: 'Settings', exact: true }).click()
  await otherTab.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Install Queens' }).click()
  await otherTab.getByRole('dialog', { name: 'Install Queens' }).getByRole('button', { name: 'Not now' }).click()
  await page.bringToFront()
  await otherTab.close()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Done' }).click()
  assert.equal(await offer.isVisible(), false)

  await page.goto('data:text/html,<title>Other page</title>')
  await page.goBack({ waitUntil: 'commit' })
  await page.waitForFunction(() => window.restoredFromHistory === true)
  assert.equal(await offer.isVisible(), false)
  assert.equal(await cell.getAttribute('data-mark'), 'x')
  await cell.click()
  assert.equal(await cell.getAttribute('data-mark'), 'queen')
  assert.equal(await offer.isVisible(), false)
})

test('a regular browser uses a compact native offer and preserves a deferred prompt for the next tap', async t => {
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
  await page.goto(base)
  await openInstall(page)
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
  await offer.getByText(canceled, { exact: true }).waitFor()
  await checkCompactOffer(offer, { message: canceled })
  await install.click()
  await offer.getByText(canceled, { exact: true }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.calls), ['native', 'deferred'])
  await checkMobileDirections(offer, 'Android', { embedded: false })
  await offer.getByRole('button', { name: 'Not now' }).click()
  await page.getByRole('button', { name: /^Standard\b/ }).click()
  await page.locator('[data-index="0"]').click()
  assert.equal(await page.locator('[data-index="0"]').getAttribute('data-mark'), 'x')
})

for (const [platform, userAgent] of [
  ['iOS', iphone],
  ['Android', android],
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
    await openInstall(frame)
    await offer.waitFor()
    await checkMobileDirections(offer, platform)
    await offer.getByRole('button', { name: 'Not now' }).click()
    await frame.getByRole('button', { name: /^Standard\b/ }).click()
    await frame.locator('[data-index="0"]').click()
    assert.equal(await frame.locator('[data-index="0"]').getAttribute('data-mark'), 'x')
    await page.locator('iframe').evaluate(el => el.contentWindow.location.reload())
    await frame.locator('[data-index="0"][data-mark="x"]').waitFor()
    assert.equal(await offer.isVisible(), false)
    await frame.getByRole('button', { name: 'Settings' }).click()
    await frame.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Install Queens' }).click()
    await checkMobileDirections(offer, platform)
  })
}
