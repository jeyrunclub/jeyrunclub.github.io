// Shared week/plan helpers for the coach + student pages.
//
// A plan is one row per student per week (Saturday-start). `plan_days` holds
// seven { workout, note } entries, index 0 = Saturday .. 6 = Friday. Weeks
// written before the table existed only have `plan_text`, so both come back
// from loadWeekPlan() and the student page falls back to the text.

export const DAYS_FA = ['شنبه','یک‌شنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنج‌شنبه','جمعه'];

// ---------- Date helpers ----------

// ISO 'YYYY-MM-DD' from a local Date
export function isoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

export function today() {
  return isoDate(new Date());
}

export function addDays(iso, delta) {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + delta);
  return isoDate(d);
}

// Saturday-based week (Persian week). Returns 'YYYY-MM-DD' of the Saturday.
export function weekSaturdayOf(iso) {
  const d = new Date(iso + 'T00:00:00');
  const dow = d.getDay();          // 0=Sun, 6=Sat
  const daysSinceSat = (dow + 1) % 7;
  d.setDate(d.getDate() - daysSinceSat);
  return isoDate(d);
}

export function thisWeekStart() {
  return weekSaturdayOf(today());
}

// Fa digits
export function faNum(n) {
  return String(n).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]);
}

// "۱۰ مرداد" (Persian calendar)
export function faDateShort(iso) {
  return new Date(iso + 'T00:00:00').toLocaleDateString('fa-IR', {
    day: 'numeric', month: 'long',
  });
}

// "۱۰" — just the day of the month, for the day strip
export function faDayNum(iso) {
  return new Date(iso + 'T00:00:00').toLocaleDateString('fa-IR', { day: 'numeric' });
}

// "شنبه ۱۰ مرداد ۱۴۰۴"
// Composed from parts: ICU's fa-IR pattern puts the year first and the
// weekday last ("۱۴۰۵ شهریور ۲۱, شنبه"), which is not how anyone says it.
export function faDateLong(iso) {
  const parts = new Intl.DateTimeFormat('fa-IR', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).formatToParts(new Date(iso + 'T00:00:00'));
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  return `${get('weekday')} ${get('day')} ${get('month')} ${get('year')}`.trim();
}

// Label for a whole week: "۱۰ تا ۱۶ مرداد ۱۴۰۴"
export function weekLabel(weekStart) {
  const end = addDays(weekStart, 6);
  const year = new Date(end + 'T00:00:00')
    .toLocaleDateString('fa-IR', { year: 'numeric' });
  return `${faDateShort(weekStart)} تا ${faDateShort(end)} ${year}`;
}

// Relative label for the week nav: این هفته / هفته‌ی گذشته / …
export function weekRelativeLabel(weekStart) {
  const diffDays = Math.round(
    (new Date(weekStart + 'T00:00:00') - new Date(thisWeekStart() + 'T00:00:00'))
    / 86400000,
  );
  const weeks = Math.round(diffDays / 7);
  if (weeks === 0)  return 'این هفته';
  if (weeks === -1) return 'هفته‌ی گذشته';
  if (weeks === 1)  return 'هفته‌ی آینده';
  if (weeks < 0)    return `${faNum(-weeks)} هفته پیش`;
  return `${faNum(weeks)} هفته بعد`;
}

// ---------- Plan days ----------

export const EMPTY_DAY = { workout: '', note: '' };

// Always exactly 7 entries, whatever the DB (or an older row) gives us.
export function normalizeDays(raw) {
  const arr = Array.isArray(raw) ? raw : [];
  return Array.from({ length: 7 }, (_, i) => ({
    workout: String(arr[i]?.workout || ''),
    note:    String(arr[i]?.note || ''),
  }));
}

export function emptyDays() {
  return normalizeDays([]);
}

export function dayIsEmpty(day) {
  return !day || (!day.workout.trim() && !day.note.trim());
}

export function daysAreEmpty(days) {
  return normalizeDays(days).every(dayIsEmpty);
}

// Trim every field; drop the whole thing to [] when nothing was written.
export function trimDays(days) {
  const out = normalizeDays(days).map((d) => ({
    workout: d.workout.trim(), note: d.note.trim(),
  }));
  return out.every(dayIsEmpty) ? [] : out;
}

// Index into plan_days for an ISO date, given the week it belongs to.
export function dayIndexOf(iso, weekStart) {
  return Math.round(
    (new Date(iso + 'T00:00:00') - new Date(weekStart + 'T00:00:00')) / 86400000,
  );
}

// ---------- Loading / saving ----------

// One student's week: { days: [7], text } — `text` is the legacy free-text.
export async function loadWeekPlan(supabase, studentId, weekStart) {
  const { data, error } = await supabase.from('plans')
    .select('plan_days, plan_text')
    .eq('student_id', studentId).eq('week_start', weekStart)
    .maybeSingle();
  if (error) { console.error(error); return { days: emptyDays(), text: '' }; }
  return {
    days: normalizeDays(data?.plan_days),
    text: data?.plan_text || '',
  };
}

