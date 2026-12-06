// The phone bar.
//
// The top-right corner of a phone is the hardest place to reach one-handed,
// and that is where this app's navigation used to live — for something people
// open at 5am holding a water bottle. Below sm the destinations move to the
// thumb; above it the top bar keeps them and this is not rendered.
//
// It also buys back the room the top bar had run out of: labels are full
// length here, where the header had to shorten «اطلاعیه‌ها» to «اخبار» to fit
// a 360px screen.

import { useState } from 'react';
import { linksFor, useNavState, useIsPhone } from './nav';
import { cn } from '../../lib/utils';

export function BottomNav({ isCoach = false }: { isCoach?: boolean }) {
  const { path, unread } = useNavState();
  const phone = useIsPhone();
  const links = linksFor(isCoach);
  // The tap lights the tab up now, not when the page finishes arriving. Even
  // a fast navigation has a gap, and a bar that does not react reads as a
  // missed press — so people press it again.
  const [pending, setPending] = useState<string | null>(null);

  if (!phone) return null;

  return (
    <nav
      aria-label="ناوبری"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-3"
      style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.6rem)' }}
    >
      {/* Floating, so the page runs under it and the bar reads as a tool in
          the hand rather than the floor of the screen. */}
      <div className="nib pointer-events-auto mx-auto flex max-w-md items-stretch gap-1 border border-border bg-card/85 p-1.5 shadow-[0_10px_40px_-10px_rgba(15,26,46,0.35)] backdrop-blur-xl">
        {links.map((l) => {
          const active = (pending ?? path) === l.href;
          return (
            <a
              key={l.href}
              href={l.href}
              data-astro-prefetch="viewport"
              onClick={() => setPending(l.href)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'nib-sm relative flex flex-1 flex-col items-center gap-0.5 py-2 transition-all',
                active ? 'bg-accent text-primary' : 'text-muted-foreground active:scale-95',
              )}
            >
              <span className="relative">
                <l.Icon className="size-5" strokeWidth={active ? 2.5 : 2} />
                {l.feed && unread && !active && (
                  <span
                    aria-label="اطلاعیه‌ی جدید"
                    className="absolute -end-1 -top-1 size-2 rounded-full bg-primary ring-2 ring-background"
                  />
                )}
              </span>
              <span className={cn('text-[0.66rem]', active && 'font-bold')}>{l.label}</span>
            </a>
          );
        })}
      </div>
    </nav>
  );
}
