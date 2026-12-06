// The student's own record of one day: did it, how it went, and photos.
//
// The coach owns the plan; the runner owns this. Saves are immediate for the
// tick and the photos (one gesture, one result) and explicit for the note, so
// a half-typed sentence is never written. Without a connection every change
// is kept on the phone and sent when it comes back — the member sees it as
// done straight away, with a quiet "waiting" mark until it has gone.
//
// Once there is something logged, the comments under it (Salar's reply to the
// note, the club's) sit at the bottom of the same card.

import { useEffect, useRef, useState } from 'react';
import { Check, Camera, Loader2, CloudOff } from 'lucide-react';
import { supabase } from '../../lib/supabase.js';
import { saveDayLog } from '../../lib/plan.js';
import {
  addActivityPhoto, removeActivityPhoto, signedSessionUrls, cachedSignedUrls, MAX_PHOTOS,
} from '../../lib/activities.js';
import { downscaleImage } from '../../lib/images.js';
import {
  isOffline, queueDayLog, queuePhoto, pending, dropQueued, OUTBOX_EVENT,
} from '../../lib/outbox.js';
import { PhotoGrid, PhotoViewer } from './PhotoViewer';
import { LogDetails, type Details } from './LogDetails';
import { PainQuestion, SkipQuestion, NotePrivacy, type Pain, type Skip } from './CheckIn';
import { writeDayLog, writeCheckin } from '../../lib/outbox.js';
import { today as todayIso } from '../../lib/plan.js';
import { celebrateTick } from './GameBar';
import { xpForDay } from '../../lib/game.js';
import { ActivityThread, type Me } from './ActivityThread';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';
import { cn } from '../../lib/utils';

export type Log = {
  id?: string;
  day?: string;
  done: boolean;
  note: string | null;
  photo_path?: string | null;
  photos?: string[];
  distance_km?: number | string | null;
  duration_s?: number | null;
  effort?: number | null;
  feeling?: number | null;
  /** The private half, only ever present for the runner and the coach. */
  private_note?: string | null;
  pain_areas?: string[] | null;
  pain_level?: number | null;
  skip_reason?: string | null;
  skip_note?: string | null;
  /** Changed on this phone and not yet sent. */
  queued?: boolean;
};

// The log's numbers as the form edits them, and back.
function toDetails(log?: Log): Details {
  const s = Number(log?.duration_s) || 0;
  return {
    km: log?.distance_km ? String(Number(log.distance_km)) : '',
    mins: s ? String(Math.floor(s / 60)) : '',
    secs: s ? String(s % 60).padStart(2, '0') : '',
    effort: log?.effort ?? null,
    feeling: log?.feeling ?? null,
  };
}

function fromDetails(d: Details) {
  const km = Number(d.km);
  const s = (Number(d.mins) || 0) * 60 + (Number(d.secs) || 0);
  return {
    distance_km: km > 0 && km <= 400 ? Math.round(km * 100) / 100 : null,
    duration_s: s > 0 && s <= 172800 ? s : null,
    effort: d.effort || null,
    feeling: d.feeling || null,
  };
}

const MAX_BYTES = 10 * 1024 * 1024; // matches the bucket's file_size_limit

const looksOffline = (err: any) =>
  isOffline() || /fetch|network|load failed/i.test(String(err?.message || err || ''));

