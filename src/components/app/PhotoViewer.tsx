// Full-screen photos, one at a time, with swipe and arrows between them.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Trash2, X } from 'lucide-react';

export function PhotoViewer({ urls, start = 0, onClose, onDelete }: {
  urls: string[];
  start?: number;
  onClose: () => void;
  /** Shown for the runner's own photos: removes the one on screen. */
  onDelete?: (index: number) => void;
}) {
  const [i, setI] = useState(start);
  const touch = useRef<number | null>(null);
  const n = urls.length;
  // RTL: the next photo is to the left, as a page turns in a Persian book.
  const next = () => setI((v) => (v + 1) % n);
  const prev = () => setI((v) => (v - 1 + n) % n);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') next();
      if (e.key === 'ArrowRight') prev();
    };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [n]);

  if (!n) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
      onClick={onClose}
      onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => {
        if (touch.current === null) return;
        const dx = e.changedTouches[0].clientX - touch.current;
        touch.current = null;
        if (Math.abs(dx) < 40 || n < 2) return;
        // The next photo sits to the left, so it is pulled in with a drag right.
        if (dx > 0) next(); else prev();
      }}
    >
      <button
        type="button" aria-label="بستن" onClick={onClose}
        className="absolute end-4 top-4 z-10 rounded-full bg-white/15 p-2 text-white"
        style={{ marginTop: 'env(safe-area-inset-top)' }}
      >
        <X className="size-5" />
      </button>

      {onDelete && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onDelete(i); }}
          className="absolute start-4 top-4 z-10 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-2 text-xs font-bold text-white hover:bg-destructive"
          style={{ marginTop: 'env(safe-area-inset-top)' }}
        >
          <Trash2 className="size-4" />
          حذف
        </button>
      )}

      <img
        src={urls[i]} alt=""
        onClick={(e) => e.stopPropagation()}
        className="max-h-full max-w-full rounded-xl object-contain"
      />

      {n > 1 && (
        <>
          <button
            type="button" aria-label="عکس قبلی"
            onClick={(e) => { e.stopPropagation(); prev(); }}
            className="absolute start-3 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-2 text-white"
          >
            <ChevronRight className="size-6" />
          </button>
          <button
            type="button" aria-label="عکس بعدی"
            onClick={(e) => { e.stopPropagation(); next(); }}
            className="absolute end-3 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-2 text-white"
          >
            <ChevronLeft className="size-6" />
          </button>
          <div className="figures absolute bottom-5 start-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-xs font-bold text-white"
               style={{ marginBottom: 'env(safe-area-inset-bottom)' }}>
            {String(i + 1).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d])} / {String(n).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d])}
          </div>
        </>
      )}
    </div>
  );
}

// Thumbnails laid out by how many there are: one big, two side by side,
// three or more in a grid of squares.
export function PhotoGrid({ urls, onOpen, pendingFrom }: {
  urls: (string | undefined)[];
  onOpen: (index: number) => void;
  /** Index from which the photos are still waiting to be sent. */
  pendingFrom?: number;
}) {
  const n = urls.length;
  if (!n) return null;
  const cols = n === 1 ? 'grid-cols-1' : n === 2 || n === 4 ? 'grid-cols-2' : 'grid-cols-3';
  return (
    <div className={`grid gap-1.5 ${cols}`}>
      {urls.map((u, i) => (
        <button
          key={i}
          type="button"
          onClick={() => u && onOpen(i)}
          className="nib-sm relative block overflow-hidden border border-border bg-muted"
        >
          {u ? (
            <img
              src={u} alt="" loading="lazy" decoding="async"
              className={n === 1 ? 'max-h-96 w-full object-cover' : 'aspect-square w-full object-cover'}
            />
          ) : (
            <div className={n === 1 ? 'h-56 w-full animate-pulse' : 'aspect-square w-full animate-pulse'} />
          )}
          {pendingFrom !== undefined && i >= pendingFrom && (
            <span className="absolute inset-x-1 bottom-1 rounded-full bg-black/60 px-1.5 py-0.5 text-center text-[0.6rem] font-bold text-white">
              در انتظار اتصال
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

// For the club's cards: the first photo carries the activity, full width; the
// rest sit under it as a strip, the last one saying how many more there are.
export function PhotoFeature({ urls, onOpen }: {
  urls: (string | undefined)[];
  onOpen: (index: number) => void;
}) {
  const n = urls.length;
  if (!n) return null;
  const rest = urls.slice(1, 4);
  const hidden = n - 4;
  const tile = (u: string | undefined, i: number, cls: string, extra?: ReactNode) => (
    <button
      key={i}
      type="button"
      onClick={() => u && onOpen(i)}
      className="nib-sm relative block overflow-hidden border border-border bg-muted"
    >
      {u
        ? <img src={u} alt="" loading="lazy" decoding="async" className={`${cls} w-full object-cover`} />
        : <div className={`${cls} w-full animate-pulse`} />}
      {extra}
    </button>
  );
  return (
    <div className="flex flex-col gap-1.5">
      {tile(urls[0], 0, n === 1 ? 'max-h-[28rem] min-h-48' : 'aspect-[4/3]')}
      {rest.length > 0 && (
        <div className={`grid gap-1.5 ${rest.length === 1 ? 'grid-cols-1' : rest.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
          {rest.map((u, j) => tile(u, j + 1, rest.length === 1 ? 'aspect-[16/9]' : 'aspect-square',
            j === rest.length - 1 && hidden > 0 ? (
              <span className="figures absolute inset-0 flex items-center justify-center bg-black/45 text-lg font-extrabold text-white">
                +{String(hidden).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d])}
              </span>
            ) : undefined))}
        </div>
      )}
    </div>
  );
}
