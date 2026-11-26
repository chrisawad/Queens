const scope = self.registration.scope
const prefix = 'queens:' + scope + ':'
const cacheName = prefix + '__REVISION__'
const shell = new URL('index.html', scope).href
const urls = new Set(__FILES__.map(path => new URL(path, scope).href))

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(Array.from(urls, url => new Request(url, { cache: 'reload' })))
  ))
})

self.addEventListener('message', event => {
  if (event.data?.type === 'ACTIVATE_UPDATE') event.waitUntil(self.skipWaiting())
})

// Let open puzzles finish on their current version before retiring its assets.
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== cacheName)
      .map(name => caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  let key = url.href
  if (request.mode === 'navigate') {
    url.search = ''
    if (url.href !== scope && url.href !== shell) return
    key = shell
  }
  if (urls.has(key)) {
    event.respondWith(caches.open(cacheName).then(async cache =>
      (await cache.match(key)) ?? fetch(request)
    ))
  }
})