// Coach-only: write one student's week.
export async function saveWeekPlan(supabase, studentId, weekStart, days, coachId) {
  return await supabase.from('plans').upsert({
    student_id: studentId,
    week_start: weekStart,
    plan_days:  trimDays(days),
    updated_by: coachId || null,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'student_id,week_start' });
}

// Coach dashboard: which students already have a plan for a given week.
export async function fetchWeekPlansForStudents(supabase, weekStart) {
  const { data, error } = await supabase.from('plans')
    .select('student_id, plan_days, plan_text')
    .eq('week_start', weekStart);
  if (error) { console.error(error); return {}; }
  return Object.fromEntries((data || []).map((r) => [
    r.student_id,
    { days: normalizeDays(r.plan_days), text: r.plan_text || '' },
  ]));
}

// ---------- Day logs (the student's own record of a session) ----------
//
// The coach owns `plans`; the student owns `day_logs`. They are keyed by
// calendar day rather than by week so a log survives if a week is rewritten.

export const PHOTO_BUCKET = 'session-photos';

// A log row with its photos as an ordered list of paths. Logs from before
// activity_photos existed carry one photo in photo_path; the migration copies
// it across, and this keeps it showing even if it ran late.
const LOG_COLUMNS = 'id, day, done, note, photo_path, distance_km, duration_s, effort, feeling, activity_photos(path, position, created_at), log_checkins(private_note, pain_areas, pain_level, skip_reason, skip_note)';

function withPhotos(r) {
  const rows = [...(r.activity_photos || [])]
    .sort((a, b) => (a.position - b.position) || String(a.created_at).localeCompare(String(b.created_at)));
  const photos = rows.map((p) => p.path);
  if (r.photo_path && !photos.includes(r.photo_path)) photos.unshift(r.photo_path);
  // One-to-one, so PostgREST may hand back an object or a one-item array.
  const ck = Array.isArray(r.log_checkins) ? r.log_checkins[0] : r.log_checkins;
  const { activity_photos, log_checkins, ...rest } = r;
  return {
    ...rest, photos,
    private_note: ck?.private_note ?? null,
    pain_areas: ck?.pain_areas ?? null,
    pain_level: ck?.pain_level ?? null,
    skip_reason: ck?.skip_reason ?? null,
    skip_note: ck?.skip_note ?? null,
  };
}

// { 'YYYY-MM-DD': { id, done, note, photos } } for one student's week.
export async function loadWeekLogs(supabase, studentId, weekStart) {
  const { data, error } = await supabase.from('day_logs')
    .select(LOG_COLUMNS)
    .eq('student_id', studentId)
    .gte('day', weekStart)
    .lte('day', addDays(weekStart, 6));
  if (error) { console.error(error); return {}; }
  return Object.fromEntries((data || []).map((r) => [r.day, withPhotos(r)]));
}

// Student-only: write one day's log.
export async function saveDayLog(supabase, studentId, day, fields) {
  const { data, error } = await supabase.from('day_logs').upsert({
    student_id: studentId,
    day,
    ...fields,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'student_id,day' }).select(LOG_COLUMNS).maybeSingle();
  if (error) console.error(error);
  return { data: data ? withPhotos(data) : data, error };
}

// The private half of a day — private note, pain, why it was missed — in its
// own table that only the runner and the coach can read. Needs the log row.
export async function saveCheckin(supabase, studentId, logId, fields) {
  const { data, error } = await supabase.from('log_checkins').upsert({
    log_id: logId, student_id: studentId, ...fields, updated_at: new Date().toISOString(),
  }, { onConflict: 'log_id' }).select().maybeSingle();
  if (error) console.error(error);
  return { data, error };
}

