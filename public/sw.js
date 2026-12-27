// Ranbiki service worker: アプリシェルはキャッシュ優先、記事などのAPIはネットワーク優先（届かなければ前回分）
// キャッシュで代わりに返したときは x-ranbiki-offline ヘッダーを付け、画面に「接続できません」を出させる
const VERSION = "ranbiki-v6";
const SHELL = ["/", "/manifest.json", "/ranbiki.svg?v=kohaku", "/icons/192?v=kohaku", "/icons/512?v=kohaku"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const NETWORK_TIMEOUT_MS = 6000;
const CACHED_API = ["/api/articles", "/api/preferences", "/api/watchlist", "/api/reader", "/api/state"];

function markOffline(res) {
  const headers = new Headers(res.headers);
  headers.set("x-ranbiki-offline", "1");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function networkFirst(request, { flag }) {
  const cache = await caches.open(VERSION);
  // Tailscale が切れていると接続が長く固まるので、一定時間でキャッシュに切り替える（通信自体は続けてキャッシュを更新）
  const network = fetch(request).then((res) => {
    if (res.ok) cache.put(request, res.clone());
    return res;
  });
  network.catch(() => {}); // キャッシュで返した後に失敗しても未処理の例外にしない
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), NETWORK_TIMEOUT_MS));
  try {
    const res = await Promise.race([network, timeout]);
    if (res) return res;
  } catch {
    /* キャッシュへ */
  }
  const cached = await cache.match(request);
  if (cached) return flag ? markOffline(cached) : cached;
  return network;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(VERSION);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((res) => {
      if (res.ok) cache.put(request, res.clone());
      return res;
    })
    .catch(() => cached);
  return cached || network;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (CACHED_API.includes(url.pathname)) {
    event.respondWith(networkFirst(request, { flag: true }));
  } else if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, { flag: false }));
  } else if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/art/")
  ) {
    event.respondWith(staleWhileRevalidate(request));
  }
});

// ------------------------------------------------------------------ 通知（Web Push）
// Mac mini の notify.py が送る { title, body, tag, url }。iOS では表示しないと購読が取り消されるので、必ず表示する
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Ranbiki";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      tag: data.tag || "ranbiki",
      icon: "/icons/192?v=kohaku",
      lang: "ja",
      data: { url: data.url || "/" },
    }),
  );
});

// 通知をタップしたら、開いている画面があればそれを前に出し、無ければ開く
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => new URL(c.url).origin === self.location.origin);
      if (open) {
        // 開き直さずに、通知が指す画面へ移ってもらう（AppShell が受け取る）
        open.postMessage({ type: "ranbiki-open", hash: new URL(target).hash });
        return open.focus();
      }
      return self.clients.openWindow(target);
    }),
  );
});
