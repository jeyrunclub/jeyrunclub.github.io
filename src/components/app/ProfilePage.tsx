// A runner's profile: who they are, what they are training for, their numbers,
// twelve weeks of ticks, and every activity they have logged — with the
// club's likes and comments under each one.
//
// /app/profile is your own; /app/profile?u=<id> is anyone else's. Jeyrun is a
// private club, so every member can open every other member's page.

import { useEffect, useState } from 'react';
import { navigate } from '../../lib/router.js';
import { CalendarDays, Pencil, Target, Timer, ChevronDown } from 'lucide-react';
import { supabase } from '../../lib/supabase.js';
import { getProfile, getSessionUser, cachedProfile } from '../../lib/session.js';
import { fetchMemberProfile } from '../../lib/activities.js';
import { swr, drop, peek } from '../../lib/cache.js';
import { startOutbox } from '../../lib/outbox.js';
import { faNum, weekStreak } from '../../lib/plan.js';
import { WeekRecap } from './WeekRecap';
import { LoadChart, type Week } from './TrainingCharts';
import { Badges } from './Badges';
import { GameBar } from './GameBar';
import { setReminders } from '../../lib/game.js';
import { forgetProfile } from '../../lib/session.js';
import { BellRing } from 'lucide-react';
import { Avatar, AvatarPicker } from './Avatar';
import { RunnerStats } from './RunnerStats';
import { TrainingHistory } from './TrainingHistory';
import { ActivityList } from './ActivityList';
import type { Me } from './ActivityThread';
import { Card } from '../ui/card';
import { cn } from '../../lib/utils';

type Member = {
  id: string; full_name: string | null; avatar_path: string | null; role: string;
  training_goal: string | null; pr_10k: string | null; joined_at: string;
  done_total: number; done_week: number; done_4w: number; done_year: number;
  planned_4w: number; done_planned_4w: number; photo_count: number;
  done_days: string[];
  total_km?: number; longest_km?: number; best_streak?: number; perfect_weeks?: number;
  week_longest_km?: number; weeks?: Week[];
};

