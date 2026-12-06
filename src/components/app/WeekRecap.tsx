// "My week at Jeyrun" — a poster of the week, in the club's crimson, that a
// runner can save or send to their story. Drawn on a canvas so the shared
// picture is exactly the card, at Instagram's 4:5.

import { useState } from 'react';
import { Share2, Loader2 } from 'lucide-react';
import { faNum, kmText } from '../../lib/training.js';
import { weekLabel } from '../../lib/plan.js';
import type { Week } from './TrainingCharts';

export function WeekRecap({ name, week, streak, longest }: {
  name: string | null;
  week: Week;
  streak: number;
  /** Longest single run this week, km. */
  longest?: number;
}) {
  const [busy, setBusy] = useState(false);
  const stats = [
    { n: faNum(week.sessions), l: 'جلسه' },
    { n: faNum(kmText(week.km) || '0'), l: 'کیلومتر' },
    week.minutes >= 60
      ? { n: faNum(String(Math.round(week.minutes / 6) / 10)).replace('.', '٫'), l: 'ساعت' }
      : { n: faNum(Math.round(week.minutes)), l: 'دقیقه' },
    { n: faNum(streak), l: 'هفته‌ی پیاپی' },
  ];

  async function share() {
    setBusy(true);
    try {
      const blob = await drawPoster({ name, week, streak, longest, stats });
      const file = new File([blob], 'jeyrun-week.png', { type: 'image/png' });
      const nav: any = navigator;
      if (nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], title: 'هفته‌ی من در جیران' });
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'jeyrun-week.png';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }
    } catch {} finally { setBusy(false); }
  }

  return (
    <section className="rise nib relative overflow-hidden bg-gradient-to-bl from-brand-500 via-brand-500 to-brand-700 p-6 text-white shadow-lg shadow-brand-600/25">
      <span aria-hidden className="strokes pointer-events-none absolute inset-0" />
      <img src="/images/logo.png" alt="" aria-hidden
           className="pointer-events-none absolute -bottom-8 -end-6 h-40 w-52 object-contain opacity-15 brightness-0 invert" />
      <div className="relative">
        <p className="figures text-xs font-semibold text-white/75">{weekLabel(week.week_start)}</p>
        <h3 className="display mt-1 text-3xl">هفته‌ی {(name || '').trim().split(/\s+/)[0] || 'من'}</h3>
        <div className="mt-5 grid grid-cols-4 gap-2">
          {stats.map((s) => (
            <div key={s.l}>
              <div className="figures text-3xl font-extrabold leading-none">{s.n}</div>
              <div className="mt-1 text-[0.65rem] font-semibold text-white/75">{s.l}</div>
            </div>
          ))}
        </div>
        {!!longest && (
          <p className="mt-4 text-sm text-white/90">
            بلندترین دویدن: <b className="figures">{faNum(kmText(longest))}</b> کیلومتر
          </p>
        )}
        <button
          type="button"
          onClick={share}
          disabled={busy}
          className="nib-pill mt-5 inline-flex items-center gap-1.5 bg-white px-4 py-2 text-xs font-bold text-brand-600 shadow-sm transition hover:bg-white/90"
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Share2 className="size-4" />}
          اشتراک‌گذاری
        </button>
      </div>
    </section>
  );
}

async function drawPoster({ name, week, longest, stats }: any): Promise<Blob> {
  const W = 1080, H = 1350;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d')!;
  try { await (document as any).fonts?.ready; } catch {}

  const g = x.createLinearGradient(W, 0, 0, H);
  g.addColorStop(0, '#e00a2e'); g.addColorStop(0.55, '#e00a2e'); g.addColorStop(1, '#8d051c');
  x.fillStyle = g; x.fillRect(0, 0, W, H);

  // the tapered strokes
  x.save();
  x.globalAlpha = 0.1; x.strokeStyle = '#fff'; x.lineWidth = 6;
  for (let i = -H; i < W + H; i += 34) {
    x.beginPath(); x.moveTo(i, 0); x.lineTo(i - H * Math.tan((24 * Math.PI) / 180), H); x.stroke();
  }
  x.restore();

  // the gazelle, white, low in the corner
  const logo = await new Promise<HTMLImageElement | null>((res) => {
    const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = '/images/logo.png';
  });
  if (logo) {
    const lw = 760, lh = (logo.height / logo.width) * lw;
    const o = document.createElement('canvas'); o.width = lw; o.height = lh;
    const ox = o.getContext('2d')!;
    ox.drawImage(logo, 0, 0, lw, lh);
    ox.globalCompositeOperation = 'source-in'; ox.fillStyle = '#fff'; ox.fillRect(0, 0, lw, lh);
    x.globalAlpha = 0.16; x.drawImage(o, W - lw + 120, H - lh + 60); x.globalAlpha = 1;
  }

  x.direction = 'rtl'; x.textAlign = 'right'; x.fillStyle = '#fff';
  x.font = '600 34px "Space Grotesk", Vazirmatn, sans-serif';
  x.globalAlpha = 0.8; x.fillText(weekLabel(week.week_start), W - 90, 150); x.globalAlpha = 1;
  x.font = '110px Lalezar, Vazirmatn, sans-serif';
  x.fillText(`هفته‌ی ${(name || '').trim().split(/\s+/)[0] || 'من'}`, W - 90, 290);

  const colW = (W - 180) / 2;
  stats.forEach((s: any, i: number) => {
    const col = i % 2, row = Math.floor(i / 2);
    const rx = W - 90 - col * colW, ry = 520 + row * 260;
    x.font = '800 150px "Space Grotesk", Vazirmatn, sans-serif';
    x.fillText(s.n, rx, ry);
    x.font = '600 40px Vazirmatn, sans-serif'; x.globalAlpha = 0.8;
    x.fillText(s.l, rx, ry + 64); x.globalAlpha = 1;
  });
  if (longest) {
    x.font = '500 44px Vazirmatn, sans-serif';
    x.fillText(`بلندترین دویدن: ${faNum(kmText(longest))} کیلومتر`, W - 90, 1080);
  }
  x.font = '64px Lalezar, Vazirmatn, sans-serif';
  x.fillText('جیران', W - 90, H - 90);
  x.font = '500 30px "Space Grotesk", sans-serif'; x.globalAlpha = 0.75; x.textAlign = 'left'; x.direction = 'ltr';
  x.fillText('jeyrun.com', 90, H - 100);

  return await new Promise((res) => c.toBlob((b) => res(b!), 'image/png'));
}
