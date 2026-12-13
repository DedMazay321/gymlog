// Сеть в приоритете, кэш — запасной вариант для работы без интернета.
// При установке кэшируются только файлы самого приложения (быстро и надёжно),
// а фото упражнений докачиваются в фоне по одному по сигналу страницы: сбой одного файла ничего не ломает.
const CACHE = 'gymlog-v1';
const isImg = p => p.startsWith('img/');

const manifest = () => fetch('version.json', { cache: 'no-store' }).then(r => r.json());

self.addEventListener('install', e => {
  e.waitUntil(manifest()
    .then(v => {
      const paths = ['./', 'version.json', ...Object.keys(v.files).filter(p => !isImg(p))];
      return caches.open(CACHE).then(c => c.addAll(paths.map(p => new Request(p, { cache: 'no-cache' }))));
    })
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  // На GitHub Pages кэши общие для всех проектов владельца.
  e.waitUntil(self.clients.claim());
});

// Фоновая докачка фото: по 4 файла одновременно, уже скачанные пропускаются.
let prefetching = null;
async function prefetchImages() {
  const v = await manifest(), c = await caches.open(CACHE);
  const have = new Set((await c.keys()).map(r => new URL(r.url).pathname.split('/').pop()));
  const need = Object.keys(v.files).filter(p => isImg(p) && !have.has(p.split('/').pop()));
  let i = 0;
  const worker = async () => {
    while (i < need.length) {
      const p = need[i++];
      try { const r = await fetch(p); if (r.ok) await c.put(p, r); } catch (err) { /* нет сети — докачаем в следующий раз */ }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return need.length;
}
self.addEventListener('message', e => {
  if (e.data === 'prefetch') {
    prefetching = prefetching || prefetchImages().finally(() => { prefetching = null; });
    e.waitUntil(prefetching);
  }
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (!url.href.startsWith(self.registration.scope)) return;
  // Параметр проверки обновлений меняется при каждом нажатии, файл один.
  const key = url.pathname.endsWith('/version.json') ? 'version.json' : e.request;
  // Файлы приложения сверяем с сервером, фото достаточно обычного кэша.
  const network = fetch(e.request, url.pathname.includes('/img/') ? {} : { cache: 'no-cache' });
  e.waitUntil(network.then(res => {
    if (!res.ok) return;
    const copy = res.clone();
    return caches.open(CACHE).then(c => c.put(key, copy));
  }).catch(() => {}));
  e.respondWith(network.catch(() => caches.open(CACHE).then(c => c.match(key, { ignoreSearch: true }))));
});
