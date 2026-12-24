/* 배재북장 서비스 워커 — 앱 셸은 네트워크 우선(배포 즉시 반영), 오프라인이면 캐시 */
const CACHE = "baejae-bookjang-v2";
const SHELL = ["/", "/index.html", "/styles.css", "/app.js", "/config.js", "/pwa.js", "/manifest.webmanifest"];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(SHELL.map((u) => fetch(u, { cache: "no-cache" }).then((res) => {
        if (res && res.status === 200) return c.put(u, res);
      }).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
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

  // HTML/CSS/JS 등 앱 셸: 네트워크 우선이라 배포가 바로 반영되고,
  // 오프라인일 때만 캐시로 연다. (이전 캐시 우선 방식은 새 CSS가 한 박자 늦게 보였음)
  e.respondWith(
    fetch(e.request, { cache: "no-cache" })
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })
        .then((hit) => hit || (e.request.mode === "navigate" ? caches.match("/index.html") : Response.error())))
  );
});
