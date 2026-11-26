import { createHash } from 'node:crypto'
import { readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'

const output = 'dist/client'
const manifestPath = join(output, 'manifest.webmanifest')
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
manifest.id = process.env.VITE_BASE_PATH || '/'
// Chromium checks the fully qualified ID when detecting an installed web app.
// The nginx preview resolves its origin at request time, including the mapped port.
manifest.related_applications[0].id = process.env.PAGES_BASE_URL
  ? new URL(manifest.id, process.env.PAGES_BASE_URL).href
  : manifest.id
const mask = manifest.icons.find(icon => icon.purpose === 'maskable')
const original = join(output, mask.src)
const iconHash = createHash('sha256').update(await readFile(original)).digest('hex').slice(0, 10)
mask.src = mask.src.replace('.png', `.${iconHash}.png`)
await rename(original, join(output, mask.src))
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n')

const entries = await readdir(output, { recursive: true, withFileTypes: true })
const files = entries.filter(entry => entry.isFile() && entry.name !== 'sw.js')
  .map(entry => relative(output, join(entry.parentPath, entry.name)).split(sep).join('/'))
  .sort()
const template = await readFile(new URL('./worker.js', import.meta.url), 'utf8')
const revision = createHash('sha256').update(template)
for (const file of files) revision.update(file).update(await readFile(join(output, file)))
const worker = template.replace('__REVISION__', revision.digest('hex').slice(0, 16))
  .replace('__FILES__', JSON.stringify(files))
await writeFile(join(output, 'sw.js'), worker)
