// One activity on its own page, comments open. This is where a notification
// lands — "Salar commented on your run" — so it has to work from a cold start.

import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { supabase } from '../../lib/supabase.js';
import { getProfile, getSessionUser } from '../../lib/session.js';
import { fetchActivity, signedSessionUrls } from '../../lib/activities.js';
import { swr, put } from '../../lib/cache.js';
import { startOutbox } from '../../lib/outbox.js';
import { AppHeader } from './AppHeader';
import { ActivityCard, type Activity } from './ActivityCard';
import type { Me } from './ActivityThread';
import { Card } from '../ui/card';

export function ActivityPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [a, setA] = useState<Activity | null | undefined>(undefined);
  const [urls, setUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    let alive = true;
    (async () => {
      const user = await getSessionUser(supabase);
      if (!user) { window.location.replace('/app/login'); return; }
      startOutbox(user.id);
      const p = await getProfile(supabase, user.id);
      if (!p) return;
      if (p.role !== 'coach' && p.status !== 'approved') { window.location.replace('/app/pending'); return; }
      if (!alive) return;
      setMe({ id: p.id, full_name: p.full_name, avatar_path: p.avatar_path ?? null, role: p.role });

      const id = new URLSearchParams(window.location.search).get('id');
      if (!id) { setA(null); return; }
      const apply = (row: Activity | null) => { if (alive) setA(row); };
      swr(`act:${id}`, async () => {
        const { activity, error } = await fetchActivity(supabase, id);
        if (error) throw error;
        return activity;
      }, { maxAge: 15000, onFresh: apply }).then(apply).catch(() => apply(null));
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!a?.photos.length) return;
    signedSessionUrls(supabase, a.photos).then(setUrls);
  }, [a?.id, a?.photos.join('|')]);

  return (
    <div className="min-h-screen">
      <AppHeader isCoach={me?.role === 'coach'} />
      <main className="mx-auto flex max-w-2xl flex-col gap-4 px-5 pb-28 pt-6 sm:pb-20">
        <button
          type="button"
          onClick={() => (history.length > 1 ? history.back() : window.location.assign('/app/news'))}
          className="inline-flex w-fit items-center gap-1.5 text-sm font-bold text-muted-foreground hover:text-foreground"
        >
          <ArrowRight className="size-4" />
          بازگشت
        </button>

        {a === undefined || !me ? (
          <div className="h-56 animate-pulse rounded-2xl bg-muted" />
        ) : a === null ? (
          <Card className="p-10 text-center text-sm text-muted-foreground">
            این فعالیت پیدا نشد؛ شاید حذف شده یا اتصال نیست.
          </Card>
        ) : (
          <ActivityCard
            a={a}
            me={me}
            urls={urls}
            open
            onChange={(next) => { setA(next); put(`act:${next.id}`, next); }}
          />
        )}
      </main>
    </div>
  );
}