export function ProfilePage() {
  const [boot] = useState(() => {
    const p = cachedProfile();
    const ok = p && (p.role === 'coach' || p.status === 'approved');
    const t = new URLSearchParams(window.location.search).get('u') || (ok ? p.id : null);
    return {
      me: ok ? { id: p.id, full_name: p.full_name, avatar_path: p.avatar_path ?? null, role: p.role } : null,
      target: t,
      member: t ? peek(`member:${t}`) : undefined,
    };
  });
  const [me, setMe] = useState<Me | null>(boot.me);
  const [target, setTarget] = useState<string | null>(boot.target);
  const [member, setMember] = useState<Member | null | undefined>(boot.member ?? undefined);
  const [editing, setEditing] = useState(false);
  const [metric, setMetric] = useState<'load' | 'km'>('load');

  useEffect(() => {
    (async () => {
      const user = await getSessionUser(supabase);
      if (!user) { navigate('/app/login', { replace: true }); return; }
      startOutbox(user.id);
      const p = await getProfile(supabase, user.id);
      if (!p) return;
      if (p.role !== 'coach' && p.status !== 'approved') { navigate('/app/pending', { replace: true }); return; }
      setMe({ id: p.id, full_name: p.full_name, avatar_path: p.avatar_path ?? null, role: p.role });
      const u = new URLSearchParams(window.location.search).get('u');
      setTarget(u || p.id);
    })();
  }, []);

  useEffect(() => {
    if (!target) return;
    let alive = true;
    setMember((m) => (m && m.id === target ? m : peek(`member:${target}`) ?? undefined));
    const apply = (m: Member | null) => { if (alive) setMember(m); };
    swr(`member:${target}`, async () => {
      const { profile, error } = await fetchMemberProfile(supabase, target);
      if (error) throw error;
      return profile;
    }, { maxAge: 30000, onFresh: apply })
      .then(apply)
      .catch(() => apply(null));
    return () => { alive = false; };
  }, [target]);

  const isMe = !!me && me.id === target;
  const coachViewing = me?.role === 'coach' && member?.role !== 'coach';

  return (
    <div className="min-h-screen">
      <main className="mx-auto flex max-w-2xl flex-col gap-5 px-5 pb-28 pt-6 sm:pb-20">
        {member === undefined || !me ? (
          <>
            <div className="h-40 animate-pulse rounded-3xl bg-muted" />
            <div className="h-24 animate-pulse rounded-2xl bg-muted" />
            <div className="h-56 animate-pulse rounded-2xl bg-muted" />
          </>
        ) : member === null ? (
          <Card className="p-10 text-center text-sm text-muted-foreground">
            این پروفایل پیدا نشد{typeof navigator !== 'undefined' && !navigator.onLine ? ' (بدون اتصال)' : ''}.
          </Card>
        ) : (
          <>
            {/* HEADER */}
            <section className="rise nib relative overflow-hidden bg-gradient-to-bl from-brand-500 via-brand-500 to-brand-700 p-6 text-white shadow-lg shadow-brand-600/25">
              <span aria-hidden className="strokes pointer-events-none absolute inset-0" />
              <span aria-hidden className="pointer-events-none absolute -top-20 -start-12 size-52 rounded-full bg-white/15 blur-3xl" />
              <div className="relative flex items-center gap-4">
                <Avatar
                  name={member.full_name} path={member.avatar_path} size={76}
                  className="bg-white/20 text-white ring-4 ring-white/25"
                />
                <div className="min-w-0 flex-1">
                  <h1 className="display truncate text-3xl">{member.full_name || '(بدون نام)'}</h1>
                  <p className="mt-1 text-xs text-white/75">
                    {member.role === 'coach' ? 'مربی جیران' : `عضو از ${joined(member.joined_at)}`}
                  </p>
                  {(member.training_goal || member.pr_10k) && (
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-white/90">
                      {member.training_goal && (
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <Target className="size-4 shrink-0" />
                          <span dir="auto" className="truncate">{member.training_goal}</span>
                        </span>
                      )}
                      {member.pr_10k && (
                        <span className="inline-flex items-center gap-1.5">
                          <Timer className="size-4" />
                          ۱۰k
                          <b dir="ltr" className="figures">{member.pr_10k}</b>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {(isMe || coachViewing) && (
                <div className="relative mt-4 flex flex-wrap gap-2">
                  {isMe && (
                    <button
                      type="button"
                      onClick={() => setEditing((v) => !v)}
                      className="nib-pill inline-flex items-center gap-1.5 bg-white/15 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-white/25"
                    >
                      <Pencil className="size-3.5" />
                      ویرایش پروفایل
                      <ChevronDown className={cn('size-3.5 transition-transform', editing && 'rotate-180')} />
                    </button>
                  )}
                  {coachViewing && (
                    <a
                      href={`/app/coach?u=${member.id}`}
                      className="nib-pill inline-flex items-center gap-1.5 bg-white px-3.5 py-1.5 text-xs font-bold text-brand-600 shadow-sm transition hover:bg-white/90"
                    >
                      <CalendarDays className="size-3.5" />
                      برنامه‌ی هفته
                    </a>
                  )}
                </div>
              )}
            </section>

            {isMe && editing && (
              <div className="flex flex-col gap-3">
                <Card className="p-4">
                  <AvatarPicker
                    userId={me.id}
                    name={member.full_name}
                    path={member.avatar_path}
                    onChange={(path: string | null) => { setMember({ ...member, avatar_path: path }); drop(`member:${me.id}`); }}
                  />
                </Card>
                {member.role !== 'coach' && <ReminderSwitch userId={me.id} />}
                {member.role !== 'coach' && (
                  <RunnerStats
                    studentId={me.id}
                    goal={member.training_goal}
                    pr={member.pr_10k}
                    onSave={(training_goal, pr_10k) => {
                      setMember({ ...member, training_goal, pr_10k });
                      drop(`member:${me.id}`);
                    }}
                  />
                )}
              </div>
            )}

            {member.role !== 'coach' && (
              <>
                {/* THE WEEK, as a poster to share */}
                {member.weeks?.length ? (
                  <WeekRecap
                    name={member.full_name}
                    week={toWeek(member.weeks[member.weeks.length - 1])}
                    streak={weekStreak(new Set(member.done_days))}
                    longest={Number(member.week_longest_km) || 0}
                  />
                ) : null}

                <GameBar uid={member.id} />

                {/* STATS */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Stat n={member.done_week} label="این هفته" />
                  <Stat n={member.done_4w} label="۴ هفته‌ی اخیر" />
                  <Stat n={member.done_year} label="امسال" />
                  <Stat n={member.done_total} label="همه" />
                </div>

                <Completion done={member.done_planned_4w} planned={member.planned_4w} />

                {/* LOAD — eight weeks against the four-week average */}
                {member.weeks?.length ? (
                  <Card className="p-5">
                    <div className="mb-4 flex items-center justify-between gap-2">
                      <h3 className="display text-xl">{metric === 'load' ? 'بار تمرین' : 'کیلومتر'}</h3>
                      <div className="flex gap-0.5 rounded-full bg-secondary p-0.5">
                        {([['load', 'بار'], ['km', 'کیلومتر']] as const).map(([k, l]) => (
                          <button
                            key={k}
                            type="button"
                            onClick={() => setMetric(k)}
                            aria-pressed={metric === k}
                            className={cn(
                              'nib-pill px-3 py-1 text-xs font-bold transition-all',
                              metric === k ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground',
                            )}
                          >
                            {l}
                          </button>
                        ))}
                      </div>
                    </div>
                    <LoadChart weeks={member.weeks.map(toWeek)} metric={metric} />
                    {member.weeks.every((w) => !Number(w.load)) && (
                      <p className="mt-3 text-center text-xs text-muted-foreground">
                        {isMe
                          ? 'بعد از هر تمرین، زمان و سختی را هم بنویس تا بار تمرینت اینجا ساخته شود.'
                          : 'هنوز زمان و سختی تمرین‌ها ثبت نشده.'}
                      </p>
                    )}
                  </Card>
                ) : null}

                <Card className="p-5">
                  <Badges member={{ ...member, total_km: Number(member.total_km) || 0, longest_km: Number(member.longest_km) || 0 }} />
                </Card>

                <TrainingHistory studentId={member.id} days={member.done_days} />

                {/* ACTIVITIES */}
                <div className="mt-2 flex items-center gap-2 px-1">
                  <h2 className="display text-2xl">فعالیت‌ها</h2>
                  {member.photo_count > 0 && (
                    <span className="figures text-xs text-muted-foreground">{faNum(member.photo_count)} عکس</span>
                  )}
                </div>
                <ActivityList
                  me={me}
                  user={member.id}
                  groupByWeek
                  empty={isMe ? 'هر تمرینی که تیک بزنی یا برایش یادداشت بنویسی اینجا می‌آید.' : 'هنوز فعالیتی ثبت نکرده.'}
                />
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <Card className="p-4 text-center">
      <div className="figures text-3xl font-extrabold leading-none">{faNum(n)}</div>
      <div className="mt-1.5 text-[0.7rem] font-semibold text-muted-foreground">{label}</div>
    </Card>
  );
}

// Done-of-planned over the last four weeks. The streak is in the grid below.
function Completion({ done, planned }: { done: number; planned: number }) {
  const pct = planned ? Math.round((100 * done) / planned) : null;
  return (
    <Card className="p-4">
      <div>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-bold">انجام برنامه</span>
          <span className="figures text-sm font-extrabold">{pct === null ? '—' : `٪${faNum(pct)}`}</span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-easy transition-all" style={{ width: `${pct ?? 0}%` }} />
        </div>
        <p className="figures mt-1.5 text-[0.7rem] text-muted-foreground">
          {planned
            ? `${faNum(done)} از ${faNum(planned)} جلسه‌ی برنامه در ۴ هفته‌ی اخیر`
            : 'در ۴ هفته‌ی اخیر برنامه‌ای ثبت نشده.'}
        </p>
      </div>
    </Card>
  );
}

function joined(iso: string) {
  try {
    return new Date(iso).toLocaleDateString('fa-IR', { month: 'long', year: 'numeric' });
  } catch { return ''; }
}

// Numbers come back from Postgres as strings where they are numeric.
function toWeek(w: any): Week {
  return {
    week_start: w.week_start, sessions: Number(w.sessions) || 0, km: Number(w.km) || 0,
    minutes: Number(w.minutes) || 0, load: Number(w.load) || 0, planned: Number(w.planned) || 0,
  };
}

// The 07:00 nudge, on or off. Stored on the runner's own profile row.
function ReminderSwitch({ userId }: { userId: string }) {
  const [on, setOn] = useState<boolean>(() => cachedProfile()?.reminders !== false);
  const [busy, setBusy] = useState(false);
  async function toggle() {
    const next = !on;
    setOn(next); setBusy(true);
    const { error } = await setReminders(supabase, userId, next);
    setBusy(false);
    if (error) setOn(!next); else forgetProfile();
  }
  return (
    <Card className="flex items-center gap-3 p-4">
      <BellRing className="size-5 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <b className="block text-sm">یادآور صبح (۷:۰۰)</b>
        <span className="block text-xs text-muted-foreground">روزهایی که تمرین داری، جیران صبح یادت می‌اندازد.</span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        disabled={busy}
        onClick={toggle}
        className={cn('relative h-7 w-12 shrink-0 rounded-full transition-colors', on ? 'bg-primary' : 'bg-muted-foreground/30')}
      >
        <span className={cn('absolute top-1 size-5 rounded-full bg-white shadow transition-all', on ? 'start-6' : 'start-1')} />
      </button>
    </Card>
  );
}
