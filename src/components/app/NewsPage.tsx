// The club: what everyone has been running, and what Salar has announced.
//
// Three views of one page. «همه» is the stream of the club's activities with
// Salar's latest announcement pinned above it while it is fresh, so news is
// not buried under twenty workouts. «فعالیت‌ها» is the stream alone, and
// «اطلاعیه‌ها» is the announcements page it always was, composer included.

import { useEffect, useState } from 'react';
import { navigate } from '../../lib/router.js';
import { Users, ChevronLeft, Megaphone } from 'lucide-react';
import { supabase } from '../../lib/supabase.js';
import { getProfile, getSessionUser, cachedProfile } from '../../lib/session.js';
import { startOutbox } from '../../lib/outbox.js';
import { Feed } from './Feed';
import { ActivityList } from './ActivityList';
import { Avatar } from './Avatar';
import { today } from '../../lib/plan.js';
import type { Me } from './ActivityThread';
import { cn } from '../../lib/utils';

type Tab = 'all' | 'activities' | 'news';
const TABS: [Tab, string][] = [['all', 'همه'], ['activities', 'فعالیت‌ها'], ['news', 'اطلاعیه‌ها']];
const TAB_KEY = 'jeyrun.club_tab';

function initialTab(): Tab {
  // A link from a notification about an announcement opens on announcements.
  const want = new URLSearchParams(window.location.search).get('tab') as Tab | null;
  let saved: Tab | null = null;
  try { saved = localStorage.getItem(TAB_KEY) as Tab | null; } catch {}
  const pick = want || saved;
  return pick && TABS.some(([t]) => t === pick) ? pick : 'all';
}

export function NewsPage() {
  const [cp] = useState(() => {
    const p = cachedProfile();
    return p && (p.role === 'coach' || p.status === 'approved') ? p : null;
  });
  const [loading, setLoading] = useState(!cp);
  const [me, setMe] = useState<Me | null>(cp ? { id: cp.id, full_name: cp.full_name, avatar_path: cp.avatar_path ?? null, role: cp.role } : null);
  const [isCoach, setIsCoach] = useState(cp?.role === 'coach');
  const [tab, setTab] = useState<Tab>(initialTab);
  const [loggedToday, setLoggedToday] = useState(true);

  useEffect(() => {
    (async () => {
      const user = await getSessionUser(supabase);
      if (!user) { navigate('/app/login', { replace: true }); return; }
      startOutbox(user.id);
      const p = await getProfile(supabase, user.id);
      if (!p) { setLoading(false); return; }
      if (p.role !== 'coach' && p.status !== 'approved') {
        navigate('/app/pending', { replace: true });
        return;
      }
      setMe({ id: p.id, full_name: p.full_name, avatar_path: p.avatar_path ?? null, role: p.role });
      setIsCoach(p.role === 'coach');
      setLoading(false);
      // Has this runner logged anything today? If not, the feed opens with
      // an invitation to — the club's page is where the habit is seen.
      if (p.role !== 'coach') {
        const { data } = await supabase.from('day_logs').select('done')
          .eq('student_id', p.id).eq('day', today()).maybeSingle();
        setLoggedToday(!!data?.done);
      }
    })();
  }, []);

  function choose(t: Tab) {
    setTab(t);
    try { localStorage.setItem(TAB_KEY, t); } catch {}
  }

  return (
    <div className="min-h-screen">
      <main className="mx-auto flex max-w-2xl flex-col gap-4 px-5 pb-28 pt-6 sm:pb-20">
        <div className="flex items-center gap-2 px-1">
          <Users className="size-5 text-primary" />
          <h1 className="display text-3xl">باشگاه</h1>
        </div>

        <div className="flex gap-1 rounded-full bg-secondary p-1">
          {TABS.map(([t, label]) => (
            <button
              key={t}
              type="button"
              onClick={() => choose(t)}
              aria-pressed={tab === t}
              className={cn(
                'nib-pill flex-1 px-3 py-1.5 text-sm font-bold transition-all',
                tab === t ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {loading || !me ? (
          <>
            <div className="h-10 animate-pulse rounded-2xl bg-muted" />
            <div className="h-40 animate-pulse rounded-2xl bg-muted" />
          </>
        ) : tab === 'news' ? (
          <Feed me={me} isCoach={isCoach} page />
        ) : (
          <>
            {tab === 'all' && !isCoach && !loggedToday && (
              <a
                href="/app"
                className="nib flex items-center gap-3 border border-dashed border-primary/40 bg-accent/40 p-4 transition-colors hover:bg-accent/70"
              >
                <Avatar name={me.full_name} path={me.avatar_path} size={42} />
                <span className="min-w-0 flex-1">
                  <b className="block text-sm">امروز تمرین کردی؟</b>
                  <span className="block text-xs text-muted-foreground">ثبتش کن تا سالار و بچه‌ها ببینند.</span>
                </span>
                <span className="nib-pill inline-flex shrink-0 items-center gap-1 bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground">
                  ثبت تمرین
                  <ChevronLeft className="size-3.5" />
                </span>
              </a>
            )}
            {tab === 'all' && isCoach && (
              <button
                type="button"
                onClick={() => choose('news')}
                className="nib flex items-center gap-3 border border-dashed border-primary/40 bg-accent/40 p-4 text-start transition-colors hover:bg-accent/70"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <Megaphone className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <b className="block text-sm">خبری برای باشگاه داری؟</b>
                  <span className="block text-xs text-muted-foreground">یک اطلاعیه بنویس؛ برای همه اعلان می‌رود.</span>
                </span>
                <ChevronLeft className="size-4 shrink-0 text-muted-foreground" />
              </button>
            )}
            {tab === 'all' && <Feed me={me} isCoach={isCoach} pinned />}
            <ActivityList me={me} empty="هنوز کسی فعالیتی ثبت نکرده." />
          </>
        )}
      </main>
    </div>
  );
}
