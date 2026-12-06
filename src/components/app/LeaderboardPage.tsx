// The club board, for students and the coach alike.
//
// Two orderings, because they measure different things: how many sessions
// someone has actually ticked off, and how fast their 10k is. Consistency and
// speed aren't the same virtue, and the club has both kinds of runner.
//
// The rows come from the leaderboard() function rather than a table read — a
// student can only select their own day_logs, so the counting has to happen
// server-side in a security-definer function.

import { useEffect, useMemo, useState } from 'react';
import { navigate } from '../../lib/router.js';
import { Flame, Timer, Trophy, ChevronLeft, Zap } from 'lucide-react';
import { supabase } from '../../lib/supabase.js';
import { fetchLeaderboard, prSeconds, faNum } from '../../lib/plan.js';
import { fetchLeague, levelFor } from '../../lib/game.js';
import { getProfile, getSessionUser, cachedProfile } from '../../lib/session.js';
import { swr, peek } from '../../lib/cache.js';
import { Avatar } from './Avatar';
import { Card } from '../ui/card';
import { cn } from '../../lib/utils';

type Row = {
  id: string;
  full_name: string | null;
  avatar_path: string | null;
  pr_10k: string | null;
  done_total: number;
  done_week: number;
};

type Mode = 'league' | 'sessions' | 'pr';

// Gold, silver, bronze — the only place the palette bends, because a podium
// reads wrong in any other colours.
const MEDALS = [
  'bg-[#eda600] text-white',
  'bg-[#b9b3a6] text-white',
  'bg-[#b5713a] text-white',
];

