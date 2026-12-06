// Activities: a runner's logged days, as the club sees them.
//
// Reads go through definer functions (supabase/activities.sql) because a
// member may only select their own profiles row, and an activity without the
// runner's name is not much use. Each screen is one call: from Tehran a round
// trip is a few hundred milliseconds, so three small queries cost a second.

import { PHOTO_BUCKET, isoDate } from './plan.js';

const num = (v) => Number(v) || 0;

function shape(r) {
  return {
    ...r,
    photos: Array.isArray(r.photos) ? r.photos : [],
    likers: Array.isArray(r.likers) ? r.likers : [],
    last_comment: r.last_comment || null,
    like_count: num(r.like_count),
    comment_count: num(r.comment_count),
  };
}

// The club feed (no user), one runner's profile (user), or one activity (log).
/**
 * @param {any} supabase
 * @param {{ user?: string | null, log?: string | null, before?: string | null, beforeDay?: string | null, limit?: number }} [opts]
 */
export async function fetchActivities(supabase, opts = {}) {
  const { user = null, log = null, before = null, beforeDay = null, limit = 20 } = opts;
  const { data, error } = await supabase.rpc('activity_list', {
    p_user: user, p_log: log, p_before: before, p_before_day: beforeDay, p_limit: limit,
  });
  if (error) { console.error(error); return { rows: [], error }; }
  return { rows: (data || []).map(shape), error: null };
}

export async function fetchActivity(supabase, id) {
  const { rows, error } = await fetchActivities(supabase, { log: id, limit: 1 });
  return { activity: rows[0] || null, error };
}

// 1 Farvardin of the Persian year today is in, as 'YYYY-MM-DD'.
export function persianYearStart(from = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-US-u-ca-persian', { month: 'numeric', day: 'numeric' });
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  for (let i = 0; i < 370; i++) {
    const parts = Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value]));
    if (parts.month === '1' && parts.day === '1') break;
    d.setDate(d.getDate() - 1);
  }
  return isoDate(d);
}

export async function fetchMemberProfile(supabase, userId) {
  const { data, error } = await supabase.rpc('member_profile', {
    p_user: userId, p_year_start: persianYearStart(),
  });
  if (error) { console.error(error); return { profile: null, error }; }
  const r = (data || [])[0];
  if (!r) return { profile: null, error: null };
  return {
    profile: {
      ...r,
      done_total: num(r.done_total), done_week: num(r.done_week), done_4w: num(r.done_4w),
      done_year: num(r.done_year), planned_4w: num(r.planned_4w),
      done_planned_4w: num(r.done_planned_4w), photo_count: num(r.photo_count),
      done_days: r.done_days || [],
    },
    error: null,
  };
}

// ---------- comments and likes ----------

export async function fetchActivityThread(supabase, logId) {
  const { data, error } = await supabase.rpc('activity_thread', { p_log: logId });
  if (error) { console.error(error); return { comments: [], error }; }
  return { comments: data || [], error: null };
}

export async function fetchActivityLikers(supabase, logId) {
  const { data, error } = await supabase.rpc('activity_likers', { p_log: logId });
  if (error) { console.error(error); return []; }
  return data || [];
}

export async function addActivityComment(supabase, logId, authorId, body, id, isPrivate = false) {
  return await supabase.from('activity_comments')
    .insert({ ...(id ? { id } : {}), log_id: logId, author_id: authorId, body: body.trim(), private: !!isPrivate })
    .select().single();
}

export async function deleteActivityComment(supabase, id) {
  return await supabase.from('activity_comments').delete().eq('id', id);
}

// A like is a row keyed by (activity, user): liking twice is liking once.
export async function setActivityLike(supabase, logId, userId, on) {
  if (on) {
    return await supabase.from('activity_likes')
      .upsert({ log_id: logId, user_id: userId }, { onConflict: 'log_id,user_id', ignoreDuplicates: true });
  }
  return await supabase.from('activity_likes')
    .delete().eq('log_id', logId).eq('user_id', userId);
}

// ---------- photos ----------

export const MAX_PHOTOS = 6;

// { path: url } for every path, in one request — a feed of twenty activities
// with three photos each must not be sixty round trips.
//
// Signed links are kept in memory until shortly before they expire, so a
// screen the app comes back to shows its photos on the first frame instead of
// grey boxes while it asks for the same links again.
const signed = new Map(); // path -> { url, until }

/** @param {string[]} paths @returns {Record<string, string>} */
export function cachedSignedUrls(paths) {
  const now = Date.now();
  /** @type {Record<string, string>} */
  const out = {};
  for (const p of paths || []) {
    const hit = p && signed.get(p);
    if (hit && hit.until > now) out[p] = hit.url;
  }
  return out;
}

/** @param {any} supabase @param {string[]} paths @returns {Promise<Record<string, string>>} */
export async function signedSessionUrls(supabase, paths, seconds = 3600) {
  const wanted = [...new Set((paths || []).filter(Boolean))];
  if (!wanted.length) return {};
  const have = cachedSignedUrls(wanted);
  const missing = wanted.filter((p) => !have[p]);
  if (!missing.length) return have;
  const { data, error } = await supabase.storage.from(PHOTO_BUCKET)
    .createSignedUrls(missing, seconds);
  if (error) { console.error(error); return have; }
  const until = Date.now() + (seconds - 300) * 1000;
  for (const d of data || []) {
    if (d.signedUrl) { signed.set(d.path, { url: d.signedUrl, until }); have[d.path] = d.signedUrl; }
  }
  return have;
}

// Upload one photo and attach it to a log. Paths live under <uid>/ so the
// storage policy can scope writes by folder.
export async function addActivityPhoto(supabase, studentId, logId, day, file, position = 0) {
  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${studentId}/${day}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const { error: upErr } = await supabase.storage.from(PHOTO_BUCKET)
    .upload(path, file, { upsert: false, contentType: file.type });
  if (upErr) return { photo: null, error: upErr };
  const { data, error } = await supabase.from('activity_photos')
    .insert({ log_id: logId, student_id: studentId, path, position })
    .select('id, path, position').single();
  if (error) {
    await supabase.storage.from(PHOTO_BUCKET).remove([path]);
    return { photo: null, error };
  }
  return { photo: data, error: null };
}

export async function removeActivityPhoto(supabase, path) {
  const { error } = await supabase.from('activity_photos').delete().eq('path', path);
  if (error) return { error };
  await supabase.storage.from(PHOTO_BUCKET).remove([path]);
  // Logs written before activity_photos still carry the path in day_logs.
  await supabase.from('day_logs').update({ photo_path: null }).eq('photo_path', path);
  return { error: null };
}
