// Rings and bars for a runner's week, drawn in SVG so they stay sharp and
// cost nothing to load. Colours come from the session-type palette, so a
// chart reads in the same language as the plan.

import type { ReactNode } from 'react';
import { faNum, kmText, loadStatus, loadRatio } from '../../lib/training.js';
import { faDateShort } from '../../lib/plan.js';
import { cn } from '../../lib/utils';

export type Week = { week_start: string; sessions: number; km: number; minutes: number; load: number; planned?: number };

const TONE_STROKE: Record<string, string> = {
  easy: 'var(--color-easy)', tempo: 'var(--color-tempo)', interval: 'var(--color-interval)',
  race: 'var(--color-race)', long: 'var(--color-long)', rest: 'var(--color-rest)',
  primary: 'var(--primary)', strength: 'var(--color-strength)',
};

const STATUS_DOT: Record<string, string> = {
  interval: 'bg-interval', tempo: 'bg-tempo', easy: 'bg-easy', long: 'bg-long', rest: 'bg-rest',
};

// ---------- a ring ----------

export function Ring({ value, max, size = 92, stroke = 9, tone = 'primary', children }: {
  value: number; max: number; size?: number; stroke?: number; tone?: string; children?: ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--muted)" strokeWidth={stroke} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={TONE_STROKE[tone] || tone} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${c * p} ${c}`}
          style={{ transition: 'stroke-dasharray 0.8s cubic-bezier(0.22,1,0.36,1)' }}
        />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</span>
    </span>
  );
}

// This week against last week: sessions, kilometres, load.
export function WeekRings({ weeks }: { weeks: Week[] }) {
  const now = weeks[weeks.length - 1] || { sessions: 0, km: 0, load: 0, planned: 0 } as Week;
  const prev = weeks[weeks.length - 2] || { sessions: 0, km: 0, load: 0 } as Week;
  const items = [
    { label: 'جلسه', value: now.sessions, max: Math.max(now.planned || 0, now.sessions, 1), text: faNum(now.sessions),
      sub: now.planned ? `از ${faNum(now.planned)}` : '', tone: 'primary' },
    { label: 'کیلومتر', value: now.km, max: Math.max(prev.km, now.km, 1), text: faNum(kmText(now.km) || '0'),
      sub: prev.km ? `هفته‌ی قبل ${faNum(kmText(prev.km))}` : '', tone: 'long' },
    { label: 'بار تمرین', value: now.load, max: Math.max(prev.load, now.load, 1), text: faNum(now.load),
      sub: prev.load ? `هفته‌ی قبل ${faNum(prev.load)}` : '', tone: 'tempo' },
  ];
  return (
    <div className="grid grid-cols-3 gap-2">
      {items.map((it) => (
        <div key={it.label} className="flex flex-col items-center gap-1.5">
          <Ring value={it.value} max={it.max} tone={it.tone} size={84} stroke={8}>
            <span className="figures text-xl font-extrabold leading-none">{it.text}</span>
            <span className="mt-0.5 text-[0.6rem] font-bold text-muted-foreground">{it.label}</span>
          </Ring>
          <span className="figures h-3 text-[0.6rem] text-muted-foreground">{it.sub}</span>
        </div>
      ))}
    </div>
  );
}

// ---------- load over the weeks ----------
//
// Eight bars, this week solid, the four-week average as a dashed line — the
// COROS/Suunto picture of fitness against fatigue, simplified to what a
// runner can act on: "is this week a lot more than usual?"

export function LoadChart({ weeks, metric = 'load' }: { weeks: Week[]; metric?: 'load' | 'km' }) {
  const vals = weeks.map((w) => (metric === 'km' ? w.km : w.load) || 0);
  const max = Math.max(...vals, 1);
  const prev4 = vals.slice(-5, -1);
  const avg = prev4.length ? prev4.reduce((a, b) => a + b, 0) / prev4.length : 0;
  const ratio = metric === 'load' ? loadRatio(weeks) : null;
  const status = loadStatus(ratio);
  const H = 120;

  return (
    <div>
      <div className="relative flex items-end gap-1.5" style={{ height: H }}>
        {avg > 0 && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-foreground/25"
            style={{ bottom: (avg / max) * H }}
          />
        )}
        {weeks.map((w, i) => {
          const v = vals[i];
          const last = i === weeks.length - 1;
          return (
            <div key={w.week_start} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              <span className={cn('figures text-[0.6rem] font-bold', last ? 'text-foreground' : 'text-muted-foreground')}>
                {v ? faNum(metric === 'km' ? kmText(v) : v) : ''}
              </span>
              <span
                className={cn('w-full rounded-t-md transition-all', last ? 'bg-primary' : 'bg-primary/25')}
                style={{ height: Math.max(3, (v / max) * (H - 18)) }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-1.5">
        {weeks.map((w, i) => (
          <span key={w.week_start} className="figures flex-1 truncate text-center text-[0.55rem] text-muted-foreground">
            {i === weeks.length - 1 ? 'این هفته' : faDateShort(w.week_start).split(' ')[0]}
          </span>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
        {metric === 'load' && (
          <span className="inline-flex items-center gap-2">
            <span className={cn('size-2.5 rounded-full', STATUS_DOT[status.tone])} />
            <b>{status.label}</b>
            {ratio !== null && (
              <span className="figures text-muted-foreground">(این هفته {faNum(Math.round(ratio * 100))}٪ میانگین)</span>
            )}
          </span>
        )}
        {avg > 0 && (
          <span className="ms-auto inline-flex items-center gap-1.5 text-[0.65rem] text-muted-foreground">
            <span className="w-4 border-t-2 border-dashed border-foreground/30" />
            میانگین ۴ هفته
          </span>
        )}
      </div>
    </div>
  );
}