export function LeaderboardPage() {
  const [boot] = useState(() => ({ cp: cachedProfile(), rows: peek('leaderboard') as Row[] | undefined }));
  const [loading, setLoading] = useState(!(boot.cp && boot.rows));
  const [me, setMe] = useState<{ id: string; full_name: string | null; avatar_path: string | null } | null>(
    boot.cp ? { id: boot.cp.id, full_name: boot.cp.full_name, avatar_path: boot.cp.avatar_path ?? null } : null);
  const [isCoach, setIsCoach] = useState(boot.cp?.role === 'coach');
  const [rows, setRows] = useState<Row[]>(boot.rows || []);
  const [mode, setMode] = useState<Mode>('league');
  // The points board ranks either this week (resets Saturday) or all time.
  const [span, setSpan] = useState<'week' | 'all'>('week');
  // This week's XP league: its own read, cached like the board.
  const [league, setLeague] = useState<any[] | null>(() => peek('league') || null);
  useEffect(() => {
    let alive = true;
    const apply = (r: any[] | null) => { if (alive && r) setLeague(r); };
    swr('league', async () => {
      const r = await fetchLeague(supabase);
      if (!r) throw new Error('no league');
      return r;
    }, { maxAge: 20000, onFresh: apply }).then(apply).catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    (async () => {
      const user = await getSessionUser(supabase);
      if (!user) { navigate('/app/login', { replace: true }); return; }

      // Both of these need only the session, and waiting for the profile
      // before asking for the board made every visit cost two round trips
      // instead of one. On a slow connection that is the whole delay.
      const [p, r] = await Promise.all([
        getProfile(supabase, user.id),
        swr('leaderboard', async () => (await fetchLeaderboard(supabase)).rows,
            { maxAge: 30000, onFresh: (rows: any) => setRows(rows) }),
      ]);

      if (!p) { setLoading(false); return; }
      if (p.role !== 'coach' && p.status !== 'approved') {
        navigate('/app/pending', { replace: true });
        return;
      }
      setMe({ id: p.id, full_name: p.full_name, avatar_path: p.avatar_path ?? null });
      setIsCoach(p.role === 'coach');
      setRows(r);
      setLoading(false);
    })();
  }, []);

  const ordered = useMemo(() => {
    if (mode === 'league') {
      const l = [...((league || []) as any[])];
      return span === 'week'
        ? l   // already ordered by this week's points
        : l.sort((a, b) => b.xp_total - a.xp_total || b.xp_week - a.xp_week);
    }
    if (mode === 'sessions') return rows; // already ordered by the function
    // Fastest first; anyone without a readable time goes to the bottom.
    return [...rows].sort((a, b) => {
      const x = prSeconds(a.pr_10k);
      const y = prSeconds(b.pr_10k);
      if (x === null && y === null) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      return x - y;
    });
  }, [rows, mode, league, span]);

  // Only rows that actually carry the measure get a rank number.
  const ranked = useMemo(() => {
    let n = 0;
    return ordered.map((r) => {
      const counts = mode === 'league' ? (span === 'week' ? (r as any).xp_week : (r as any).xp_total) > 0
        : mode === 'sessions' ? r.done_total > 0 : prSeconds(r.pr_10k) !== null;
      return { row: r, rank: counts ? ++n : null };
    });
  }, [ordered, mode]);

  if (loading) {
    return (
      <div className="min-h-screen">
        <main className="mx-auto flex max-w-2xl flex-col gap-4 px-5 pb-28 pt-6 sm:pb-16">
          <div className="h-28 animate-pulse rounded-3xl bg-muted" />
          <div className="h-96 animate-pulse rounded-2xl bg-muted" />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <main className="mx-auto flex max-w-2xl flex-col gap-5 px-5 pb-20 pt-6">
        <section className="rise nib relative overflow-hidden bg-gradient-to-bl from-brand-500 via-brand-500 to-brand-700 p-6 text-white shadow-lg shadow-brand-600/25">
          <span aria-hidden className="strokes pointer-events-none absolute inset-0" />
          <div className="relative">
            <h1 className="display mt-1 text-3xl">قهرمان‌های جیران</h1>
            <p className="mt-1 text-sm text-white/85">
              {mode === 'league'
                ? span === 'week'
                  ? 'امتیازهای این هفته، از شنبه تا جمعه. هر شنبه از صفر!'
                  : 'همه‌ی امتیازها از روز اول.'
                : mode === 'sessions'
                  ? 'بر اساس تعداد تمرین‌هایی که ثبت شده.'
                  : 'بر اساس رکورد ۱۰ کیلومتر.'}
            </p>
          </div>
        </section>

        {/* The record days live next to the record board — and this is the
            one permanent way into them, since an event is temporary and the
            bottom bar has no room for it. */}
        <a
          href="/app/event"
          data-astro-prefetch="tap"
          className="nib group flex items-center gap-3 border border-border bg-card p-4 shadow-sm transition-colors hover:bg-accent/40"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/12 text-primary">
            <Trophy className="size-5" />
          </span>
          <span className="min-w-0 flex-1">
            <b className="block text-sm">رکوردگیری‌ها</b>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              روزهای رکورد، هدف‌ها و نتیجه‌ها
            </span>
          </span>
          <ChevronLeft className="size-5 shrink-0 text-muted-foreground transition-transform group-hover:-translate-x-0.5" />
        </a>

        {/* Mode switch */}
        <div className="flex gap-1 self-center rounded-full border border-border bg-card p-1 shadow-sm">
          {([['league', 'امتیاز', Zap], ['sessions', 'تمرین‌ها', Flame], ['pr', 'رکورد ۱۰k', Timer]] as const).map(
            ([v, label, I]) => (
              <button
                key={v}
                type="button"
                onClick={() => setMode(v)}
                className={cn(
                  'nib-pill inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-bold transition-all sm:px-5',
                  mode === v
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <I className="size-4" />
                {label}
              </button>
            ),
          )}
        </div>

        {mode === 'league' && (
          <div className="-mt-2 flex gap-0.5 self-center rounded-full bg-secondary p-0.5 text-xs font-bold">
            {([['week', 'این هفته'], ['all', 'همه‌ی زمان‌ها']] as const).map(([v, label]) => (
              <button
                key={v}
                type="button"
                onClick={() => setSpan(v)}
                aria-pressed={span === v}
                className={cn(
                  'nib-pill px-4 py-1 transition-all',
                  span === v ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {ranked.length === 0 ? (
          <Card className="flex flex-col items-center gap-3 p-12 text-center text-muted-foreground">
            <Trophy className="size-10 text-muted-foreground/50" />
            <h3 className="display text-xl text-foreground">هنوز کسی امتیازی ندارد</h3>
            <p className="text-sm">وقتی شاگردها تمرین‌هایشان را ثبت کنند، اینجا پر می‌شود.</p>
          </Card>
        ) : (
          <Card className="rise divide-y divide-border p-2">
            {ranked.map(({ row, rank }) => {
              const isMe = me?.id === row.id;
              const medal = rank !== null && rank <= 3 ? MEDALS[rank - 1] : null;
              return (
                <a
                  key={row.id}
                  href={isMe ? '/app/profile' : `/app/profile?u=${row.id}`}
                  className={cn(
                    'flex items-center gap-3 rounded-xl px-3 py-3 transition-colors hover:bg-secondary/60',
                    isMe && 'bg-accent/60',
                  )}
                >
                  <span className={cn(
                    'figures flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold tabular-nums',
                    medal || 'bg-secondary text-muted-foreground',
                  )}>
                    {rank === null ? '—' : faNum(rank)}
                  </span>

                  <Avatar name={row.full_name} path={row.avatar_path} size={42} />

                  <div className="min-w-0 flex-1">
                    {/* The name truncates, the chip never does: inside the
                        truncating span a long name pushed «تو» under the
                        ellipsis and left half a letter showing. No gap before
                        it — the chip's own padding is the only separation. */}
                    <div className="flex min-w-0 items-center text-sm font-bold">
                      <span className="truncate">{row.full_name || '(بدون نام)'}</span>
                      {isMe && (
                        <span className="shrink-0 rounded-full bg-primary/12 px-1.5 py-0.5 text-[0.65rem] font-bold text-primary">
                          تو
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {mode === 'league'
                        ? `${levelFor((row as any).xp_total).icon} ${levelFor((row as any).xp_total).name} — ${span === 'week' ? `کل: ${faNum((row as any).xp_total)}` : `این هفته: ${faNum((row as any).xp_week)}`}${(row as any).streak > 0 ? ` — 🔥 ${faNum((row as any).streak)}` : ''}`
                        : mode === 'sessions'
                        ? row.done_week > 0
                          ? `${faNum(row.done_week)} تمرین در ۷ روز گذشته`
                          : 'این هفته هنوز تمرینی ثبت نشده'
                        : row.done_total > 0
                          ? `${faNum(row.done_total)} تمرین ثبت‌شده`
                          : 'بدون تمرین ثبت‌شده'}
                    </div>
                  </div>

                  {mode === 'league' ? (
                    <span className="figures shrink-0 text-end">
                      <span className="block text-xl font-extrabold leading-none tabular-nums">{faNum(span === 'week' ? (row as any).xp_week : (row as any).xp_total)}</span>
                      <span className="text-[0.6rem] font-bold text-muted-foreground">امتیاز</span>
                    </span>
                  ) : mode === 'sessions' ? (
                    <span className="figures shrink-0 text-xl font-extrabold tabular-nums">
                      {faNum(row.done_total)}
                    </span>
                  ) : (
                    <span
                      dir="ltr"
                      className={cn(
                        'figures shrink-0 text-xl font-extrabold tabular-nums',
                        !row.pr_10k && 'text-muted-foreground/40',
                      )}
                    >
                      {row.pr_10k || '—'}
                    </span>
                  )}
                </a>
              );
            })}
          </Card>
        )}

        <p className="text-center text-xs text-muted-foreground">
          {mode === 'league'
            ? 'هر جلسه ۱۰ امتیاز؛ جلسه‌ی برنامه +۵، مسافت/زمان +۵، عکس +۳، یادداشت +۲.'
            : mode === 'sessions'
            ? 'هر روزی که در برنامه‌ات «انجام شد» بزنی، یک تمرین به حساب تو اضافه می‌شود.'
            : 'رکوردت را در پروفایلت (ویرایش پروفایل) ثبت کن تا اینجا دیده شود.'}
        </p>
      </main>
    </div>
  );
}
