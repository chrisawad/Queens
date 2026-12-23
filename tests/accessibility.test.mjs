import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import AxeBuilder from '@axe-core/playwright'
import { chromium } from 'playwright-core'

const base = process.env.QUEENS_URL || 'http://localhost:8085/'
const executablePath = process.env.CHROMIUM_PATH || [
  '/usr/bin/chromium',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync)

async function scan(page, screen) {
  await page.evaluate(() => document.fonts.ready)
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  const findings = violations.flatMap(rule => rule.nodes.map(node =>
    `${rule.id} at ${node.target.join(' ')}: ${node.failureSummary}`))
  assert.deepEqual(findings, [], `Accessibility violations on ${screen}\n${findings.join('\n')}`)
}

test('accessible chooser, board, settings, and leaderboard dialogs', async t => {
  const browser = await chromium.launch({ executablePath, args: ['--disable-dev-shm-usage'] })
  t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)

  // Use predictable results without adding players or scores to the preview.
  await page.route('**/api/leaderboard/history?*', route => route.fulfill({ json: {
    boards: [{
      board: 42, seed: 10, activity: 1700000000000, elapsedMs: 35120, rank: 2, total: 2,
      promoted: 0, publisherName: 'Luna', hasPublisher: 1,
    }],
    next: null,
  } }))
  await page.route('**/api/leaderboard/boards/42?*', route => route.fulfill({ json: {
    board: 42, total: 2, entries: [
      { rank: 1, name: 'Luna', elapsedMs: 30903, mine: 0, opening: 1, total: 2 },
      { rank: 2, name: 'Dawn', elapsedMs: 35120, mine: 1, opening: 0, total: 2 },
    ],
  } }))

  await page.goto(base)
  const install = page.getByRole('dialog', { name: 'Install Queens' })
  await page.getByRole('button', { name: 'Install Queens', exact: true }).click()
  await install.waitFor()
  await scan(page, 'install')
  await install.getByRole('button', { name: 'Not now' }).click()
  const standard = page.getByRole('button', { name: /^Standard\b/ })
  await standard.waitFor()
  await scan(page, 'chooser')
  await standard.click()
  await page.locator('.cell[data-index="0"]').press('Space')
  await page.locator('.cell[data-index="0"][data-mark="x"]').waitFor()
  await scan(page, 'board')
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.waitFor()
  await scan(page, 'settings')
  await settings.getByRole('button', { name: 'Leaderboard history' }).click()
  const entry = page.getByRole('button', { name: /Promoted by Luna/ })
  await entry.waitFor()
  await scan(page, 'history')
  await entry.click()
  await page.getByRole('rowheader', { name: /Dawn/ }).waitFor()
  await scan(page, 'standings')
  await page.getByRole('button', { name: 'Challenge', exact: true }).click()
  await page.getByRole('img', { name: /QR code/ }).waitFor()
  await scan(page, 'challenge')
})
