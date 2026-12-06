// The optional numbers under a tick: how far, how long, how hard, and how it
// felt. Every field can be left empty — the tick alone still counts. Pace is
// worked out, never typed.

import { EFFORT, FEELINGS, paceText, faNum } from '../../lib/training.js';
import { Input } from '../ui/input';
import { cn } from '../../lib/utils';

export type Details = { km: string; mins: string; secs: string; effort: number | null; feeling: number | null };

const TONE_BG: Record<string, string> = {
  easy: 'bg-easy', tempo: 'bg-tempo', interval: 'bg-interval', race: 'bg-race',
};

export function LogDetails({ value, onChange }: { value: Details; onChange: (d: Details) => void }) {
  const set = (patch: Partial<Details>) => onChange({ ...value, ...patch });
  const seconds = (Number(value.mins) || 0) * 60 + (Number(value.secs) || 0);
  const pace = paceText(value.km, seconds);
  const e = value.effort ? EFFORT[value.effort] : null;

  return (
    <div className="nib-sm border border-border bg-secondary/40 p-3">
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="mb-1 block text-[0.68rem] font-bold text-muted-foreground">مسافت (کیلومتر)</span>
          <Input
            value={value.km}
            onChange={(ev) => set({ km: ev.target.value.replace(/[^\d.٫۰-۹]/g, '').replace('٫', '.').replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).slice(0, 5) })}
            inputMode="decimal" dir="ltr" placeholder="10.5"
            className="figures text-center"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-[0.68rem] font-bold text-muted-foreground">زمان (دقیقه : ثانیه)</span>
          <div dir="ltr" className="flex items-center gap-1">
            <Input value={value.mins} onChange={(ev) => set({ mins: ev.target.value.replace(/[^\d]/g, '').slice(0, 3) })}
                   inputMode="numeric" placeholder="52" aria-label="دقیقه" className="figures text-center" />
            <span className="figures font-bold text-muted-foreground">:</span>
            <Input value={value.secs} onChange={(ev) => set({ secs: ev.target.value.replace(/[^\d]/g, '').slice(0, 2) })}
                   inputMode="numeric" placeholder="30" aria-label="ثانیه" className="figures text-center" />
          </div>
        </label>
      </div>
      {pace && (
        <p className="figures mt-2 text-center text-xs text-muted-foreground">
          سرعت میانگین <b dir="ltr" className="text-foreground">{pace}</b> در هر کیلومتر
        </p>
      )}

      <div className="mt-3">
        <div className="mb-1.5 flex items-baseline justify-between">
          <span className="text-[0.68rem] font-bold text-muted-foreground">چقدر سخت بود؟</span>
          {e && <span className="text-xs font-bold">{e.label} ({faNum(value.effort)})</span>}
        </div>
        {/* One row of ten, filling with colour up to the chosen effort. */}
        <div dir="ltr" className="flex gap-1">
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => set({ effort: value.effort === n ? null : n })}
              aria-label={`سختی ${n}`}
              aria-pressed={value.effort === n}
              className={cn(
                'figures h-8 flex-1 rounded-md text-[0.7rem] font-bold transition-all',
                value.effort && n <= value.effort
                  ? cn(TONE_BG[EFFORT[n]!.tone], 'text-white')
                  : 'bg-card text-muted-foreground hover:bg-muted',
                value.effort === n && 'scale-110 shadow-md',
              )}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between">
        <span className="text-[0.68rem] font-bold text-muted-foreground">حالت</span>
        <div className="flex gap-1">
          {FEELINGS.map((f, i) => (
            <button
              key={i}
              type="button"
              onClick={() => set({ feeling: value.feeling === i + 1 ? null : i + 1 })}
              aria-pressed={value.feeling === i + 1}
              className={cn(
                'flex size-9 items-center justify-center rounded-full text-xl transition-all',
                value.feeling === i + 1 ? 'scale-115 bg-accent shadow-sm' : 'opacity-50 grayscale hover:opacity-100 hover:grayscale-0',
              )}
            >
              {f}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
