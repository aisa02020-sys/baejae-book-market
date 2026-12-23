/* 배재북장 서비스 워커 — 앱 셸 캐싱, API/Supabase는 캐시하지 않음 */
const CACHE = "baejae-bookjang-v1";
const SHELL = ["/", "/index.html", "/styles.css", "/app.js", "/config.js", "/pwa.js", "/manifest.webmanifest"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  // API, Supabase, 외부 도메인은 네트워크로만
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  if (e.request.mode === "navigate") {
    // 페이지는 네트워크 우선, 오프라인이면 캐시된 셸
    e.respondWith(
      fetch(e.request).catch(() => caches.match("/index.html"))
    );
    return;
  }

  // 정적 파일은 캐시 우선 + 백그라운드 갱신
  e.respondWith(
    caches.match(e.request).then((hit) => {
      const net = fetch(e.request).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
