import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const assets = 'dist/client/assets'
const html = await readFile('dist/client/index.html', 'utf8')
const files = await readdir(assets, { recursive: true })
let startup = 0
let js = 0
let css = 0
for (const file of files) {
  if (!file.endsWith('.js') && !file.endsWith('.css')) continue
  const bytes = gzipSync(await readFile(join(assets, file))).length
  if (file.endsWith('.css')) {
    css += bytes
  } else {
    js += bytes
    // Vite emits the entry and modulepreloads in HTML under its configured base.
    if (html.includes(`assets/${file.replaceAll('\\', '/')}`)) startup += bytes
  }
}

function check(label, bytes, budgetKiB) {
  if (!bytes) throw new Error(`Missing ${label} assets. Run pnpm build first.`)
  console.log(`${label}: ${(bytes / 1024).toFixed(1)} KiB gzip / ${budgetKiB} KiB`)
  if (bytes > budgetKiB * 1024) {
    console.error(`${label} exceeds its gzip budget. Review the added bytes before publishing.`)
    process.exitCode = 1
  }
}

check('Startup JS', startup, 85)
check('All JS', js, 100)
check('All CSS', css, 10)
