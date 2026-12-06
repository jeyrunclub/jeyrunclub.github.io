// The game at a glance, under today's session: level and XP to the next,
// the streak with its freeze, and this week's XP in the league.

import { useEffect, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { supabase } from '../../lib/supabase.js';
import { fetchGame, levelFor } from '../../lib/game.js';
import { fetchMemberProfile } from '../../lib/activities.js';
import { badgesFor } from '../../lib/training.js';
import { swr, put, peek, drop } from '../../lib/cache.js';
import { confetti, floatText, banner } from '../../lib/celebrate.js';
import { faNum } from '../../lib/plan.js';
import { Card } from '../ui/card';
import { cn } from '../../lib/utils';

export type Game = {
  xp_total: number; xp_week: number; streak: number; best_streak: number;
  freezes_left: number; frozen_days: string[];
};

export const GAME_EVENT = 'jeyrun:game';

export function useGame(uid: string | null) {
  const [game, setGame] = useState<Game | null>(() => (uid ? peek(`game:${uid}`) : null) || null);
  useEffect(() => {
    if (!uid) return;
    let alive = true;
    const apply = (g: Game | null) => { if (alive && g) setGame(g); };
    const load = () => swr(`game:${uid}`, async () => {
      const g = await fetchGame(supabase, uid);
      if (!g) throw new Error('no game');
      return g;
    }, { maxAge: 15000, onFresh: apply }).then(apply).catch(() => {});
    load();
    const on = () => { const g = peek(`game:${uid}`); if (g) apply(g); };
    window.addEventListener(GAME_EVENT, on);
    return () => { alive = false; window.removeEventListener(GAME_EVENT, on); };
  }, [uid]);
  return game;
}

const STREAK_MILESTONES = [3, 7, 14, 21, 30, 50, 75, 100];

// After a session is ticked: confetti where the finger was, "+N XP", then —
// once the server has the new numbers — a level-up, a streak milestone or a
// new badge, each announced once.
export async function celebrateTick(uid: string, xpGain: number, at?: { x: number; y: number }) {
  confetti(at ? { x: at.x, y: at.y } : undefined);
  floatText(`${faNum(xpGain)} امتیاز ✨`, at ? { x: at.x, y: at.y - 20 } : undefined);

  const before: Game | null = peek(`game:${uid}`) || null;
  drop(`game:${uid}`);
  const after = await fetchGame(supabase, uid);
  if (!after) return;
  put(`game:${uid}`, after);
  window.dispatchEvent(new CustomEvent(GAME_EVENT));

  if (before) {
    const l0 = levelFor(before.xp_total), l1 = levelFor(after.xp_total);
    if (l1.number > l0.number) {
      setTimeout(() => {
        confetti({ count: 160 });
        banner({ icon: l1.icon, title: `سطح تازه: ${l1.name}!`, body: `${faNum(after.xp_total)} امتیاز — جیران بهت افتخار می‌کنه` });
      }, 700);
      return;
    }
    const hit = STREAK_MILESTONES.find((m) => before.streak < m && after.streak >= m);
    if (hit) {
      setTimeout(() => banner({ icon: '🔥', title: `${faNum(hit)} جلسه پشت سر هم!`, body: 'زنجیره داره قوی‌تر می‌شه' }), 700);
      return;
    }
  }

  // Badges: compare with what this phone has already celebrated.
  const { profile } = await fetchMemberProfile(supabase, uid);
  if (!profile) return;
  const earned = badgesFor({ ...profile, total_km: Number(profile.total_km) || 0, longest_km: Number(profile.longest_km) || 0 })
    .filter((b: any) => b.earned);
  const key = `jeyrun.badges.${uid}`;
  let seen: string[] | null = null;
  try { seen = JSON.parse(localStorage.getItem(key) || 'null'); } catch {}
  try { localStorage.setItem(key, JSON.stringify(earned.map((b: any) => b.id))); } catch {}
  if (!seen) return;                 // first time on this phone: just remember
  const fresh = earned.find((b: any) => !seen!.includes(b.id));
  if (fresh) setTimeout(() => banner({ icon: fresh.icon, title: `نشان تازه: ${fresh.title}`, body: fresh.hint }), 700);
}

export function GameBar({ uid }: { uid: string }) {
  const game = useGame(uid);
  if (!game) return <div className="h-24 animate-pulse rounded-2xl bg-muted" />;
  const lv = levelFor(game.xp_total);

  return (
    <Card className="p-4">
      <div className="flex items-center gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-brand-50 to-brand-100 text-2xl shadow-[inset_0_0_0_2px_var(--primary)]">
          {lv.icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <b className="truncate text-sm">سطح {faNum(lv.number)} — {lv.name}</b>
            <span className="figures shrink-0 text-xs font-bold text-muted-foreground">{faNum(game.xp_total)} امتیاز</span>
          </div>
          <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-gradient-to-l from-saffron to-[#d98e00] transition-all duration-700"
              style={{ width: `${Math.max(3, lv.progress * 100)}%` }}
            />
          </div>
          <p className="figures mt-1 text-[0.65rem] text-muted-foreground">
            {faNum(lv.toNext)} امتیاز تا سطح بعد
          </p>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className={cn(
          'nib-sm flex items-center gap-2 px-3 py-2',
          game.streak > 0 ? 'bg-primary/10' : 'bg-secondary',
        )}>
          <span className={cn('text-2xl leading-none', game.streak === 0 && 'grayscale')}>🔥</span>
          <div className="min-w-0">
            <div className="figures text-lg font-extrabold leading-none">{faNum(game.streak)}</div>
            <div className="mt-0.5 text-[0.62rem] font-semibold text-muted-foreground">
              زنجیره — {game.freezes_left ? '🧊 فریز آماده' : '🧊 فریز این هفته رفت'}
            </div>
          </div>
        </div>
        <a href="/app/leaderboard" className="nib-sm flex items-center gap-2 bg-secondary px-3 py-2 transition-colors hover:bg-accent">
          <span className="text-2xl leading-none">🏆</span>
          <div className="min-w-0 flex-1">
            <div className="figures text-lg font-extrabold leading-none">{faNum(game.xp_week)}</div>
            <div className="mt-0.5 text-[0.62rem] font-semibold text-muted-foreground">امتیاز این هفته — لیگ</div>
          </div>
          <ChevronLeft className="size-4 shrink-0 text-muted-foreground" />
        </a>
      </div>
    </Card>
  );
}
