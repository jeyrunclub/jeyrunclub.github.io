// Service worker: install eligibility, offline, and Web Push.
// Network-first for HTML (so members always get the latest UI) with the last
// copy kept for when there is no connection; cache-first for immutable
// static assets.

const CACHE = 'jeyrun-v7';
const CORE = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];

// The member app, kept on the phone so it opens at the track with no signal.
// Each page's own scripts are read out of its HTML and cached with it.
const APP_PAGES = ['/app', '/app/login', '/app/news', '/app/profile', '/app/activity',
                   '/app/leaderboard', '/app/coach', '/app/event', '/app/pending'];

// One cache entry per page whatever the URL looked like: /app/news,
// /app/news/ and /app/profile?u=… are all the same document.
function pageKey(url) {
  const u = new URL(url, self.location.origin);
  return u.origin + (u.pathname.replace(/\/+$/, '') || '/');
}

// GitHub Pages answers /app/news with a redirect to /app/news/. A redirected
// response cannot be handed to a navigation (Safari refuses it), so the copy
// that is stored and served is rebuilt without that history.
async function clean(res) {
  if (!res.redirected) return res;
  const body = await res.blob();
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

// A page's HTML names only its entry scripts; the chunks they import (the
// Supabase client, shared components) are found by reading each script in
// turn. Hashed names never change content, so anything cached stays valid.
async function cacheAssetsOf(html, cache) {
  const seen = new Set();
  let queue = [...new Set(html.match(/\/_astro\/[^"'\s)>?#]+/g) || [])];
  while (queue.length && seen.size < 200) {
    const next = [];
    await Promise.all(queue.map(async (u) => {
      if (seen.has(u)) return;
      seen.add(u);
      let res = await cache.match(u);
      if (!res) {
        try {
          const r = await fetch(u);
          if (!r.ok) return;
          await cache.put(u, r.clone());
          res = r;
        } catch { return; }
      }
      if (!u.endsWith('.js')) return;
      const code = await res.text();
      for (const m of code.matchAll(/(?:from|import)\s*\(?\s*["']\.\/([^"']+\.js)["']/g)) {
        next.push('/_astro/' + m[1]);
      }
    }));
    queue = next;
  }
}

async function storePage(url, res, cache) {
  const copy = await clean(res.clone());
  if (!copy.ok) return;
  await cache.put(pageKey(url), copy.clone());
  const type = copy.headers.get('content-type') || '';
  if (type.includes('text/html')) await cacheAssetsOf(await copy.text(), cache);
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(CORE).catch(() => {});
    await Promise.all(APP_PAGES.map(async (p) => {
      try { await storePage(p, await fetch(p, { cache: 'no-store' }), cache); } catch {}
    }));
  })());
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Never intercept Supabase, GA, or other cross-origin API calls.
  if (url.origin !== self.location.origin) return;

  // The /app area always goes to the network first, past the browser's HTTP
  // cache: GitHub Pages sends max-age=600 on the HTML, which pinned members to
  // a ten-minute-old page pointing at a ten-minute-old bundle, so a shipped
  // fix looked like it had not shipped. The answer is kept, and served only
  // when the network cannot be reached — the pages hold no member data (that
  // comes from Supabase, after sign-in), so an old copy is safe to show.
  if (url.pathname.startsWith('/app')) {
    // The client-side router fetches documents with a plain fetch(), which is
    // neither mode 'navigate' nor Accept: text/html — so match on "this path
    // has no file extension" instead, which is every page and no asset.
    const isDocument = req.mode === 'navigate'
      || req.headers.get('accept')?.includes('text/html')
      || !/\.[a-z0-9]+$/i.test(url.pathname);
    if (isDocument) {
      // Stale-while-revalidate. The /app pages are shells — the member's data
      // comes from Supabase after they load — so a copy from the last visit
      // is safe to show at once, and waiting a round trip from Tehran for a
      // fresh one was most of the pause on every tab switch. The fresh copy
      // is fetched behind it (past the HTTP cache) and used next time, so a
      // deploy reaches members one navigation later.
      event.respondWith((async () => {
        const cache = await caches.open(CACHE);
        const cached = await cache.match(pageKey(req.url));
        const fresh = (async () => {
          const res = await fetch(req, { cache: 'no-store' }).catch(() => fetch(req));
          if (res.ok) await storePage(req.url, res.clone(), cache);
          return res;
        })();
        if (cached) {
          event.waitUntil(fresh.catch(() => {}));
          return cached;
        }
        try { return await fresh; }
        catch {
          return (await cache.match(pageKey('/app'))) || Response.error();
        }
      })());
    }
    return;
  }

  // HTML: network-first, fall back to cache.
  if (req.headers.get('accept')?.includes('text/html')) {
    event.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        return res;
      }).catch(() => caches.match(req).then((r) => r || caches.match('/')))
    );
    return;
  }

  // Static assets: cache-first.
  event.respondWith(
    caches.match(req).then((cached) =>
      cached ||
      fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
    )
  );
});

// ---------- Web Push ----------
// The payload is encrypted end to end: the push service that carries it can
// see the endpoint but not the words. Everything shown here comes out of the
// message, not out of a fetch, so it works with the app closed and offline.
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch {}
  event.waitUntil(self.registration.showNotification(data.title || 'جیران', {
    body:  data.body || '',
    icon:  '/icons/apple-touch-icon.png',
    badge: '/images/favicon.png',
    dir:   'rtl',
    lang:  'fa',
    tag:   data.href || '/app',   // one per destination, so ten comments are one line
    renotify: true,
    // Android shows this full width under the text; iOS ignores it, which is
    // why nothing here depends on it.
    image: data.image || undefined,
    data:  { href: data.href || '/app' },
  }));
});

// Focus a window that is already open rather than piling up new ones.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const href = (event.notification.data && event.notification.data.href) || '/app';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin) {
        await c.focus();
        return c.navigate(href).catch(() => {});
      }
    }
    return self.clients.openWindow(href);
  })());
});
