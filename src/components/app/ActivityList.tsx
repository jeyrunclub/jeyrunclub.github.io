// A list of activities: the whole club's (the feed) or one runner's (their
// profile). Twenty at a time, newest first, with "more" at the end. The first
// page is cached on the phone so the list opens offline.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from '../../lib/supabase.js';
import { fetchActivities, signedSessionUrls, cachedSignedUrls } from '../../lib/activities.js';
import { weekSaturdayOf, weekRelativeLabel, weekLabel, today, addDays, faDateShort, DAYS_FA } from '../../lib/plan.js';
import { swr, put, peek } from '../../lib/cache.js';
import { ActivityCard, type Activity } from './ActivityCard';
import type { Me } from './ActivityThread';
import { Card } from '../ui/card';
import { Button } from '../ui/button';

const PAGE = 20;

export function ActivityList({ me, user, groupByWeek = false, empty }: {
  me: Me;
  /** One runner; leave out for the whole club. */
  user?: string;
  groupByWeek?: boolean;
  empty?: string;
}) {
  const key = `acts:${user || 'all'}`;
  const [rows, setRows] = useState<Activity[] | null>(() => peek(key) || null);
  const [more, setMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  const [urls, setUrls] = useState<Record<string, string>>(() => cachedSignedUrls((peek(key) || []).flatMap((r: Activity) => r.photos)));
  const signed = useRef(new Set<string>());
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    setRows(peek(key) || null); setMore(true); setError(false);
    const apply = (r: Activity[]) => {
      if (!alive || !r) return;
      setRows(r);
      setMore(r.length >= PAGE);
    };
    swr(key, async () => {
      const { rows: r, error: err } = await fetchActivities(supabase, { user: user || null, limit: PAGE });
      if (err) throw err;
      return r;
    }, { maxAge: 20000, onFresh: apply })
      .then(apply)
      .catch(() => { if (alive) { setError(true); setRows((r) => r || []); } });
    return () => { alive = false; };
  }, [key]);

  // Sign every photo not yet signed, in one request.
  useEffect(() => {
    const paths = (rows || []).flatMap((r) => r.photos).filter((p) => !signed.current.has(p));
    if (!paths.length) return;
    paths.forEach((p) => signed.current.add(p));
    signedSessionUrls(supabase, paths).then((m: Record<string, string>) => setUrls((u) => ({ ...u, ...m })));
  }, [rows]);

  const loadMore = useCallback(async () => {
    if (!rows?.length) return;
    const last = rows[rows.length - 1];
    setLoadingMore(true);
    const { rows: r, error: err } = await fetchActivities(supabase, user
      ? { user, beforeDay: last.day, limit: PAGE }
      : { before: last.created_at, limit: PAGE });
    setLoadingMore(false);
    if (err) { setError(true); return; }
    setRows((prev) => [...(prev || []), ...r.filter((x: Activity) => !(prev || []).some((p) => p.id === x.id))]);
    setMore(r.length >= PAGE);
  }, [rows, user]);

  // The next page loads by itself as the end of the list comes into view.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !more || loadingMore || error || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) loadMore();
    }, { rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [more, loadingMore, error, loadMore]);

  function update(a: Activity) {
    setRows((prev) => {
      const next = (prev || []).map((r) => (r.id === a.id ? a : r));
      put(key, next.slice(0, PAGE));
      return next;
    });
  }

  if (!rows) {
    return (
      <div className="flex flex-col gap-3">
        <div className="h-40 animate-pulse rounded-2xl bg-muted" />
        <div className="h-40 animate-pulse rounded-2xl bg-muted" />
      </div>
    );
  }

  if (!rows.length) {
    return (
      <Card className="p-8 text-center text-sm text-muted-foreground">
        {error ? 'بدون اتصال چیزی برای نشان دادن نیست.' : (empty || 'هنوز فعالیتی ثبت نشده.')}
      </Card>
    );
  }

  let lastGroup = '';
  return (
    <div className="flex flex-col gap-3">
      {rows.map((a) => {
        // A profile groups by training week; the club feed by the day things
        // were logged — «امروز», «دیروز», then the date.
        const group = groupByWeek ? weekSaturdayOf(a.day) : localDay(a.created_at);
        const header = group !== lastGroup;
        lastGroup = group;
        return (
          <div key={a.id} className="flex flex-col gap-3">
            {header && (groupByWeek ? (
              <div className="mt-2 flex items-baseline gap-2 px-1">
                <h3 className="text-sm font-bold">{weekRelativeLabel(group)}</h3>
                <span className="figures text-[0.7rem] text-muted-foreground">{weekLabel(group)}</span>
              </div>
            ) : (
              <div className="mt-1 flex items-center gap-3 px-1">
                <span className="h-px flex-1 bg-border" />
                <span className="text-xs font-bold text-muted-foreground">{dayHeading(group)}</span>
                <span className="h-px flex-1 bg-border" />
              </div>
            ))}
            <ActivityCard a={a} me={me} urls={urls} showAuthor={!user} onChange={update} />
          </div>
        );
      })}

      {more && (
        <div ref={sentinel} className="flex justify-center py-2">
          {/* Still a button, for browsers without the observer and for when a
              page failed to load. */}
          <Button variant="ghost" size="sm" onClick={loadMore} disabled={loadingMore} className="text-muted-foreground">
            {loadingMore && <Loader2 className="size-4 animate-spin" />}
            {loadingMore ? 'در حال بارگذاری…' : 'بیشتر'}
          </Button>
        </div>
      )}
    </div>
  );
}

function localDay(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dayHeading(iso: string) {
  const now = today();
  if (iso === now) return 'امروز';
  if (iso === addDays(now, -1)) return 'دیروز';
  const dow = new Date(iso + 'T00:00:00').getDay();
  return `${DAYS_FA[(dow + 1) % 7]} ${faDateShort(iso)}`;
}
