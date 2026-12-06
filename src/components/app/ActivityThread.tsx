// The conversation under one activity: Salar's reply to a note, a teammate's
// "well run". Comments written offline wait in the outbox and show as sending.

import { useEffect, useRef, useState } from 'react';
import { Loader2, Send, Trash2, Lock, Globe } from 'lucide-react';
import { supabase } from '../../lib/supabase.js';
import {
  fetchActivityThread, addActivityComment, deleteActivityComment,
} from '../../lib/activities.js';
import { faSince } from '../../lib/feed.js';
import { swr, put, peek } from '../../lib/cache.js';
import { isOffline, queueComment, pending, OUTBOX_EVENT } from '../../lib/outbox.js';
import { Avatar } from './Avatar';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';
import { cn } from '../../lib/utils';

export type Me = { id: string; full_name: string | null; avatar_path: string | null; role?: string };

export type Comment = {
  id: string; body: string; created_at: string;
  author_id: string; author_name: string | null; author_avatar: string | null;
  author_role?: string | null;
  private?: boolean;
  sending?: boolean;
};

export function uuid() {
  try { return crypto.randomUUID(); } catch {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
  }
}

export function ActivityThread({ logId, ownerId, me, onCount, onLatest, autoFocus }: {
  logId: string;
  /** The runner whose activity this is — they may remove comments on it. */
  ownerId: string;
  me: Me;
  onCount?: (n: number) => void;
  /** The newest comment that reached the server, for the card's preview. */
  onLatest?: (c: Comment | null) => void;
  autoFocus?: boolean;
}) {
  const key = `thread:${logId}`;
  const [comments, setComments] = useState<Comment[] | null>(() => peek(key) || null);
  const [queued, setQueued] = useState<Comment[]>([]);
  const [draft, setDraft] = useState('');
  // Private: seen only by you, the runner and Salar.
  const [isPrivate, setIsPrivate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isCoach = me.role === 'coach';
  const hadQueued = useRef(false);

  useEffect(() => {
    let alive = true;
    const apply = (rows: Comment[]) => { if (alive && rows) setComments(rows); };
    swr(key, async () => {
      const { comments: rows, error: err } = await fetchActivityThread(supabase, logId);
      if (err) throw err;
      return rows;
    }, { maxAge: 15000, onFresh: apply }).then(apply).catch(() => { if (alive) setComments((c) => c || []); });
    return () => { alive = false; };
  }, [logId]);

  // Comments still in the outbox for this activity.
  useEffect(() => {
    let alive = true;
    const read = async () => {
      const ops = (await pending(me.id)).filter((o: any) => o.kind === 'comment' && o.logId === logId);
      if (!alive) return;
      setQueued(ops.map((o: any) => ({
        id: o.id, body: o.body, created_at: new Date(o.at).toISOString(),
        author_id: me.id, author_name: me.full_name, author_avatar: me.avatar_path,
        author_role: me.role, private: !!o.private, sending: true,
      })));
      // Once sent, read the thread again so it carries the server's copy.
      if (ops.length) { hadQueued.current = true; return; }
      if (hadQueued.current) {
        hadQueued.current = false;
        const { comments: rows, error: err } = await fetchActivityThread(supabase, logId);
        if (!err && alive) { setComments(rows); put(key, rows); }
      }
    };
    read();
    const on = () => read();
    window.addEventListener(OUTBOX_EVENT, on);
    return () => { alive = false; window.removeEventListener(OUTBOX_EVENT, on); };
  }, [logId, me.id]);

  const all = [...(comments || []), ...queued.filter((q) => !(comments || []).some((c) => c.id === q.id))];

  useEffect(() => { if (comments) onCount?.(all.length); }, [all.length, !!comments]);
  const latest = comments && comments.length ? comments[comments.length - 1] : null;
  useEffect(() => { if (comments) onLatest?.(latest); }, [latest?.id]);

  async function send() {
    const body = draft.trim();
    if (!body) return;
    const id = uuid();
    setBusy(true); setError(null);
    const mine: Comment = {
      id, body, created_at: new Date().toISOString(),
      author_id: me.id, author_name: me.full_name, author_avatar: me.avatar_path, author_role: me.role,
      private: isPrivate,
    };
    if (isOffline()) {
      await queueComment(me.id, logId, body, id, isPrivate);
      setDraft(''); setBusy(false);
      return;
    }
    const { error: err } = await addActivityComment(supabase, logId, me.id, body, id, isPrivate);
    setBusy(false);
    if (err) {
      if (isOffline() || /fetch|network/i.test(err.message || '')) {
        await queueComment(me.id, logId, body, id, isPrivate);
        setDraft('');
        return;
      }
      setError('ارسال نشد. دوباره تلاش کن.');
      return;
    }
    setDraft('');
    const next = [...(comments || []), mine];
    setComments(next);
    put(key, next);
  }

  async function remove(id: string) {
    const { error: err } = await deleteActivityComment(supabase, id);
    if (err) { setError(isOffline() ? 'بدون اتصال نمی‌شود حذف کرد.' : 'حذف نشد.'); return; }
    const next = (comments || []).filter((c) => c.id !== id);
    setComments(next);
    put(key, next);
  }

  return (
    <div className="flex flex-col gap-3">
      {!comments ? (
        <div className="h-10 animate-pulse rounded-xl bg-muted" />
      ) : all.map((c) => (
        <div key={c.id} className={cn('flex items-start gap-2.5', c.sending && 'opacity-60')}>
          <a href={`/app/profile?u=${c.author_id}`} className="shrink-0">
            <Avatar name={c.author_name} path={c.author_avatar} size={28} />
          </a>
          <div className={cn(
            'min-w-0 flex-1 rounded-2xl px-3 py-2',
            c.private ? 'border border-dashed border-border bg-secondary/60'
              : c.author_role === 'coach' ? 'bg-primary/8 ring-1 ring-primary/20' : 'bg-card',
          )}>
            <div className="flex items-center gap-1.5">
              <a href={`/app/profile?u=${c.author_id}`} className="truncate text-xs font-bold hover:underline">
                {c.author_name || '—'}
              </a>
              {c.author_role === 'coach' && (
                <span className="shrink-0 rounded-full bg-primary px-1.5 py-px text-[0.58rem] font-bold text-primary-foreground">مربی</span>
              )}
              {c.private && (
                <span className="inline-flex shrink-0 items-center gap-0.5 text-[0.6rem] font-bold text-muted-foreground">
                  <Lock className="size-2.5" /> خصوصی
                </span>
              )}
              <span className="shrink-0 text-[0.65rem] text-muted-foreground">
                {c.sending ? 'در انتظار اتصال' : faSince(c.created_at)}
              </span>
              {!c.sending && (c.author_id === me.id || isCoach || ownerId === me.id) && (
                <button
                  type="button"
                  onClick={() => remove(c.id)}
                  aria-label="حذف نظر"
                  className="ms-auto shrink-0 rounded-full p-1 text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-3" />
                </button>
              )}
            </div>
            <p dir="auto" className="mt-0.5 whitespace-pre-line text-right text-sm leading-6">{c.body}</p>
          </div>
        </div>
      ))}

      {comments && !all.length && (
        <p className="text-xs text-muted-foreground">
          {ownerId === me.id ? 'هنوز نظری نیامده.' : 'اولین نظر را تو بنویس.'}
        </p>
      )}

      <div className="flex items-end gap-2">
        <button
          type="button"
          onClick={() => setIsPrivate((v) => !v)}
          aria-pressed={isPrivate}
          title={isPrivate ? 'خصوصی: فقط تو، صاحب تمرین و سالار' : 'عمومی: همه‌ی باشگاه'}
          className={cn(
            'flex size-10 shrink-0 flex-col items-center justify-center rounded-xl border text-[0.5rem] font-bold transition-colors',
            isPrivate ? 'border-primary bg-accent text-primary' : 'border-border text-muted-foreground hover:text-foreground',
          )}
        >
          {isPrivate ? <Lock className="size-4" /> : <Globe className="size-4" />}
          {isPrivate ? 'خصوصی' : 'عمومی'}
        </button>
        <Textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); }
          }}
          rows={1}
          dir="auto"
          autoFocus={autoFocus}
          placeholder={isPrivate
            ? (ownerId === me.id ? 'فقط سالار می‌بیند…' : isCoach ? 'فقط این شاگرد می‌بیند…' : 'فقط صاحب تمرین و سالار می‌بینند…')
            : isCoach && ownerId !== me.id ? 'نظر مربی…' : 'نظرت را بنویس…'}
          className="field-sizing-content min-h-10 flex-1 text-sm leading-6"
        />
        <Button
          size="icon"
          onClick={send}
          disabled={busy || !draft.trim()}
          aria-label="ارسال نظر"
          className="size-10 shrink-0"
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
        </Button>
      </div>

      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
