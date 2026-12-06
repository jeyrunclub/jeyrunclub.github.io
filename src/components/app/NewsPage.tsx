// The club: what everyone has been running, and what Salar has announced.
//
// Three views of one page. «همه» is the stream of the club's activities with
// Salar's latest announcement pinned above it while it is fresh, so news is
// not buried under twenty workouts. «فعالیت‌ها» is the stream alone, and
// «اطلاعیه‌ها» is the announcements page it always was, composer included.

import { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { supabase } from '../../lib/supabase.js';
import { getProfile, getSessionUser } from '../../lib/session.js';
import { startOutbox } from '../../lib/outbox.js';
import { AppHeader } from './AppHeader';
import { Feed } from './Feed';
import { ActivityList } from './ActivityList';
import type { Me } from './ActivityThread';
import { cn } from '../../lib/utils';

type Tab = 'all' | 'activities' | 'news';
const TABS: [Tab, string][] = [['all', 'همه'], ['activities', 'فعالیت‌ها'], ['news', 'اطلاعیه‌ها']];
const TAB_KEY = 'jeyrun.club_tab';

export function NewsPage() {
  const [loading, setLoading] = useState(true);
  const [me, setMe] = useState<Me | null>(null);
  const [isCoach, setIsCoach] = useState(false);
  const [tab, setTab] = useState<Tab>('all');

  useEffect(() => {
    // A link from a notification about an announcement opens on announcements.
    const want = new URLSearchParams(window.location.search).get('tab') as Tab | null;
    let saved: Tab | null = null;
    try { saved = localStorage.getItem(TAB_KEY) as Tab | null; } catch {}
    const pick = want || saved;
    if (pick && TABS.some(([t]) => t === pick)) setTab(pick);

    (async () => {
      const user = await getSessionUser(supabase);
      if (!user) { window.location.replace('/app/login'); return; }
      startOutbox(user.id);
      const p = await getProfile(supabase, user.id);
      if (!p) { setLoading(false); return; }
      if (p.role !== 'coach' && p.status !== 'approved') {
        window.location.replace('/app/pending');
        return;
      }
      setMe({ id: p.id, full_name: p.full_name, avatar_path: p.avatar_path ?? null, role: p.role });
      setIsCoach(p.role === 'coach');
      setLoading(false);
    })();
  }, []);

  function choose(t: Tab) {
    setTab(t);
    try { localStorage.setItem(TAB_KEY, t); } catch {}
  }

  return (
    <div className="min-h-screen">
      <AppHeader isCoach={isCoach} />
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
            {tab === 'all' && <Feed me={me} isCoach={isCoach} pinned />}
            <ActivityList me={me} empty="هنوز کسی فعالیتی ثبت نکرده." />
          </>
        )}
      </main>
    </div>
  );
}
