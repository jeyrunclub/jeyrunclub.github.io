// The race lists, minus anything already run. The site is static, so "today"
// is the day it was built: a finished race disappears at the next deploy.
import targetRaces from '../data/target-races.json';
import upcomingRaces from '../data/upcoming-races.json';

const today = new Date().toISOString().slice(0, 10);

/** Marathons the team trains for. Only their month is known, hence `until`. */
export const targets = targetRaces.races.filter((r) => r.until >= today);

const format = (locale, options) => (date) =>
  new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC', ...options })
    .format(new Date(date));
const jalali = format('fa-IR-u-ca-persian', { year: undefined });
const gregorianFa = format('fa-IR-u-ca-gregory');
const gregorianEn = format('en-GB');

/** International races with a confirmed date, soonest first. */
export const upcoming = upcomingRaces.races
  .filter((r) => r.date >= today)
  .sort((a, b) => a.date.localeCompare(b.date))
  .map((r) => ({
    ...r,
    when: `${gregorianFa(r.date)} (${jalali(r.date)})`,
    when_en: gregorianEn(r.date),
    distances: `${r.km.map((k) => k.toLocaleString('fa-IR')).join('، ')} کیلومتر`,
    distances_en: `${r.km.join(', ')} km`,
  }));
