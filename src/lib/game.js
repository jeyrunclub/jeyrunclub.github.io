// XP, levels, the streak and the weekly league — the game side of training.
// The numbers come from the database (supabase/game.sql), worked out from
// what runners log; this file only names the levels and fetches.

export const LEVELS = [
  { xp: 0,    name: 'آهوی تازه‌پا',   icon: '🐾' },
  { xp: 100,  name: 'آهوی جوان',     icon: '🦌' },
  { xp: 250,  name: 'غزال',          icon: '🌿' },
  { xp: 500,  name: 'غزال تیزپا',    icon: '💨' },
  { xp: 900,  name: 'غزال کوهستان',  icon: '⛰️' },
  { xp: 1500, name: 'جیران',         icon: '🔥' },
  { xp: 2500, name: 'جیران افسانه‌ای', icon: '👑' },
];

export function levelFor(xp) {
  const x = Number(xp) || 0;
  let i = 0;
  while (i + 1 < LEVELS.length && x >= LEVELS[i + 1].xp) i++;
  // Past the last named level, every 1500 XP is another star on it.
  const top = LEVELS[LEVELS.length - 1];
  const extra = i === LEVELS.length - 1 ? Math.floor((x - top.xp) / 1500) : 0;
  const floor = i === LEVELS.length - 1 ? top.xp + extra * 1500 : LEVELS[i].xp;
  const next = i === LEVELS.length - 1 ? floor + 1500 : LEVELS[i + 1].xp;
  return {
    index: i + extra, number: i + 1 + extra,
    name: LEVELS[i].name + (extra ? ` ${'★'.repeat(Math.min(extra, 5))}` : ''),
    icon: LEVELS[i].icon, floor, next,
    progress: Math.min(1, (x - floor) / (next - floor)),
    toNext: next - x,
  };
}

// XP a ticked day is worth, as the database counts it — for the "+15 XP"
// that pops up before the server has answered.
export function xpForDay({ planned, details, photo, note }) {
  return 10 + (planned ? 5 : 0) + (details ? 5 : 0) + (photo ? 3 : 0) + (note ? 2 : 0);
}

export async function fetchGame(supabase, userId) {
  const { data, error } = await supabase.rpc('member_game', { p_user: userId });
  if (error) { console.error(error); return null; }
  const r = (data || [])[0];
  if (!r) return null;
  return {
    xp_total: Number(r.xp_total) || 0, xp_week: Number(r.xp_week) || 0,
    streak: Number(r.streak) || 0, best_streak: Number(r.best_streak) || 0,
    freezes_left: Number(r.freezes_left) || 0, frozen_days: r.frozen_days || [],
  };
}

export async function fetchLeague(supabase) {
  const { data, error } = await supabase.rpc('league_week');
  if (error) { console.error(error); return null; }
  return (data || []).map((r) => ({
    ...r, xp_week: Number(r.xp_week) || 0, xp_total: Number(r.xp_total) || 0, streak: Number(r.streak) || 0,
  }));
}

export async function setReminders(supabase, userId, on) {
  return await supabase.from('profiles').update({ reminders: !!on }).eq('id', userId);
}
