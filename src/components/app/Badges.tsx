// Medals on the profile: earned ones in colour, the rest faded with how far
// there is to go. Tapping one says what it is for.

import { useState } from 'react';
import { badgesFor, faNum } from '../../lib/training.js';
import { cn } from '../../lib/utils';

export function Badges({ member }: { member: any }) {
  const list = badgesFor(member);
  const [open, setOpen] = useState<string | null>(null);
  const earned = list.filter((b) => b.earned).length;
  const shown = open ? list.find((b) => b.id === open) : null;

  return (
    <div>
      <div className="mb-3 flex items-baseline gap-2">
        <h3 className="display text-xl">نشان‌ها</h3>
        <span className="figures text-xs text-muted-foreground">{faNum(earned)} از {faNum(list.length)}</span>
      </div>
      <div className="grid grid-cols-5 gap-2">
        {list.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => setOpen((v) => (v === b.id ? null : b.id))}
            aria-pressed={open === b.id}
            className="flex flex-col items-center gap-1"
          >
            <span
              className={cn(
                'relative flex size-13 items-center justify-center rounded-full text-2xl transition-transform',
                b.earned
                  ? 'bg-gradient-to-b from-brand-50 to-brand-100 shadow-[inset_0_0_0_2px_var(--primary)] active:scale-95'
                  : 'bg-muted grayscale',
                open === b.id && 'scale-110',
              )}
            >
              <span className={cn(!b.earned && 'opacity-35')}>{b.icon}</span>
              {!b.earned && b.progress > 0 && (
                <svg className="absolute inset-0 -rotate-90" viewBox="0 0 52 52" aria-hidden>
                  <circle cx="26" cy="26" r="24" fill="none" stroke="var(--primary)" strokeOpacity=".55"
                          strokeWidth="2.5" strokeLinecap="round"
                          strokeDasharray={`${2 * Math.PI * 24 * b.progress} 999`} />
                </svg>
              )}
            </span>
            <span className={cn('line-clamp-1 text-[0.6rem] font-bold', b.earned ? 'text-foreground' : 'text-muted-foreground')}>
              {b.title}
            </span>
          </button>
        ))}
      </div>
      {shown && (
        <p className="rise mt-3 rounded-xl bg-secondary/70 px-3 py-2 text-center text-xs">
          <b>{shown.icon} {shown.title}</b> — {shown.hint}
          {!shown.earned && <span className="figures text-muted-foreground"> · {faNum(Math.round(shown.progress * 100))}٪ راه</span>}
        </p>
      )}
    </div>
  );
}
