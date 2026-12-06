// Salar's questions after a session: did it hurt, and — for a session that
// did not happen — why. Both are for the coach only: the club never sees them.

import type { ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { Textarea } from '../ui/textarea';
import { cn } from '../../lib/utils';

export const PAIN_AREAS: [string, string][] = [
  ['knee', 'زانو'], ['ankle', 'مچ پا'], ['shin', 'ساق'], ['calf', 'پشت ساق'], ['thigh', 'ران'],
  ['hip', 'لگن'], ['back', 'کمر'], ['foot', 'کف پا'], ['other', 'جای دیگر'],
];
export const PAIN_LEVELS = ['کم', 'متوسط', 'زیاد'];
export const SKIP_REASONS: [string, string, string][] = [
  ['sick', 'بیماری', '🤒'], ['injury', 'درد / آسیب', '🩹'], ['work', 'کار', '💼'], ['travel', 'سفر', '✈️'],
  ['tired', 'خستگی', '😴'], ['weather', 'آب‌وهوا', '🌧️'], ['other', 'دلیل دیگر', '💬'],
];

export const painLabel = (areas?: string[] | null, level?: number | null) => {
  if (!level) return '';
  const names = (areas || []).map((a) => PAIN_AREAS.find(([k]) => k === a)?.[1] || a);
  return `درد ${PAIN_LEVELS[level - 1]}${names.length ? ` (${names.join('، ')})` : ''}`;
};
export const skipLabel = (reason?: string | null) => {
  const r = SKIP_REASONS.find(([k]) => k === reason);
  return r ? `${r[2]} ${r[1]}` : '';
};

export type Pain = { has: boolean | null; areas: string[]; level: number | null };
export type Skip = { reason: string | null; note: string };

function Chip({ on, onClick, children, tone = 'primary' }: {
  on: boolean; onClick: () => void; children: ReactNode; tone?: 'primary' | 'warn';
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        'nib-pill border px-3 py-1.5 text-xs font-bold transition-all',
        on
          ? tone === 'warn' ? 'border-tempo bg-tempo/15 text-foreground' : 'border-primary bg-accent text-primary'
          : 'border-border bg-card text-muted-foreground hover:text-foreground',
      )}
    >
      {children}
    </button>
  );
}

export function PrivateHint() {
  return (
    <span className="inline-flex items-center gap-1 text-[0.62rem] font-semibold text-muted-foreground">
      <Lock className="size-3" />
      فقط سالار می‌بیند
    </span>
  );
}

export function PainQuestion({ value, onChange }: { value: Pain; onChange: (p: Pain) => void }) {
  const toggleArea = (a: string) => onChange({
    ...value,
    areas: value.areas.includes(a) ? value.areas.filter((x) => x !== a) : [...value.areas, a],
  });
  return (
    <div className="nib-sm border border-border bg-secondary/40 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold">درد یا ناراحتی داشتی؟</span>
        <PrivateHint />
      </div>
      <div className="mt-2 flex gap-1.5">
        <Chip on={value.has === false} onClick={() => onChange({ has: false, areas: [], level: null })}>نه، خوب بودم</Chip>
        <Chip on={value.has === true} tone="warn" onClick={() => onChange({ ...value, has: true, level: value.level || 1 })}>آره</Chip>
      </div>
      {value.has && (
        <div className="rise mt-3 space-y-3">
          <div>
            <p className="mb-1.5 text-[0.68rem] font-bold text-muted-foreground">کجا؟</p>
            <div className="flex flex-wrap gap-1.5">
              {PAIN_AREAS.map(([k, l]) => (
                <Chip key={k} on={value.areas.includes(k)} tone="warn" onClick={() => toggleArea(k)}>{l}</Chip>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-[0.68rem] font-bold text-muted-foreground">چقدر؟</p>
            <div className="flex gap-1.5">
              {PAIN_LEVELS.map((l, i) => (
                <Chip key={l} on={value.level === i + 1} tone="warn" onClick={() => onChange({ ...value, level: i + 1 })}>{l}</Chip>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function SkipQuestion({ value, onChange }: { value: Skip; onChange: (s: Skip) => void }) {
  return (
    <div className="nib-sm border border-dashed border-border bg-secondary/30 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold">انجامش ندادی؟ به سالار بگو چرا</span>
        <PrivateHint />
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {SKIP_REASONS.map(([k, l, icon]) => (
          <Chip key={k} on={value.reason === k} onClick={() => onChange({ ...value, reason: value.reason === k ? null : k })}>
            {icon} {l}
          </Chip>
        ))}
      </div>
      {value.reason && (
        <Textarea
          value={value.note}
          onChange={(e) => onChange({ ...value, note: e.target.value })}
          rows={1}
          dir="auto"
          placeholder="توضیح کوتاه (اختیاری)"
          className="rise field-sizing-content mt-2 min-h-10 text-sm leading-6"
        />
      )}
    </div>
  );
}

// Who sees the note: the whole club, or only Salar.
export function NotePrivacy({ isPrivate, onChange }: { isPrivate: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex gap-0.5 rounded-full bg-secondary p-0.5 text-[0.68rem] font-bold">
      {([[false, '🌐 همه‌ی باشگاه'], [true, '🔒 فقط سالار']] as const).map(([v, l]) => (
        <button
          key={String(v)}
          type="button"
          onClick={() => onChange(v)}
          aria-pressed={isPrivate === v}
          className={cn(
            'nib-pill px-2.5 py-1 transition-all',
            isPrivate === v ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground',
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
