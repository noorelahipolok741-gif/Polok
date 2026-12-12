const APP_CACHE_NAME = 'hadith-sharif-offline-v3';
const VOICE_CACHE_NAME = 'offline-voice-assets-v1';

const APP_SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon.svg',
  '/assets/aistudio/hadiths_seed_9ac6608a.json',
  '/assets/surah_al_imran.json',
  '/assets/surah_al_baqarah.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_CACHE_NAME).then((cache) => cache.addAll(APP_SHELL_ASSETS)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter(
            (key) =>
              key !== APP_CACHE_NAME &&
              key !== VOICE_CACHE_NAME &&
              key !== 'transformers-cache' &&
              key !== 'transformers-wasm-cache'
          )
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

async function fetchWithTimeout(request, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/')) return;

  // Voice models and ORT WASM files -> persistent VOICE_CACHE_NAME, CacheFirst
  if (url.pathname.startsWith('/models/') || url.pathname.startsWith('/ort/')) {
    event.respondWith(
      caches.match(request, { ignoreSearch: true }).then((cached) => {
        if (cached) return cached;
        return fetch(request)
          .then((response) => {
            if (response && response.status === 200) {
              const copy = response.clone();
              caches.open(VOICE_CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached || new Response('', { status: 503 }));
      })
    );
    return;
  }

  // Static JS/CSS bundles, JSON seeds, and Google Fonts -> CacheFirst
  if (
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com' ||
    url.pathname.startsWith('/assets/')
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request)
          .then((response) => {
            if (response && response.status === 200) {
              const copy = response.clone();
              caches.open(APP_CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);
      })
    );
    return;
  }

  // App navigation & HTML shell: fast network timeout (2.5s) then instant offline fallback
  if (url.origin === self.location.origin) {
    if (request.mode === 'navigate') {
      event.respondWith(
        fetchWithTimeout(request, 2500)
          .then((response) => {
            if (response && response.status === 200) {
              const copy = response.clone();
              caches.open(APP_CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() =>
            caches
              .match(request)
              .then((cached) => cached || caches.match('/index.html') || caches.match('/'))
          )
      );
      return;
    }

    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && response.status === 200) {
              const copy = response.clone();
              caches.open(APP_CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);

        return cached || networkFetch;
      })
    );
  }
});
