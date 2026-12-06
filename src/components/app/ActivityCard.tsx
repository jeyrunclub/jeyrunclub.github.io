// One activity as the club sees it: who, which day, what was planned, how it
// went, the photos, and the likes and comments under it. The same card is used
// in the club feed, on a runner's profile and on the activity's own page.

import { useState } from 'react';
import { Check, Heart, MessageCircle, X } from 'lucide-react';
import { supabase } from '../../lib/supabase.js';
import { fetchActivityLikers, setActivityLike } from '../../lib/activities.js';
import { faDateShort, DAYS_FA, faNum } from '../../lib/plan.js';
import { faSince } from '../../lib/feed.js';
import { isOffline, queueLike } from '../../lib/outbox.js';
import { sessionType, typeClasses } from '../../lib/session-type.js';
import { Avatar } from './Avatar';
import { DayLines, TypeBadge } from './PlanWeek';
import { PhotoGrid, PhotoViewer } from './PhotoViewer';
import { ActivityThread, type Me } from './ActivityThread';
import { Card } from '../ui/card';
import { cn } from '../../lib/utils';

export type Activity = {
  id: string;
  student_id: string;
  full_name: string | null;
  avatar_path: string | null;
  day: string;
  done: boolean;
  note: string | null;
  workout: string | null;
  created_at: string;
  updated_at: string;
  photos: string[];
  like_count: number;
  comment_count: number;
  liked_by_me: boolean;
};

export function dayTitle(iso: string) {
  const dow = new Date(iso + 'T00:00:00').getDay();
  return `${DAYS_FA[(dow + 1) % 7]} ${faDateShort(iso)}`;
}

