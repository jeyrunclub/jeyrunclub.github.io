// The app's own navigation.
//
// /app is one React app that stays loaded: moving between screens changes
// the URL with history.pushState and swaps the screen in memory — no page
// request, no re-parse, no rebuilt header. Every /app/* URL still exists as a
// real page (they all boot this same app), so a reload, a shared link or a
// notification lands where it should.

export const NAV_EVENT = 'jeyrun:navigate';

let spa = false;
export function enableSpa() { spa = true; }

export function isAppPath(href) {
  try {
    const u = new URL(href, window.location.origin);
    return u.origin === window.location.origin && /^\/app(\/|$)/.test(u.pathname);
  } catch { return false; }
}

// Normalise /app/news/ → /app/news, keeping the query.
export function appUrl(href) {
  const u = new URL(href, window.location.origin);
  const path = u.pathname.replace(/\/+$/, '') || '/';
  return path + u.search + u.hash;
}

export function navigate(href, { replace = false } = {}) {
  if (!spa || !isAppPath(href)) {
    if (replace) window.location.replace(href); else window.location.assign(href);
    return;
  }
  const to = appUrl(href);
  const here = appUrl(window.location.href);
  if (to !== here) {
    if (replace) history.replaceState({}, '', to); else history.pushState({}, '', to);
  }
  window.dispatchEvent(new CustomEvent(NAV_EVENT));
}
