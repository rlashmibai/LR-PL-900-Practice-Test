// Minimal service worker: caches the app shell so the site is installable
// and works offline for a repeat visitor. Bump CACHE_NAME when app files change
// to force clients to pick up the new version.
const CACHE_NAME = "pl900-shell-v145";
// Question pictures. Kept across releases so they are not downloaded again each time.
const PICTURE_CACHE = "pl900-pictures";
const APP_SHELL = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./questions.json",
  "./manifest.json",
  "./get-certified-banner.png",
  "./PL90-Fundamentals-Power-Platform.png",
  "./images/profile.webp",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      // cache.addAll() respects the browser's normal HTTP cache by default, which
      // can silently re-cache a stale response into the SW cache. {cache: "reload"}
      // forces each app-shell file to be fetched fresh from the network on install.
      .then((cache) =>
        Promise.all(APP_SHELL.map((url) => fetch(url, { cache: "reload" }).then((res) => cache.put(url, res))))
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      // Other sites on this web address (PL-300) keep their own caches: only
      // remove old PL-900 ones.
      .then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith("pl900-shell-") && k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

// The installed app asks for every question picture to be saved, so explanations
// still show them offline. Pictures already saved are skipped.
async function savePictures() {
  const shell = await caches.open(CACHE_NAME);
  const questions = (await shell.match("./questions.json")) || (await fetch("questions.json"));
  const text = await questions.text();
  const names = [...new Set(text.match(/images\/[\w.-]+\.(?:png|jpe?g|webp|gif|svg)/g) || [])];
  const cache = await caches.open(PICTURE_CACHE);
  for (const name of names) {
    if (await cache.match(name)) continue;
    try {
      const res = await fetch(name);
      if (res.ok) await cache.put(name, res);
    } catch (err) {
      // Connection dropped: the rest are picked up the next time the app opens.
    }
  }
}

self.addEventListener("message", (event) => {
  if (event.data === "save-pictures") event.waitUntil(savePictures());
});

// Network-first for questions.json and question pictures (so changes show up
// promptly), cache-first for everything else in the app shell.
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== location.origin) return;

  if (url.pathname.endsWith("questions.json")) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          return res;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  // A picture seen once is kept, so it also shows offline.
  if (url.pathname.includes("/images/")) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(PICTURE_CACHE).then((cache) => cache.put(event.request, copy));
          }
          return res;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
