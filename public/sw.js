// Offline app shell. Pages come from the network first, so a new build is never hidden by the cache;
// hashed build files never change, so they come from the cache first.
const CACHE = 'bolti-bahi-v1'
const ASSETS = new URL('assets/', self.registration.scope).href

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(self.registration.scope)))
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  )
})

async function keep(request, response) {
  if (response.ok) {
    const copy = response.clone()
    const cache = await caches.open(CACHE)
    await cache.put(request, copy)
  }
  return response
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return
  if (request.url.startsWith(ASSETS)) {
    event.respondWith(caches.match(request).then((hit) => hit ?? fetch(request).then((r) => keep(request, r))))
  } else {
    event.respondWith(
      fetch(request)
        .then((r) => keep(request, r))
        .catch(async () => (await caches.match(request)) ?? (await caches.match(self.registration.scope)) ?? Response.error()),
    )
  }
})
