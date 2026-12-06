// A tiny stale-while-revalidate cache for the app's per-page reads.
//
// With client-side routing the module scope survives a page change, so the
// profile that every page asks for — and which changes about once a season —
// no longer costs a round trip on each switch. Measured: a switch was
// 400–800ms of Supabase calls after the document had already arrived.
//
// localStorage backs it, so a hard reload is warm and — the point of it — the
// app still opens with the last thing it saw when there is no connection at
// all. Nothing here is a source of truth: every hit still revalidates in the
// background when online, and a write elsewhere in the app calls drop() or
// put().

const mem = new Map();
const PREFIX = 'jeyrun.c.';

// localStorage when the browser allows it, sessionStorage otherwise.
// clearAll() wipes both, so nothing from before the move is left behind.
const store = (() => {
  try { localStorage.setItem('jeyrun.probe', '1'); localStorage.removeItem('jeyrun.probe'); return localStorage; }
  catch { try { return sessionStorage; } catch { return null; } }
})();

function online() {
  try { return navigator.onLine !== false; } catch { return true; }
}

// Whose data is in here.
//
// Without this, signing out and signing in as someone else left the previous
// member's profile, week, streak and feed sitting in storage under the
// same key names — and the next person to use the phone read them. Every
// entry is stamped, every read checks, and both sign-in and sign-out wipe the
// lot. Three defences because one of them being wrong is somebody seeing
// another member's training.
let owner = '';

export function setCacheOwner(id) {
  const next = String(id || '');
  if (next === owner) return;
  owner = next;
  mem.clear();
}

export function clearAll() {
  owner = '';
  mem.clear();
  try {
    for (const s of [localStorage, sessionStorage]) {
      for (const k of Object.keys(s)) {
        if (k.startsWith(PREFIX)) s.removeItem(k);
      }
    }
  } catch {}
}

function read(key) {
  const hit = mem.get(key);
  if (hit) return hit.owner === owner ? hit : null;
  try {
    const raw = store?.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed.owner !== owner) return null;   // somebody else's
    mem.set(key, parsed);
    return parsed;
  } catch { return null; }
}

function write(key, value) {
  const entry = { at: Date.now(), owner, value };
  mem.set(key, entry);
  try { store?.setItem(PREFIX + key, JSON.stringify(entry)); }
  catch {
    // Full: the oldest entries go first, then try once more.
    try {
      const keys = Object.keys(store).filter((k) => k.startsWith(PREFIX));
      const aged = keys.map((k) => [k, JSON.parse(store.getItem(k) || '{}').at || 0])
        .sort((a, b) => a[1] - b[1]);
      for (const [k] of aged.slice(0, Math.ceil(aged.length / 2))) store.removeItem(k);
      store.setItem(PREFIX + key, JSON.stringify(entry));
    } catch {}
  }
}

// Replace what is cached under a key — after a local change that should be
// seen on the next visit even if the network never answers.
export function put(key, value) {
  if (value === undefined || value === null) return;
  write(key, value);
}

export function peek(key) {
  return read(key)?.value;
}

export function drop(key) {
  mem.delete(key);
  try { store?.removeItem(PREFIX + key); } catch {}
}

// Returns [value, revalidating]. `onFresh` is called if the background read
// produced something different from what was handed back.
export async function swr(key, loader, { maxAge = 30000, onFresh } = {}) {
  const hit = read(key);
  const fresh = hit && Date.now() - hit.at < maxAge;

  if (hit) {
    // Hand back what we have, then check behind the reader's back. Offline
    // there is nothing to check against, and a failed read must not replace
    // the last good copy with an empty one.
    if (!fresh && online()) {
      loader().then((value) => {
        if (value === undefined || value === null) return;
        write(key, value);
        if (onFresh && JSON.stringify(value) !== JSON.stringify(hit.value)) onFresh(value);
      }).catch(() => {});
    }
    return hit.value;
  }

  const value = await loader();
  if (value !== undefined && value !== null && online()) write(key, value);
  return value;
}
