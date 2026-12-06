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
import { Avatar } from './Avatar';
import { DayLines, TypeBadge } from './PlanWeek';
import { PhotoFeature, PhotoViewer } from './PhotoViewer';
import { kmText, durationText, paceText, EFFORT, FEELINGS } from '../../lib/training.js';
import { painLabel, skipLabel } from './CheckIn';
import { Lock } from 'lucide-react';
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
  /** The three most recent likers, newest first. */
  likers?: { id: string; full_name: string | null; avatar_path: string | null }[];
  distance_km?: number | string | null;
  duration_s?: number | null;
  effort?: number | null;
  feeling?: number | null;
  /** Only returned to the runner and the coach. */
  private_note?: string | null;
  pain_areas?: string[] | null;
  pain_level?: number | null;
  skip_reason?: string | null;
  skip_note?: string | null;
  last_comment?: {
    id: string; body: string; created_at: string;
    author_id: string; author_name: string | null; author_avatar: string | null; author_role?: string | null;
    private?: boolean;
  } | null;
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
    const others = (a.likers || []).filter((l) => l.id !== me.id);
    const next = {
      ...a, liked_by_me: on, like_count: Math.max(0, a.like_count + (on ? 1 : -1)),
      likers: on ? [{ id: me.id, full_name: me.full_name, avatar_path: me.avatar_path }, ...others].slice(0, 3) : others,
    };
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

  return (
    <Card className="overflow-hidden">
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
          ) : a.skip_reason ? (
            <span className="shrink-0 rounded-full bg-tempo/15 px-2 py-0.5 text-[0.68rem] font-bold text-foreground">
              انجام نشد
            </span>
          ) : (
            <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[0.68rem] font-bold text-muted-foreground">
              یادداشت
            </span>
          )}
        </div>

        <ActivityStats a={a} />

        {a.workout && (
          <div className="nib-sm mt-3 border border-border bg-secondary/40 px-3 py-2">
            <TypeBadge workout={a.workout} className="mb-1" />
            <DayLines text={a.workout} className="text-xs text-muted-foreground" />
          </div>
        )}

        {a.note?.trim() && (
          <p dir="auto" className="mt-3 whitespace-pre-line text-right text-[0.95rem] leading-7">{a.note.trim()}</p>
        )}

        {/* The private half — the database only sends it to the runner and Salar. */}
        {(a.private_note?.trim() || a.pain_level || (!a.done && a.skip_reason)) && (
          <div className="nib-sm mt-3 space-y-1.5 border border-dashed border-border bg-secondary/40 px-3 py-2.5">
            <div className="flex items-center gap-1 text-[0.62rem] font-bold text-muted-foreground">
              <Lock className="size-3" />
              {me.id === a.student_id ? 'فقط تو و سالار می‌بینید' : 'خصوصی'}
            </div>
            {!a.done && a.skip_reason && (
              <p className="text-sm">
                <b>نیامد:</b> {skipLabel(a.skip_reason)}
                {a.skip_note && <span dir="auto" className="text-muted-foreground"> — {a.skip_note}</span>}
              </p>
            )}
            {!!a.pain_level && (
              <p className={cn('text-sm font-bold', a.pain_level >= 3 ? 'text-destructive' : a.pain_level === 2 ? 'text-tempo' : '')}>
                🩹 {painLabel(a.pain_areas, a.pain_level)}
              </p>
            )}
            {a.private_note?.trim() && (
              <p dir="auto" className="whitespace-pre-line text-right text-sm leading-7">{a.private_note.trim()}</p>
            )}
          </div>
        )}

        {a.photos.length > 0 && (
          <div className="mt-3">
            <PhotoFeature urls={photoUrls} onOpen={setViewer} />
          </div>
        )}

        {/* Who liked it, by face and by name — "Salar and 4 others" says more
            than a bare number. */}
        {a.like_count > 0 && (
          <button
            type="button"
            onClick={showLikers}
            className="mt-3 flex items-center gap-2 text-start"
          >
            <span className="flex -space-x-2 space-x-reverse">
              {(a.likers || []).slice(0, 3).map((l) => (
                <Avatar key={l.id} name={l.full_name} path={l.avatar_path} size={22} className="text-[0.6rem] ring-2 ring-card" />
              ))}
            </span>
            <span className="text-xs text-muted-foreground">
              {likedLine(a, me.id)}
            </span>
          </button>
        )}
      </div>

      {/* The newest comment, so a reply from Salar is seen without opening
          anything. Tapping it opens the whole conversation. */}
      {!open && a.last_comment && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mx-4 mb-3 flex w-[calc(100%-2rem)] items-start gap-2 text-start sm:mx-5 sm:w-[calc(100%-2.5rem)]"
        >
          <Avatar name={a.last_comment.author_name} path={a.last_comment.author_avatar} size={26} className="mt-0.5 text-[0.65rem]" />
          <span className={cn(
            'nib-sm min-w-0 flex-1 px-3 py-2',
            a.last_comment.author_role === 'coach' ? 'bg-accent/70' : 'bg-secondary/70',
          )}>
            <span className="flex items-center gap-1.5">
              <b className="truncate text-xs">{a.last_comment.author_name || '—'}</b>
              {a.last_comment.author_role === 'coach' && (
                <span className="shrink-0 rounded-full bg-primary px-1.5 py-px text-[0.55rem] font-bold text-primary-foreground">مربی</span>
              )}
              {a.last_comment.private && <Lock className="size-3 shrink-0 text-muted-foreground" aria-label="خصوصی" />}
              <span className="shrink-0 text-[0.62rem] text-muted-foreground">{faSince(a.last_comment.created_at)}</span>
            </span>
            <span dir="auto" className="mt-0.5 line-clamp-2 block text-right text-[0.82rem] leading-6">{a.last_comment.body}</span>
            {a.comment_count > 1 && (
              <span className="mt-1 block text-[0.68rem] font-bold text-primary">
                دیدن هر {faNum(a.comment_count)} نظر
              </span>
            )}
          </span>
        </button>
      )}

      {/* Two plain, labelled actions across the foot of the card. */}
      <div className="flex border-t border-border">
        {canLike && (
          <button
            type="button"
            onClick={toggleLike}
            aria-pressed={a.liked_by_me}
            className={cn(
              'flex flex-1 items-center justify-center gap-1.5 py-2.5 text-xs font-bold transition-colors',
              a.liked_by_me ? 'text-primary' : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
            )}
          >
            <Heart key={popped} className={cn('size-[1.1rem]', a.liked_by_me && 'fill-current', popped > 0 && a.liked_by_me && 'heart-pop')} />
            {a.liked_by_me ? 'پسندیدی' : 'پسندیدن'}
          </button>
        )}
        {canLike && <span className="my-2 w-px bg-border" />}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className={cn(
            'flex flex-1 items-center justify-center gap-1.5 py-2.5 text-xs font-bold transition-colors',
            open ? 'text-foreground' : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
          )}
        >
          <MessageCircle className="size-[1.1rem]" />
          {a.comment_count > 0 ? `${faNum(a.comment_count)} نظر` : 'نظر بده'}
        </button>
      </div>

      {open && (
        <div className="border-t border-border bg-secondary/30 px-4 py-4 sm:px-5">
          <ActivityThread
            logId={a.id}
            ownerId={a.student_id}
            me={me}
            autoFocus={!openAtFirst}
            onCount={(n) => { if (n !== a.comment_count) onChange?.({ ...a, comment_count: n }); }}
            onLatest={(c) => { if (c && c.id !== a.last_comment?.id) onChange?.({ ...a, last_comment: c }); }}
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

// «سالار پسندید» / «سالار و بیتا پسندیدند» / «سالار، بیتا و ۳ نفر دیگر پسندیدند».
function likedLine(a: Activity, meId: string) {
  const names = (a.likers || []).map((l) => (l.id === meId ? 'تو' : first(l.full_name)));
  const n = a.like_count;
  if (!names.length) return `${faNum(n)} نفر پسندیدند`;
  if (n === 1) return `${names[0]} ${names[0] === 'تو' ? 'پسندیدی' : 'پسندید'}`;
  const shown = names.slice(0, 2);
  const others = n - shown.length;
  if (others <= 0) return `${shown.join(' و ')} پسندیدند`;
  return `${shown.join('، ')} و ${faNum(others)} نفر دیگر پسندیدند`;
}

function first(name: string | null) {
  return (name || '').trim().split(/\s+/)[0] || 'یک نفر';
}

const EFFORT_TEXT: Record<string, string> = {
  easy: 'text-easy', tempo: 'text-tempo', interval: 'text-interval', race: 'text-race',
};

// The numbers, big, under the name — what Strava leads every activity with.
function ActivityStats({ a }: { a: Activity }) {
  const km = Number(a.distance_km) || 0;
  const sec = Number(a.duration_s) || 0;
  const pace = paceText(km, sec);
  const e = a.effort ? EFFORT[a.effort] : null;
  const items = [
    km ? { v: kmText(km), l: 'کیلومتر' } : null,
    sec ? { v: durationText(sec), l: 'زمان' } : null,
    pace ? { v: pace, l: 'سرعت /km' } : null,
  ].filter(Boolean) as { v: string; l: string }[];
  if (!items.length && !e && !a.feeling) return null;
  return (
    <div className="mt-3 flex flex-wrap items-end gap-x-5 gap-y-2">
      {items.map((it) => (
        <div key={it.l}>
          <div dir="ltr" className="figures text-right text-xl font-extrabold leading-none">{it.v}</div>
          <div className="mt-1 text-[0.62rem] font-semibold text-muted-foreground">{it.l}</div>
        </div>
      ))}
      {e && (
        <div>
          <div dir="ltr" className={cn('figures text-right text-xl font-extrabold leading-none', EFFORT_TEXT[e.tone])}>
            {faNum(a.effort!)}<span className="text-xs text-muted-foreground">/۱۰</span>
          </div>
          <div className="mt-1 text-[0.62rem] font-semibold text-muted-foreground">{e.label}</div>
        </div>
      )}
      {!!a.feeling && <span className="ms-auto text-2xl leading-none" title="حالت">{FEELINGS[a.feeling - 1]}</span>}
    </div>
  );
}