// Photos live under <uid>/… so the storage policy can scope them by folder.
export async function uploadDayPhoto(supabase, studentId, day, file) {
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
  const path = `${studentId}/${day}-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from(PHOTO_BUCKET)
    .upload(path, file, { upsert: true, contentType: file.type });
  if (error) return { path: null, error };
  return { path, error: null };
}

// The bucket is private, so every view needs a short-lived signed URL.
export async function signedPhotoUrl(supabase, path, seconds = 3600) {
  if (!path) return null;
  const { data, error } = await supabase.storage.from(PHOTO_BUCKET)
    .createSignedUrl(path, seconds);
  if (error) { console.error(error); return null; }
  return data?.signedUrl || null;
}

export async function removeDayPhoto(supabase, path) {
  if (!path) return;
  await supabase.storage.from(PHOTO_BUCKET).remove([path]);
}

// Coach dashboard: how many days of a week each student has ticked off.
export async function fetchWeekLogsForStudents(supabase, weekStart) {
  const { data, error } = await supabase.from('day_logs')
    .select('student_id, ' + LOG_COLUMNS)
    .gte('day', weekStart)
    .lte('day', addDays(weekStart, 6));
  if (error) { console.error(error); return {}; }
  const out = {};
  for (const r of data || []) {
    (out[r.student_id] ||= {})[r.day] = withPhotos(r);
  }
  return out;
}

// ---------- Avatars ----------
//
// The avatars bucket is public, so a path resolves to a URL without a round
// trip — which is what makes a leaderboard of 30 members cheap to render.

export const AVATAR_BUCKET = 'avatars';

export function avatarUrl(supabase, path) {
  if (!path) return null;
  return supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path).data.publicUrl;
}

export async function uploadAvatar(supabase, userId, file) {
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
  const path = `${userId}/${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from(AVATAR_BUCKET)
    .upload(path, file, { upsert: true, contentType: file.type });
  if (error) return { path: null, error };
  const { error: profErr } = await supabase.from('profiles')
    .update({ avatar_path: path }).eq('id', userId);
  if (profErr) return { path: null, error: profErr };
  return { path, error: null };
}

export async function removeAvatar(supabase, userId, path) {
  await supabase.from('profiles').update({ avatar_path: null }).eq('id', userId);
  if (path) await supabase.storage.from(AVATAR_BUCKET).remove([path]);
}

// ---------- Leaderboard ----------

// "46:20" / "1:02:11" → seconds. Anything unparseable sorts last.
export function prSeconds(text) {
  const t = String(text || '').trim().replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
  const m = t.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);
  if (!m) return null;
  const [, a, b, c] = m;
  return c === undefined
    ? Number(a) * 60 + Number(b)             // mm:ss
    : Number(a) * 3600 + Number(b) * 60 + Number(c); // h:mm:ss
}

export async function fetchLeaderboard(supabase) {
  const { data, error } = await supabase.rpc('leaderboard');
  if (error) { console.error(error); return { rows: [], error }; }
  return { rows: data || [], error: null };
}

// Bare digits → a time, on blur. Typing "4620" and getting "46:20" is kinder
// than rejecting it, and some phone keyboards make a colon genuinely awkward.
// Anything that isn't 3–6 plain digits is left exactly as written.
export function normalizePr(text) {
  const raw = String(text || '').trim();
  if (!/^[0-9۰-۹]{3,6}$/.test(raw)) return raw;
  const d = raw.replace(/[۰-۹]/g, (c) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c));
  if (d.length <= 4) return `${d.slice(0, d.length - 2)}:${d.slice(-2)}`;
  return `${d.slice(0, d.length - 4)}:${d.slice(-4, -2)}:${d.slice(-2)}`;
}

// A time as two plain numbers, so no keyboard ever has to produce a colon.
// Minutes may exceed 59 — a 10k can be 75:00 — so they are not clamped.
export function splitPr(text) {
  const sec = prSeconds(text);
  if (sec === null) return { minutes: '', seconds: '' };
  return {
    minutes: String(Math.floor(sec / 60)),
    seconds: String(sec % 60).padStart(2, '0'),
  };
}

export function joinPr(minutes, seconds) {
  const m = String(minutes || '').replace(/[^\d]/g, '');
  const s = String(seconds || '').replace(/[^\d]/g, '');
  if (!m && !s) return '';
  const mm = Number(m || 0);
  const ss = Math.min(59, Number(s || 0));
  return `${mm}:${String(ss).padStart(2, '0')}`;
}

// ---------- History ----------
//
// The week pages only ever ask for seven days. A streak and a twelve-week grid
// need a long, sparse read instead: just the ticked days, as a Set, so the
// callers can ask `has(iso)` without building a second index.

export async function loadDoneDays(supabase, studentId, fromIso, toIso) {
  const { data, error } = await supabase.from('day_logs')
    .select('day')
    .eq('student_id', studentId)
    .eq('done', true)
    .gte('day', fromIso)
    .lte('day', toIso);
  if (error) { console.error(error); return new Set(); }
  return new Set((data || []).map((r) => r.day));
}

// The last `count` weeks, newest first: [{ weekStart, days: ['YYYY-MM-DD' × 7] }].
export function recentWeeks(count = 12, from = thisWeekStart()) {
  return Array.from({ length: count }, (_, i) => {
    const weekStart = addDays(from, -7 * i);
    return {
      weekStart,
      days: Array.from({ length: 7 }, (_, d) => addDays(weekStart, d)),
    };
  });
}

// Consecutive weeks with at least one session ticked, counting back from now.
//
// The current week is only allowed to *extend* a streak, never to break one:
// on a Saturday morning nobody has trained yet, and zeroing a nine-week streak
// because the week is six hours old would be a lie about the runner.
export function weekStreak(doneDays, max = 52) {
  const weeks = recentWeeks(max);
  const has = (w) => w.days.some((d) => doneDays.has(d));
  let n = 0;
  for (let i = 0; i < weeks.length; i++) {
    if (has(weeks[i])) { n++; continue; }
    if (i === 0) continue;   // this week is still young
    break;
  }
  return n;
}
