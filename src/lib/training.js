// The numbers a runner's log adds up to: pace, load, the week, the badges.
//
// Nobody here wears a watch that talks to us, so there is no heart rate.
// Load is the session-RPE method (Foster): minutes × how hard it felt, 1–10.
// It is what coaches use when all they have is the athlete's word, and it
// tracks heart-rate load closely for steady running. COROS and Suunto show
// the same idea — a load per session, a weekly total, fitness against
// fatigue — from a strap; we get there from two numbers the runner knows.

export const faNum = (n) => String(n).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]);

// ---------- one session ----------

export function sessionLoad(log) {
  const min = (Number(log?.duration_s) || 0) / 60;
  const rpe = Number(log?.effort) || 0;
  return min && rpe ? Math.round(min * rpe) : 0;
}

// 5:12 /km
export function paceText(km, seconds) {
  const k = Number(km), s = Number(seconds);
  if (!k || !s) return '';
  const per = Math.round(s / k);
  if (per < 120 || per > 1200) return '';     // not running
  return `${Math.floor(per / 60)}:${String(per % 60).padStart(2, '0')}`;
}

// 1:05:30 / 45:10
export function durationText(seconds) {
  const s = Math.round(Number(seconds) || 0);
  if (!s) return '';
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

export function kmText(km) {
  const k = Number(km);
  if (!k) return '';
  return k >= 100 ? String(Math.round(k)) : String(Math.round(k * 10) / 10);
}

// How hard, in words and colour. The bands follow the session types the app
// already colours: easy, tempo, intervals, race.
export const EFFORT = [
  null,
  { label: 'خیلی سبک', tone: 'easy' },
  { label: 'سبک',      tone: 'easy' },
  { label: 'راحت',     tone: 'easy' },
  { label: 'متوسط',    tone: 'tempo' },
  { label: 'کمی سخت',  tone: 'tempo' },
  { label: 'سخت',      tone: 'tempo' },
  { label: 'خیلی سخت', tone: 'interval' },
  { label: 'شدید',     tone: 'interval' },
  { label: 'نزدیک حد', tone: 'race' },
  { label: 'حداکثر',   tone: 'race' },
];

export const FEELINGS = ['😫', '😕', '🙂', '😊', '🤩'];

// ---------- weeks ----------

// Acute:chronic — this week's load against the average of the four before.
// Above ~1.5 is the classic "too much too soon" line; below 0.8 is a lull.
export function loadRatio(weeks) {
  if (!weeks?.length) return null;
  const now = weeks[weeks.length - 1]?.load || 0;
  const prev = weeks.slice(-5, -1).map((w) => w.load || 0);
  const base = prev.length ? prev.reduce((a, b) => a + b, 0) / prev.length : 0;
  if (!base) return null;
  return now / base;
}

export function loadStatus(ratio) {
  if (ratio === null || ratio === undefined) return { key: 'none', label: 'هنوز داده‌ی کافی نیست', tone: 'rest' };
  if (ratio > 1.5)  return { key: 'spike', label: 'جهش بار — مراقب باش', tone: 'interval' };
  if (ratio > 1.15) return { key: 'build', label: 'در حال ساختن', tone: 'tempo' };
  if (ratio >= 0.8) return { key: 'steady', label: 'متعادل', tone: 'easy' };
  return { key: 'easy', label: 'هفته‌ی سبک', tone: 'long' };
}

// ---------- badges ----------
//
// Earned from what is already logged; nothing to claim. Each has a goal so a
// locked badge can say how close you are.

export const BADGES = [
  { id: 'first',    icon: '👟', title: 'اولین قدم',      hint: 'اولین تمرین ثبت‌شده', metric: 'sessions', goal: 1 },
  { id: 's25',      icon: '🔥', title: '۲۵ تمرین',        hint: '۲۵ تمرین ثبت‌شده',    metric: 'sessions', goal: 25 },
  { id: 's100',     icon: '💯', title: 'صدتایی',          hint: '۱۰۰ تمرین ثبت‌شده',   metric: 'sessions', goal: 100 },
  { id: 'streak4',  icon: '📅', title: 'یک ماه پیوسته',   hint: '۴ هفته پشت سر هم',   metric: 'streak',   goal: 4 },
  { id: 'streak12', icon: '🏔️', title: 'فصل کامل',        hint: '۱۲ هفته پشت سر هم',  metric: 'streak',   goal: 12 },
  { id: 'km100',    icon: '🛣️', title: '۱۰۰ کیلومتر',     hint: 'جمع ۱۰۰ کیلومتر',     metric: 'km',       goal: 100 },
  { id: 'km500',    icon: '🦌', title: 'غزال',            hint: 'جمع ۵۰۰ کیلومتر',     metric: 'km',       goal: 500 },
  { id: 'half',     icon: '🥈', title: 'نیمه‌ماراتن',      hint: 'یک دویدن ۲۱ کیلومتری', metric: 'longest',  goal: 21.1 },
  { id: 'full',     icon: '🏅', title: 'ماراتن',          hint: 'یک دویدن ۴۲ کیلومتری', metric: 'longest',  goal: 42.2 },
  { id: 'perfect',  icon: '⭐', title: 'هفته‌ی کامل',      hint: 'همه‌ی جلسه‌های یک هفته', metric: 'perfect', goal: 1 },
];

export function badgesFor(m) {
  const have = {
    sessions: m?.done_total || 0,
    streak:   m?.best_streak || 0,
    km:       m?.total_km || 0,
    longest:  m?.longest_km || 0,
    perfect:  m?.perfect_weeks || 0,
  };
  return BADGES.map((b) => {
    const value = have[b.metric] || 0;
    return { ...b, value, earned: value >= b.goal, progress: Math.min(1, value / b.goal) };
  });
}
