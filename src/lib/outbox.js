// Writes made without a connection, kept on the phone until there is one.
//
// A member at the track with no signal can still tick the session, write how
// it went, add photos, like and comment. Each change is stored in IndexedDB
// (photos are blobs, which localStorage cannot hold) and sent in order when
// the browser says it is back online, when the app opens, and every so often
// while anything is waiting.
//
// Ticks and notes for the same day are merged into one entry, so ten taps
// offline are one write online. A change the server refuses (not a network
// failure) is dropped rather than retried forever, and the app is told.

import { supabase } from './supabase.js';
import { saveDayLog, saveCheckin } from './plan.js';
import { addActivityPhoto, addActivityComment, setActivityLike } from './activities.js';

const DB = 'jeyrun-outbox';
const STORE = 'ops';
export const OUTBOX_EVENT = 'jeyrun:outbox';

function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore(STORE, { keyPath: 'key' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function tx(mode, fn) {
  const db = await open();
  return await new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    let out;
    Promise.resolve(fn(store)).then((v) => { out = v; });
    t.oncomplete = () => { db.close(); res(out); };
    t.onerror = () => { db.close(); rej(t.error); };
  });
}

const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export async function pending(owner) {
  try {
    const all = await tx('readonly', (s) => req(s.getAll()));
    return (all || []).filter((o) => !owner || o.owner === owner).sort((a, b) => a.at - b.at);
  } catch { return []; }
}

async function putOp(op) {
  await tx('readwrite', (s) => req(s.put(op)));
  announce();
}

async function removeOp(key) {
  await tx('readwrite', (s) => req(s.delete(key)));
}

function announce(detail = {}) {
  try { window.dispatchEvent(new CustomEvent(OUTBOX_EVENT, { detail })); } catch {}
}

export function isOffline() {
  try { return navigator.onLine === false; } catch { return false; }
}

// A network failure, as opposed to the server saying no.
function networkError(err) {
  if (!err) return false;
  if (isOffline()) return true;
  const m = String(err.message || err);
  return /fetch|network|load failed|timeout|ERR_/i.test(m) || err.status === 0;
}

// ---------- queueing ----------

// Tick / note for one day. Fields merge with anything already waiting for it.
export async function queueDayLog(owner, day, fields) {
  const key = `log:${owner}:${day}`;
  const prev = (await pending(owner)).find((o) => o.key === key);
  await putOp({ key, owner, kind: 'log', day, fields: { ...(prev?.fields || {}), ...fields }, at: prev?.at || Date.now() });
}

export async function queuePhoto(owner, day, file) {
  const key = `photo:${owner}:${day}:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`;
  await putOp({ key, owner, kind: 'photo', day, blob: file, type: file.type, at: Date.now() });
  return key;
}

export async function dropQueued(key) {
  await removeOp(key);
  announce();
}

export async function queueComment(owner, logId, body, id, isPrivate = false) {
  await putOp({ key: `comment:${id}`, owner, kind: 'comment', logId, body, id, private: !!isPrivate, at: Date.now() });
}

// The private half of a day. Merges like the log itself.
export async function queueCheckin(owner, day, fields) {
  const key = `checkin:${owner}:${day}`;
  const prev = (await pending(owner)).find((o) => o.key === key);
  await putOp({ key, owner, kind: 'checkin', day, fields: { ...(prev?.fields || {}), ...fields }, at: prev?.at || Date.now() });
}

// Like/unlike: only the last state matters.
export async function queueLike(owner, logId, on) {
  await putOp({ key: `like:${owner}:${logId}`, owner, kind: 'like', logId, on, at: Date.now() });
}

// ---------- one write, online or not ----------

// Save fields on a day's log now if we can, or keep them for later. Returns
// the saved row ({ data }), or { queued: true } when it is waiting, or an
// error the server gave.
export async function writeDayLog(owner, day, fields) {
  if (!isOffline()) {
    const { data, error } = await saveDayLog(supabase, owner, day, fields);
    if (!error) return { data, queued: false, error: null };
    if (!networkError(error)) return { data: null, queued: false, error };
  }
  await queueDayLog(owner, day, fields);
  return { data: null, queued: true, error: null };
}

// The private half of a day, online or not. Creates the log row first if
// there is none yet (a missed session has nothing else to hang it on).
export async function writeCheckin(owner, day, logId, fields) {
  if (!isOffline()) {
    let id = logId;
    if (!id) {
      const { data, error } = await saveDayLog(supabase, owner, day, {});
      if (error) {
        if (!networkError(error)) return { data: null, logId: null, queued: false, error };
      } else id = data?.id;
    }
    if (id) {
      const { data, error } = await saveCheckin(supabase, owner, id, fields);
      if (!error) return { data, logId: id, queued: false, error: null };
      if (!networkError(error)) return { data: null, logId: id, queued: false, error };
    }
  }
  await queueCheckin(owner, day, fields);
  return { data: null, logId: logId || null, queued: true, error: null };
}

// ---------- sending ----------

let flushing = null;

export function flush(owner) {
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0;
    const failed = [];
    for (const op of await pending(owner)) {
      if (isOffline()) break;
      let error = null;
      try {
        error = await send(op);
      } catch (e) { error = e; }
      if (error && networkError(error)) break;           // try again later
      await removeOp(op.key);
      if (error) failed.push(op.kind); else sent++;
    }
    announce({ sent, failed });
    return { sent, failed };
  })().finally(() => { flushing = null; });
  return flushing;
}

async function send(op) {
  if (op.kind === 'log') {
    const { error } = await saveDayLog(supabase, op.owner, op.day, op.fields);
    return error;
  }
  if (op.kind === 'photo') {
    const { data, error } = await saveDayLog(supabase, op.owner, op.day, {});
    if (error || !data?.id) return error || new Error('no log');
    const file = op.blob instanceof File ? op.blob : new File([op.blob], 'photo.jpg', { type: op.type || 'image/jpeg' });
    const { error: upErr } = await addActivityPhoto(supabase, op.owner, data.id, op.day, file, (data.photos || []).length);
    return upErr;
  }
  if (op.kind === 'checkin') {
    const { data, error } = await saveDayLog(supabase, op.owner, op.day, {});
    if (error || !data?.id) return error || new Error('no log');
    const { error: err } = await saveCheckin(supabase, op.owner, data.id, op.fields);
    return err;
  }
  if (op.kind === 'comment') {
    const { error } = await addActivityComment(supabase, op.logId, op.owner, op.body, op.id, op.private);
    // Sent once already and the answer was lost: the row is there.
    if (error && /duplicate key/i.test(error.message || '')) return null;
    return error;
  }
  if (op.kind === 'like') {
    const { error } = await setActivityLike(supabase, op.logId, op.owner, op.on);
    return error;
  }
  return null;
}

// Started once per page: send now, on reconnect, and every 30s while waiting.
let started = '';
export function startOutbox(owner) {
  if (!owner || started === owner || typeof window === 'undefined') return;
  started = owner;
  const go = () => { if (!isOffline()) flush(owner); };
  window.addEventListener('online', go);
  setInterval(async () => { if ((await pending(owner)).length) go(); }, 30000);
  go();
}
