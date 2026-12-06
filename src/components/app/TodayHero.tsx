// The top of the runner's home, Garmin's "today" idea in the club's crimson:
// today's session as the headline, Salar's note under it, and one big tick.
// Everything else on the page is below the fold on purpose.

import { Check, Loader2 } from 'lucide-react';
import { faDateLong, today } from '../../lib/plan.js';
import { sessionType } from '../../lib/session-type.js';
import { Avatar } from './Avatar';
import { cn } from '../../lib/utils';

export function TodayHero({ name, avatar, workout, note, done, busy, onTick, weekDots }: {
  name: string | null;
  avatar: string | null;
  workout: string;
  note: string;
  done: boolean;
  busy?: boolean;
  onTick?: () => void;
  /** One per day of the week: 0 nothing planned, 1 planned, 2 done. */
  weekDots: number[];
}) {
  const first = (name || '').trim().split(/\s+/)[0] || '';
  const type = sessionType(workout);
  const lines = workout.trim().split('\n').filter(Boolean);
  const rest = !workout.trim() || type?.key === 'rest';

  return (
    <section className="rise nib relative overflow-hidden bg-gradient-to-bl from-brand-500 via-brand-500 to-brand-700 p-6 text-white shadow-lg shadow-brand-600/25">
      <span aria-hidden className="strokes pointer-events-none absolute inset-0" />
      <span aria-hidden className="pointer-events-none absolute -top-20 -start-12 size-52 rounded-full bg-white/15 blur-3xl" />
      <img src="/images/logo.png" alt="" aria-hidden
           className="pointer-events-none absolute -bottom-6 end-2 h-28 w-36 object-contain opacity-15 brightness-0 invert" />

      <div className="relative">
        <div className="flex items-center gap-2.5">
          <a href="/app/profile" className="rounded-full ring-2 ring-white/30">
            <Avatar name={name} path={avatar} size={36} className="bg-white/20 text-white" />
          </a>
          <div className="min-w-0">
            <p className="text-sm font-bold">سلام {first}</p>
            <p className="figures text-[0.7rem] text-white/75">{faDateLong(today())}</p>
          </div>
          {type && !rest && (
            <span className="ms-auto rounded-full bg-white/18 px-2.5 py-1 text-[0.68rem] font-bold backdrop-blur">
              {type.label}
            </span>
          )}
        </div>

        <p className="mt-5 text-xs font-bold text-white/70">تمرین امروز</p>
        {rest ? (
          <h1 className="display mt-1 text-4xl">{workout.trim() ? 'استراحت' : 'امروز برنامه‌ای نداری'}</h1>
        ) : (
          <div className="mt-1">
            <h1 dir="auto" className="display text-right text-3xl leading-snug">{lines[0]}</h1>
            {lines.slice(1).map((l, i) => (
              <p key={i} dir="auto" className="text-right text-sm text-white/85">{l}</p>
            ))}
          </div>
        )}
        {note.trim() && (
          <p dir="auto" className="nib-sm mt-3 bg-black/15 px-3 py-2 text-right text-xs leading-6 text-white/90">
            <b>سالار:</b> {note.trim()}
          </p>
        )}

        {!rest && onTick && (
          <button
            type="button"
            onClick={onTick}
            disabled={busy}
            aria-pressed={done}
            className={cn(
              'nib-pill mt-5 flex w-full items-center justify-center gap-2 py-3.5 text-sm font-extrabold shadow-lg transition-all active:scale-[0.98]',
              done ? 'bg-white/20 text-white ring-2 ring-white/60' : 'bg-white text-brand-600 hover:bg-white/95',
            )}
          >
            {busy ? <Loader2 className="size-5 animate-spin" />
              : <span className={cn('flex size-6 items-center justify-center rounded-full', done ? 'bg-white text-brand-600 tick-pop' : 'border-2 border-brand-500')}>
                  {done && <Check className="size-4" strokeWidth={3} />}
                </span>}
            {done ? 'انجام شد — آفرین!' : 'انجامش دادم'}
          </button>
        )}

        <div className="mt-5 flex gap-1.5" aria-hidden>
          {weekDots.map((d, i) => (
            <span key={i} className={cn('h-1.5 flex-1 rounded-full', d === 2 ? 'bg-white' : d === 1 ? 'bg-white/45' : 'bg-white/20')} />
          ))}
        </div>
      </div>
    </section>
  );
}