export function DayLog({ studentId, day, log, onChange, bare, me, planned }: {
  studentId: string;
  day: string;
  log: Log | undefined;
  onChange: (day: string, log: Log) => void;
  /** Drop the card chrome so this can sit inside the day's card. */
  bare?: boolean;
  /** For the comment thread. */
  me?: Me;
  /** Whether the coach planned a session this day (worth more XP). */
  planned?: boolean;
}) {
  const done = !!log?.done;
  const photos = log?.photos || (log?.photo_path ? [log.photo_path] : []);

  const [note, setNote] = useState(log?.note || log?.private_note || '');
  const [notePrivate, setNotePrivate] = useState(!log?.note && !!log?.private_note);
  const [pain, setPain] = useState<Pain>(() => toPain(log));
  const [skip, setSkip] = useState<Skip>(() => toSkip(log));
  const [details, setDetails] = useState<Details>(() => toDetails(log));
  const [busy, setBusy] = useState<'' | 'done' | 'note' | 'photo'>('');
  const [error, setError] = useState<string | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>(() => cachedSignedUrls(log?.photos || []));
  const [waiting, setWaiting] = useState<{ key: string; url: string }[]>([]);
  const [viewer, setViewer] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Reset the draft when the day changes under us
  useEffect(() => {
    setNote(log?.note || log?.private_note || '');
    setNotePrivate(!log?.note && !!log?.private_note);
    setError(null);
  }, [day, log?.note, log?.private_note]);
  useEffect(() => { setPain(toPain(log)); setSkip(toSkip(log)); },
    [day, log?.pain_level, (log?.pain_areas || []).join(','), log?.skip_reason, log?.skip_note]);
  useEffect(() => { setDetails(toDetails(log)); },
    [day, log?.distance_km, log?.duration_s, log?.effort, log?.feeling]);

  // The bucket is private: sign every photo, in one request.
  useEffect(() => {
    let alive = true;
    const missing = photos.filter((p) => !urls[p]);
    if (!missing.length) return;
    signedSessionUrls(supabase, missing).then((m: Record<string, string>) => {
      if (alive) setUrls((u) => ({ ...u, ...m }));
    });
    return () => { alive = false; };
  }, [photos.join('|')]);

  // Photos taken offline for this day, shown from the phone until sent.
  useEffect(() => {
    let alive = true;
    let made: string[] = [];
    const read = async () => {
      const ops = (await pending(studentId)).filter((o: any) => o.kind === 'photo' && o.day === day);
      if (!alive) return;
      made.forEach((u) => URL.revokeObjectURL(u));
      made = ops.map((o: any) => URL.createObjectURL(o.blob));
      setWaiting(ops.map((o: any, i: number) => ({ key: o.key, url: made[i] })));
    };
    read();
    window.addEventListener(OUTBOX_EVENT, read);
    return () => {
      alive = false;
      window.removeEventListener(OUTBOX_EVENT, read);
      made.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [studentId, day]);

  const saved = fromDetails(toDetails(log));
  const draft = fromDetails(details);
  const detailsDirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const hasDetails = Object.values(saved).some((v) => v !== null);
  // The note goes to one of two places: the public log, or the private half.
  const publicNote = notePrivate ? null : (note.trim() || null);
  const privateNote = notePrivate ? (note.trim() || null) : null;
  const logDirty = publicNote !== ((log?.note || '').trim() || null) || detailsDirty;
  const checkin = {
    private_note: privateNote,
    pain_areas: pain.has && pain.areas.length ? pain.areas : null,
    pain_level: pain.has ? (pain.level || 1) : null,
    skip_reason: !done ? skip.reason : null,
    skip_note: !done && skip.reason ? (skip.note.trim() || null) : null,
  };
  const savedCheckin = {
    private_note: (log?.private_note || '').trim() || null,
    pain_areas: log?.pain_areas?.length ? log.pain_areas : null,
    pain_level: log?.pain_level ?? null,
    skip_reason: log?.skip_reason ?? null,
    skip_note: log?.skip_note ?? null,
  };
  const checkinDirty = JSON.stringify(checkin) !== JSON.stringify(savedCheckin);
  const noteDirty = logDirty || checkinDirty;
  const isPastOrToday = day <= todayIso();

  // One save for everything typed or tapped below the tick.
  async function saveAll() {
    setBusy('note');
    setError(null);
    let next: Log = { ...(log || { done: false, note: null }), day, photos };
    let id = log?.id;
    let queued = false;
    if (logDirty) {
      const r = await writeDayLog(studentId, day, { note: publicNote, ...draft });
      if (r.error) { setBusy(''); setError('ذخیره نشد. دوباره تلاش کن.'); return; }
      if (r.data) { next = { ...next, ...r.data, day }; id = r.data.id; }
      else { next = { ...next, note: publicNote, ...draft }; queued = true; }
    }
    if (checkinDirty) {
      const c = await writeCheckin(studentId, day, id, checkin);
      if (c.error) { setBusy(''); setError('ذخیره نشد. دوباره تلاش کن.'); return; }
      if (c.logId) next.id = c.logId;
      queued = queued || c.queued;
    }
    next = { ...next, ...checkin, queued };
    setBusy('');
    onChange(day, next);
  }

  async function write(fields: Partial<Log>, kind: 'done' | 'note') {
    setBusy(kind);
    setError(null);
    const optimistic: Log = {
      ...(log || { done: false, note: null }), ...fields, day, photos,
    };

    if (!isOffline()) {
      const { data, error: err } = await saveDayLog(supabase, studentId, day, fields);
      setBusy('');
      if (!err) {
        onChange(day, { ...(log || {}), ...data, day, done: data?.done ?? false, photos: data?.photos || [] });
        return true;
      }
      if (!looksOffline(err)) { setError('ذخیره نشد. دوباره تلاش کن.'); return false; }
    }

    // No connection: keep it and send it later.
    await queueDayLog(studentId, day, fields);
    setBusy('');
    onChange(day, { ...optimistic, queued: true });
    return true;
  }

  async function pickPhotos(list: FileList | null) {
    const files = Array.from(list || []);
    if (!files.length) return;
    const room = MAX_PHOTOS - photos.length - waiting.length;
    if (room <= 0) { setError(`حداکثر ${MAX_PHOTOS} عکس برای هر روز.`); return; }
    const chosen = files.slice(0, room);
    if (files.length > room) setError(`فقط ${room} عکس دیگر جا دارد.`); else setError(null);

    setBusy('photo');
    let id = log?.id;
    let current = [...photos];
    for (const picked of chosen) {
      if (picked.size > MAX_BYTES * 3) { setError('یکی از عکس‌ها خیلی بزرگ است.'); continue; }
      // Shrunk before it is sent or stored: a phone photo is 8MB, the feed
      // shows it at 300px, and members are on mobile data.
      const file = await downscaleImage(picked);
      if (file.size > MAX_BYTES) { setError('عکس باید کمتر از ۱۰ مگابایت باشد.'); continue; }

      let sentOk = false;
      if (!isOffline()) {
        if (!id) {
          const { data, error: err } = await saveDayLog(supabase, studentId, day, {});
          if (!err) id = data?.id;
        }
        if (id) {
          const { photo, error: err } = await addActivityPhoto(supabase, studentId, id, day, file, current.length);
          if (photo) { current = [...current, photo.path]; sentOk = true; }
          else if (!looksOffline(err)) { setError('آپلود نشد. دوباره تلاش کن.'); continue; }
        }
      }
      if (!sentOk) await queuePhoto(studentId, day, file);
    }
    setBusy('');
    if (current.length !== photos.length || id !== log?.id) {
      onChange(day, { ...(log || { done: false, note: null }), id, day, photos: current });
    }
  }

  async function dropPhoto(index: number) {
    // The grid shows sent photos first, then the ones still waiting.
    if (index >= photos.length) {
      const w = waiting[index - photos.length];
      if (w) await dropQueued(w.key);
      return;
    }
    if (!window.confirm('این عکس حذف شود؟')) return;
    const path = photos[index];
    setBusy('photo');
    const { error: err } = await removeActivityPhoto(supabase, path);
    setBusy('');
    if (err) { setError(isOffline() ? 'بدون اتصال نمی‌شود عکس را حذف کرد.' : 'حذف نشد.'); return; }
    onChange(day, { ...(log as Log), day, photos: photos.filter((p) => p !== path), photo_path: null });
  }

  const gridUrls = [...photos.map((p) => urls[p]), ...waiting.map((w) => w.url)];
  const hasSomething = done || !!log?.note?.trim() || photos.length > 0;

  return (
    <div className={cn(
      bare
        ? 'border-t border-border px-6 pb-5 pt-4'
        : 'nib mt-4 border border-border bg-card p-4 shadow-sm',
    )}>
      {/* Did it */}
      <button
        type="button"
        onClick={async (e) => {
          const on = !done;
          const at = { x: e.clientX, y: e.clientY };
          const ok = await write({ done: on }, 'done');
          if (ok && on) {
            celebrateTick(studentId, xpForDay({
              planned: !!planned,
              details: !!(log?.distance_km || (log?.duration_s && log?.effort)),
              photo: photos.length > 0,
              note: !!(log?.note || log?.private_note),
            }), at);
          }
        }}
        disabled={busy === 'done'}
        aria-pressed={done}
        className={cn(
          'nib-sm flex w-full items-center gap-3 border px-4 py-3 text-start transition-all',
          done
            ? 'border-easy/40 bg-easy/10'
            : 'border-border hover:border-primary/50 hover:bg-accent/40',
        )}
      >
        <span className={cn(
          'flex size-7 shrink-0 items-center justify-center rounded-full border-2 transition-colors',
          done ? 'border-easy bg-easy text-white tick-pop' : 'border-muted-foreground/40',
        )}>
          {busy === 'done'
            ? <Loader2 className="size-4 animate-spin" />
            : done && <Check className="size-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn('block text-sm font-bold', done && 'text-easy')}>
            {done ? 'انجام شد' : 'انجامش دادی؟'}
          </span>
          <span className="block text-xs text-muted-foreground">
            {done
              ? log?.queued ? 'روی گوشی ذخیره شد؛ با اتصال ارسال می‌شود.' : 'برای سالار و باشگاه ثبت شد.'
              : 'بعد از تمرین اینجا را بزن؛ بعد مسافت و زمان را بنویس.'}
          </span>
        </span>
        {log?.queued && <CloudOff className="size-4 shrink-0 text-muted-foreground" aria-label="در انتظار اتصال" />}
      </button>

      {/* How far, how long, how hard — open as soon as the session is ticked.
          It used to sit behind a small dashed button that nobody found. */}
      {(done || hasDetails) && (
        <div className="rise mt-3">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-xs font-bold">مسافت، زمان و سختی</span>
            {!hasDetails && (
              <span className="rounded-full bg-saffron/20 px-2 py-0.5 text-[0.62rem] font-bold text-[#8a6200]">
                +۵ امتیاز
              </span>
            )}
          </div>
          <LogDetails value={details} onChange={setDetails} />
        </div>
      )}

      {/* Did it hurt — after a session that happened. */}
      {done && (
        <div className="mt-3">
          <PainQuestion value={pain} onChange={setPain} />
        </div>
      )}

      {/* Why not — for a session that should have happened and did not. */}
      {!done && isPastOrToday && (
        <div className="mt-3">
          <SkipQuestion value={skip} onChange={setSkip} />
        </div>
      )}

      {/* How it went */}
      <div className="mt-3">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-muted-foreground">یادداشت</span>
          <NotePrivacy isPrivate={notePrivate} onChange={setNotePrivate} />
        </div>
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          dir="auto"
          placeholder={notePrivate ? 'چیزی که فقط سالار ببیند… (اختیاری)' : 'تمرین چطور بود؟ (اختیاری)'}
          className="field-sizing-content min-h-16 text-sm leading-7"
        />
        {noteDirty && (
          <div className="mt-2 flex justify-end">
            <Button
              size="sm"
              onClick={saveAll}
              disabled={busy === 'note'}
            >
              {busy === 'note' ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
              {detailsDirty && !hasDetails && Object.values(draft).some((v) => v !== null) ? 'ذخیره (+۵ امتیاز)' : 'ذخیره'}
            </Button>
          </div>
        )}
      </div>

      {/* Photos */}
      <div className="mt-3">
        <input
          ref={fileRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => { pickPhotos(e.target.files); e.target.value = ''; }}
        />
        {gridUrls.length > 0 && (
          <div className="mb-2">
            <PhotoGrid urls={gridUrls} onOpen={setViewer} pendingFrom={photos.length} />
          </div>
        )}
        {gridUrls.length < MAX_PHOTOS && (
          <Button
            variant="outline" size="sm"
            onClick={() => fileRef.current?.click()}
            disabled={busy === 'photo'}
          >
            {busy === 'photo'
              ? <Loader2 className="size-4 animate-spin" />
              : <Camera className="size-4" />}
            {gridUrls.length ? 'عکس دیگر' : 'افزودن عکس'}
          </Button>
        )}
      </div>

      {error && (
        <p className="mt-3 rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      )}

      {/* What the coach and the club said about it */}
      {me && log?.id && hasSomething && (
        <div className="mt-4 border-t border-border pt-4">
          <p className="mb-2 text-xs font-bold text-muted-foreground">نظرها</p>
          <ActivityThread logId={log.id} ownerId={studentId} me={me} />
        </div>
      )}

      {viewer !== null && (
        <PhotoViewer
          urls={gridUrls.map((u) => u || '')}
          start={viewer}
          onClose={() => setViewer(null)}
          onDelete={(i) => { setViewer(null); dropPhoto(i); }}
        />
      )}
    </div>
  );
}

function toPain(log?: Log): Pain {
  return log?.pain_level
    ? { has: true, areas: log.pain_areas || [], level: log.pain_level }
    : { has: null, areas: [], level: null };
}

function toSkip(log?: Log): Skip {
  return { reason: log?.skip_reason ?? null, note: log?.skip_note || '' };
}
