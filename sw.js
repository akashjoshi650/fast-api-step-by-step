// Service worker: caches the whole guide so it works offline.
const CACHE = "fastapi-stations-b616aec5cd";
const FILES = [
  "./",
  "app.js",
  "chapters/alembic.html",
  "chapters/async-background.html",
  "chapters/auth-jwt.html",
  "chapters/db-crud.html",
  "chapters/deploy.html",
  "chapters/fastapi-uvicorn.html",
  "chapters/forms-files-responses.html",
  "chapters/full-stack.html",
  "chapters/get-path-query.html",
  "chapters/headers-cookies.html",
  "chapters/job-ready.html",
  "chapters/middleware-cors-errors.html",
  "chapters/param-validation.html",
  "chapters/post-put-delete.html",
  "chapters/postgres-mysql.html",
  "chapters/production-extras.html",
  "chapters/protect-routes.html",
  "chapters/pydantic-models.html",
  "chapters/routers.html",
  "chapters/settings-structure.html",
  "chapters/sqlalchemy.html",
  "chapters/start-here.html",
  "chapters/status-codes.html",
  "chapters/testing.html",
  "chapters/users-hashing.html",
  "code.css",
  "demos.js",
  "fonts/figtree.woff2",
  "fonts/jbmono-400.woff2",
  "fonts/jbmono-600.woff2",
  "icons/apple-touch-icon.png",
  "icons/favicon-64.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/maskable-512.png",
  "index.html",
  "manifest.json",
  "manifest.webmanifest",
  "pwa.js",
  "search.json",
  "style.css",
  "vendor/bcrypt.min.js",
  "vendor/bcryptjs-LICENSE.txt",
  "vendor/sql-wasm-inline.js",
  "vendor/sql.js-LICENSE.txt"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;

  // Pages: try the network first (to pick up updates), fall back to the cached app shell.
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => caches.match("./", { ignoreSearch: true })));
    return;
  }

  // Everything else: cache first, then network (and remember it).
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(
      (hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
    )
  );
});
