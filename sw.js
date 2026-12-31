// Service worker: האפליקציה נפתחת גם בלי אינטרנט. הנתונים נשמרים בטלפון ומסתנכרנים כשיש רשת.
const CACHE = 'kupa-v56';
const ASSETS = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/util.js', 'js/seed.js', 'js/store.js', 'js/calc.js', 'js/agenda.js',
  'js/importer.js', 'js/xlsx.js', 'js/advisor.js', 'js/charts.js', 'js/lock.js', 'js/goals.js', 'js/pdftable.js',
  'vendor/pdfjs/pdf.min.js', 'vendor/pdfjs/pdf.worker.min.js',
  'icons/sprout.svg', 'icons/sprout-192.png', 'icons/sprout-512.png', 'icons/sprout-180.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.hostname.includes('script.google')) return; // סנכרון תמיד ברשת
  if (url.origin === location.origin) {
    // קודם רשת (כדי לקבל עדכונים), ובלי רשת מהמטמון
    e.respondWith(
      fetch(e.request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      }).catch(() => caches.match(e.request).then((r) => r || caches.match('index.html')))
    );
  } else if (url.hostname.includes('fonts.')) {
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    })));
  }
});
