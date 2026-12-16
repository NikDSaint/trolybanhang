/* AutoSell FB Studio — service worker
   Mỗi lần sửa index.html chỉ cần tăng số ở APP_CACHE là máy tải bản mới.
   Trang app: luôn đi mạng trước (sửa xong là thấy ngay), mất mạng mới lấy bản lưu.
   Thư viện ngoài (Tailwind, Font Awesome, Inter): lấy bản lưu trước cho mở nhanh. */

const APP_CACHE = "autosell-v1";
const LIB_CACHE = "autosell-lib-v1";
const SHELL = ["./", "./index.html", "./manifest.json"];

// Các máy chủ thư viện — lưu lại để lần mở sau không phải tải lại
const LIB_HOSTS = [
  "cdn.tailwindcss.com",
  "cdnjs.cloudflare.com",
  "fonts.googleapis.com",
  "fonts.gstatic.com"
];

// Firebase / Firestore — dữ liệu sống, không bao giờ lưu
const LIVE_HOSTS = [
  "firestore.googleapis.com",
  "identitytoolkit.googleapis.com",
  "securetoken.googleapis.com",
  "www.googleapis.com",
  "firebaseinstallations.googleapis.com"
];

self.addEventListener("install", e => {
  e.waitUntil(
    caches.open(APP_CACHE)
      .then(c => Promise.allSettled(SHELL.map(u => c.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(
        ks.filter(k => k !== APP_CACHE && k !== LIB_CACHE).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;

  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // Dữ liệu Firebase: để nguyên, đi thẳng ra mạng
  if (LIVE_HOSTS.indexOf(url.hostname) !== -1) return;

  // Thư viện ngoài: lấy bản lưu trước, đồng thời âm thầm tải bản mới cho lần sau
  if (LIB_HOSTS.indexOf(url.hostname) !== -1) {
    e.respondWith(
      caches.open(LIB_CACHE).then(c =>
        c.match(req).then(hit => {
          const net = fetch(req).then(res => {
            if (res && (res.ok || res.type === "opaque")) c.put(req, res.clone()).catch(() => {});
            return res;
          }).catch(() => hit);
          return hit || net;
        })
      )
    );
    return;
  }

  // Cùng tên miền (app của mình): ưu tiên mạng để luôn chạy bản mới nhất
  if (url.origin === location.origin) {
    e.respondWith(
      fetch(req)
        .then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(APP_CACHE).then(c => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() =>
          caches.match(req).then(r => r || caches.match("./index.html"))
        )
    );
  }
  // Ảnh sản phẩm và mọi thứ khác: không đụng vào, tránh phình bộ nhớ máy
});

// Cho phép app bảo service worker nhảy sang bản mới ngay
self.addEventListener("message", e => {
  if (e.data === "skip-waiting") self.skipWaiting();
});
