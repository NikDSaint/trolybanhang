/* Service worker: cho phép cài app và dùng offline.
   Tăng CACHE lên v3, v4... mỗi lần anh sửa index.html để máy tải bản mới. */
const CACHE = "dangbai-v3";
const SHELL = ["./", "./index.html", "./manifest.json"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Firestore / Firebase SDK: luôn đi mạng, không cache.
  if (/gstatic\.com|googleapis\.com|firebaseio\.com/.test(url.hostname)) return;

  // Cùng origin: ưu tiên mạng, hỏng mạng thì lấy cache (network-first).
  if (url.origin === location.origin) {
    e.respondWith(
      fetch(req)
        .then(res => {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match(req).then(r => r || caches.match("./index.html")))
    );
  }
});
