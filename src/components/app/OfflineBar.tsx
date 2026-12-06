// A quiet line at the top when there is no connection, and how many changes
// are waiting on this phone to be sent. Without it, a tick made offline looks
// exactly like one that reached Salar.

import { useEffect, useState } from 'react';
import { CloudOff, Loader2 } from 'lucide-react';
import { pending, OUTBOX_EVENT } from '../../lib/outbox.js';
import { faNum } from '../../lib/plan.js';

export function OfflineBar() {
  const [offline, setOffline] = useState(false);
  const [waiting, setWaiting] = useState(0);

  useEffect(() => {
    const sync = () => setOffline(navigator.onLine === false);
    const count = async () => setWaiting((await pending()).length);
    sync(); count();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    window.addEventListener(OUTBOX_EVENT, count);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
      window.removeEventListener(OUTBOX_EVENT, count);
    };
  }, []);

  if (!offline && !waiting) return null;

  return (
    <div
      role="status"
      className="relative z-40 flex items-center justify-center gap-2 bg-foreground px-4 py-1.5 text-center text-xs font-bold text-background"
      style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.375rem)' }}
    >
      {offline ? <CloudOff className="size-3.5" /> : <Loader2 className="size-3.5 animate-spin" />}
      {offline
        ? waiting
          ? `بدون اتصال — ${faNum(waiting)} تغییر روی گوشی ذخیره شده و بعداً ارسال می‌شود.`
          : 'بدون اتصال — آخرین اطلاعات ذخیره‌شده را می‌بینی.'
        : `در حال ارسال ${faNum(waiting)} تغییر…`}
    </div>
  );
}
