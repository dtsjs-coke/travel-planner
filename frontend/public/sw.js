// 화면 파일만 저장한다. `/api`는 절대 저장하지 않는다(v2 명세 12.3).
// - 페이지: 네트워크 먼저. 새 배포가 바로 보인다. 연결이 안 되면 저장해 둔 것.
// - /assets/*: 이름에 해시가 있어 저장해 둔 것을 먼저 쓴다.
// - /fonts/*: 바뀌지 않으므로 저장해 둔 것을 먼저 쓴다. 글꼴을 바꾸면 파일 이름이나 CACHE를 바꾼다.
const CACHE = 'travel-shell-v1'
const PAGE = '/index.html'
const FONTS = ['/fonts/Pretendard-Regular.subset.woff2', '/fonts/Pretendard-Bold.subset.woff2']
const NAVIGATION_TIMEOUT_MS = 5000

const isHtml = (response) => (response.headers.get('content-type') || '').includes('text/html')

// 페이지가 쓰는 파일을 모두 받은 뒤에만 저장한 페이지를 바꾼다. 중간에 끊겨도 옛 화면이 온전히 남는다.
async function saveShell(response) {
  const cache = await caches.open(CACHE)
  const html = await response.clone().text()
  const previous = await cache.match(PAGE)
  if (previous && (await previous.text()) === html) return
  const assets = [...new Set(html.match(/\/assets\/[^"'\s)]+/g) || [])]
  await Promise.all(
    assets.map(async (path) => {
      if (await cache.match(path)) return
      const asset = await fetch(path)
      if (!asset.ok || isHtml(asset)) throw new Error(`asset failed: ${path}`)
      await cache.put(path, asset)
    }),
  )
  await cache.put(PAGE, response)
  const keys = await cache.keys()
  await Promise.all(
    keys
      .filter((request) => {
        const { pathname } = new URL(request.url)
        return pathname.startsWith('/assets/') && !assets.includes(pathname)
      })
      .map((request) => cache.delete(request)),
  )
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const response = await fetch(PAGE, { cache: 'no-cache' })
      if (!response.ok) throw new Error('shell unavailable')
      await saveShell(response)
      const cache = await caches.open(CACHE)
      await cache.addAll(['/favicon.svg', '/icons.svg']).catch(() => {})
      // 오프라인 첫 화면에서도 같은 글꼴. 못 받아도 설치는 한다.
      await cache.addAll(FONTS).catch(() => {})
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys()
      await Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)))
      await self.clients.claim()
    })(),
  )
})

async function handleNavigation(event) {
  const network = fetch(event.request).then((response) => {
    if (response.ok && isHtml(response)) {
      event.waitUntil(saveShell(response.clone()).catch(() => {}))
    }
    return response
  })
  event.waitUntil(network.catch(() => {}))
  const cached = await caches.match(PAGE)
  if (!cached) return network
  const timeout = new Promise((resolve) => setTimeout(() => resolve(cached), NAVIGATION_TIMEOUT_MS))
  return Promise.race([network.then((r) => (r.status >= 500 ? cached : r)), timeout]).catch(() => cached)
}

async function cacheFirst(request) {
  const cached = await caches.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok && !isHtml(response)) {
    const cache = await caches.open(CACHE)
    await cache.put(request, response.clone())
  }
  return response
}

async function networkFirst(request) {
  try {
    return await fetch(request)
  } catch (error) {
    const cached = await caches.match(request)
    if (cached) return cached
    throw error
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  // 캘린더 내보내기처럼 주소창으로 여는 /api도 건드리지 않는다.
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return

  if (request.mode === 'navigate') event.respondWith(handleNavigation(event))
  else if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/fonts/')) event.respondWith(cacheFirst(request))
  else event.respondWith(networkFirst(request))
})