export function ActivityCard({ a, me, urls, showAuthor = true, open: openAtFirst = false, onChange }: {
  a: Activity;
  me: Me;
  /** Signed URLs by path, fetched once for the whole list. */
  urls: Record<string, string>;
  showAuthor?: boolean;
  open?: boolean;
  onChange?: (a: Activity) => void;
}) {
  const [open, setOpen] = useState(openAtFirst);
  const [viewer, setViewer] = useState<number | null>(null);
  const [likers, setLikers] = useState<any[] | null | false>(false);
  const [popped, setPopped] = useState(0);
  const mine = a.student_id === me.id;
  const canLike = !mine;

  // The count moves before the network does; offline, the like waits in the
  // outbox and the heart stays lit.
  async function toggleLike() {
    const on = !a.liked_by_me;
    if (on) setPopped((n) => n + 1);
    const next = { ...a, liked_by_me: on, like_count: Math.max(0, a.like_count + (on ? 1 : -1)) };
    onChange?.(next);
    if (isOffline()) { await queueLike(me.id, a.id, on); return; }
    const { error } = await setActivityLike(supabase, a.id, me.id, on);
    if (error) {
      if (/fetch|network/i.test(error.message || '')) { await queueLike(me.id, a.id, on); return; }
      onChange?.(a);
    }
  }

  async function showLikers() {
    setLikers(null);
    setLikers(await fetchActivityLikers(supabase, a.id));
  }

  const photoUrls = a.photos.map((p) => urls[p]);
  const type = sessionType(a.workout);
  const tc = typeClasses(type);

  return (
    <Card className="relative overflow-hidden">
      {/* The session's colour down the leading edge: a week of the club's
          runs reads at a glance as easy, tempo, long, intervals. */}
      <span aria-hidden className={cn('absolute inset-y-0 start-0 w-1', type ? tc.rail : 'bg-border')} />
      <div className="p-4 sm:p-5">
        <div className="flex items-center gap-2.5">
          {showAuthor && (
            <a href={`/app/profile?u=${a.student_id}`} className="shrink-0">
              <Avatar name={a.full_name} path={a.avatar_path} size={40} />
            </a>
          )}
          <div className="min-w-0 flex-1">
            {showAuthor && (
              <a href={`/app/profile?u=${a.student_id}`} className="block truncate text-sm font-bold hover:underline">
                {a.full_name || '(بدون نام)'}
              </a>
            )}
            <a
              href={`/app/activity?id=${a.id}`}
              className={cn(
                'figures block truncate hover:underline',
                showAuthor ? 'text-[0.7rem] text-muted-foreground' : 'text-sm font-bold',
              )}
            >
              {dayTitle(a.day)}
              {showAuthor && <span> · {faSince(a.created_at)}</span>}
            </a>
          </div>
          {a.done ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-easy/12 px-2 py-0.5 text-[0.68rem] font-bold text-easy">
              <Check className="size-3" strokeWidth={3} />
              انجام شد
            </span>
          ) : (
            <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[0.68rem] font-bold text-muted-foreground">
              یادداشت
            </span>
          )}
        </div>

        {a.workout && (
          <div className={cn('nib-sm mt-3 px-3 py-2', tc.bg)}>
            <TypeBadge workout={a.workout} className="mb-1" />
            <DayLines text={a.workout} className="text-xs text-muted-foreground" />
          </div>
        )}

        {a.note?.trim() && (
          <p dir="auto" className="mt-3 whitespace-pre-line text-right text-[0.95rem] leading-7">{a.note.trim()}</p>
        )}

        {a.photos.length > 0 && (
          <div className="mt-3">
            <PhotoGrid urls={photoUrls} onOpen={setViewer} />
          </div>
        )}

        <div className="mt-3 flex items-center gap-1">
          <button
            type="button"
            onClick={canLike ? toggleLike : undefined}
            disabled={!canLike}
            aria-pressed={a.liked_by_me}
            aria-label="پسندیدن"
            className={cn(
              'nib-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold transition-colors',
              a.liked_by_me
                ? 'bg-accent text-primary'
                : 'text-muted-foreground enabled:hover:bg-secondary enabled:hover:text-foreground',
              !canLike && 'cursor-default',
            )}
          >
            <Heart key={popped} className={cn('size-4', a.liked_by_me && 'fill-current', popped > 0 && a.liked_by_me && 'heart-pop')} />
          </button>
          {a.like_count > 0 && (
            <button
              type="button"
              onClick={showLikers}
              className="nib-pill px-2 py-1.5 text-xs font-bold text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              {faNum(a.like_count)} نفر
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className={cn(
              'nib-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold transition-colors',
              open ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
            )}
          >
            <MessageCircle className="size-4" />
            {a.comment_count > 0 ? faNum(a.comment_count) : 'نظر'}
          </button>
        </div>
      </div>

      {open && (
        <div className="border-t border-border bg-secondary/30 px-4 py-4 sm:px-5">
          <ActivityThread
            logId={a.id}
            ownerId={a.student_id}
            me={me}
            autoFocus={!openAtFirst}
            onCount={(n) => { if (n !== a.comment_count) onChange?.({ ...a, comment_count: n }); }}
          />
        </div>
      )}

      {viewer !== null && (
        <PhotoViewer
          urls={photoUrls.filter(Boolean) as string[]}
          start={viewer}
          onClose={() => setViewer(null)}
        />
      )}

      {likers !== false && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
          onClick={() => setLikers(false)}
        >
          <div
            className="nib m-3 max-h-[70vh] w-full max-w-sm overflow-y-auto border border-border bg-card p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center gap-2">
              <Heart className="size-4 fill-current text-primary" />
              <b className="text-sm">پسندیده‌اند</b>
              <button
                type="button" onClick={() => setLikers(false)} aria-label="بستن"
                className="ms-auto text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
            {!likers ? (
              <div className="h-16 animate-pulse rounded-xl bg-muted" />
            ) : (
              <div className="divide-y divide-border">
                {likers.map((l) => (
                  <a key={l.id} href={`/app/profile?u=${l.id}`} className="flex items-center gap-2.5 py-2.5">
                    <Avatar name={l.full_name} path={l.avatar_path} size={32} />
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold">{l.full_name || '(بدون نام)'}</span>
                    <span className="shrink-0 text-[0.65rem] text-muted-foreground">{faSince(l.liked_at)}</span>
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
