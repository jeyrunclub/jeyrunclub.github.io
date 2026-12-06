// Twelve weeks of training, and the streak they add up to.
//
// One square per day, newest week on top. A ticked session is a filled
// crimson tile; a planned day that a freeze saved is ice; a day that passed
// without a session is a faint tile; days still to come are only outlined.
// The month is named where it starts, not on every row. The header carries
// the same streak as the game bar — sessions in a row, with the freeze — so
// the app has one streak, not two.

import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase.js';
import {
  loadDoneDays, recentWeeks, today, faNum, faDateShort, DAYS_FA,
} from '../../lib/plan.js';
import { swr } from '../../lib/cache.js';
import { useGame } from './GameBar';
import { Card } from '../ui/card';
import { cn } from '../../lib/utils';

const WEEKS = 12;

function monthOf(iso: string) {
  return new Date(iso + 'T00:00:00').toLocaleDateString('fa-IR', { month: 'long' });
}

export function TrainingHistory({ studentId, days }: {
  studentId: string;
  /** Already-loaded ticked days (the profile has them); skips the read. */
  days?: string[];
}) {
  const [done, setDone] = useState<Set<string> | null>(() => (days ? new Set(days) : null));
  const game = useGame(studentId);

  useEffect(() => {
    if (days) { setDone(new Set(days)); return; }
    let alive = true;
    const weeks = recentWeeks(WEEKS);
    const from = weeks[weeks.length - 1].weekStart;
    const to = weeks[0].days[6];
    swr(`done:${studentId}`, async () => [...await loadDoneDays(supabase, studentId, from, to)],
        { maxAge: 60000, onFresh: (d: string[]) => { if (alive) setDone(new Set(d)); } })
      .then((d: string[]) => { if (alive) setDone(new Set(d)); });
    return () => { alive = false; };
  }, [studentId, days]);

  if (!done) return <div className="h-72 animate-pulse rounded-2xl bg-muted" />;

  const weeks = recentWeeks(WEEKS);
  const first = weeks[weeks.length - 1].weekStart;
  const total = [...done].filter((d) => d >= first).length;
  const frozen = new Set(game?.frozen_days || []);
  const now = today();
  const streak = game?.streak ?? 0;

  return (
    <Card className="overflow-hidden p-0">
      {/* The streak, big. */}
      <div className="relative flex items-center gap-4 overflow-hidden bg-gradient-to-l from-brand-50 to-transparent px-5 py-4">
        <span
          aria-hidden
          className={cn('text-5xl leading-none drop-shadow-sm', streak === 0 && 'opacity-40 grayscale')}
        >
          🔥
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-1.5">
            <span className="display text-4xl leading-none">{faNum(streak)}</span>
            <span className="text-sm font-bold">جلسه پشت سر هم</span>
          </div>
          <p className="mt-1 text-[0.7rem] font-semibold text-muted-foreground">
            {game ? `بهترین: ${faNum(game.best_streak)}` : ' '}
            {game && (game.freezes_left ? ' — 🧊 فریز این هفته آماده' : ' — 🧊 فریز این هفته مصرف شد')}
          </p>
        </div>
        <div className="shrink-0 text-center">
          <div className="figures text-2xl font-extrabold leading-none">{faNum(total)}</div>
          <div className="mt-1 text-[0.62rem] font-semibold text-muted-foreground">در ۱۲ هفته</div>
        </div>
      </div>

      <div className="mx-auto max-w-[19rem] px-5 pb-5 pt-3">
        {/* Column heads: the day's initial, Saturday first. RTL already lays
            the grid out right to left. */}
        <div className="grid grid-cols-[2.2rem_repeat(7,1fr)] items-center gap-1">
          <span />
          {DAYS_FA.map((d) => (
            <span key={d} className="text-center text-[0.62rem] font-bold text-muted-foreground">
              {d.charAt(0)}
            </span>
          ))}
        </div>

        <div className="mt-1 flex flex-col gap-1">
          {weeks.map((w, wi) => {
            // Name the month on the row where it begins (and on the oldest row).
            const prev = weeks[wi + 1];
            const label = !prev || monthOf(w.days[6]) !== monthOf(prev.days[6]) ? monthOf(w.days[6]) : '';
            return (
              <div key={w.weekStart} className="grid grid-cols-[2.2rem_repeat(7,1fr)] items-center gap-1">
                <span className="truncate text-[0.58rem] font-bold text-muted-foreground">{label}</span>
                {w.days.map((iso, di) => {
                  const isDone = done.has(iso);
                  const isFrozen = !isDone && frozen.has(iso);
                  const future = iso > now;
                  return (
                    <span
                      key={iso}
                      title={faDateShort(iso)}
                      className={cn(
                        'relative flex aspect-square w-full items-center justify-center rounded-[0.35rem] text-[0.5rem] transition-transform',
                        future
                          ? 'border border-dashed border-border/70'
                          : isDone
                            ? 'bg-gradient-to-br from-brand-400 to-brand-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_2px_4px_-1px_rgba(184,7,37,0.35)]'
                            : isFrozen
                              ? 'bg-gradient-to-br from-sky-100 to-sky-200 shadow-[inset_0_0_0_1px_rgba(56,149,211,0.35)]'
                              : 'bg-muted/80',
                        iso === now && 'ring-2 ring-foreground/70 ring-offset-2 ring-offset-card',
                        isDone && 'rise',
                      )}
                      style={isDone ? { animationDelay: `${(wi * 7 + di) * 6}ms` } : undefined}
                    >
                      {isFrozen && <span aria-label="فریز">🧊</span>}
                    </span>
                  );
                })}
              </div>
            );
          })}
        </div>

        {/* Legend */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[0.62rem] font-semibold text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-3 rounded-[0.25rem] bg-gradient-to-br from-brand-400 to-brand-600" /> تمرین
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-3 rounded-[0.25rem] bg-gradient-to-br from-sky-100 to-sky-200 ring-1 ring-sky-300/60" /> نجات با فریز
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-3 rounded-[0.25rem] bg-muted" /> بدون تمرین
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-3 rounded-[0.25rem] ring-2 ring-foreground/70" /> امروز
          </span>
        </div>

        {total === 0 && (
          <p className="mt-3 text-center text-xs text-muted-foreground">
            هر تمرینی که ثبت کنی اینجا یک مربع قرمز می‌شود.
          </p>
        )}
      </div>
    </Card>
  );
}
