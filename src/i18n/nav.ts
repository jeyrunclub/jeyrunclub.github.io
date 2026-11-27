export type Lang = 'fa' | 'en';

export const nav = {
  fa: {
    home: 'خانه',
    coach: 'مربی',
    services: 'خدمات',
    races: 'مسابقات',
    calendar: 'تقویم',
    partners: 'همکاری',
    gallery: 'گالری',
    blog: 'بلاگ',
    app: 'ورود اعضا',
    join: 'عضویت',
    brandAria: 'جیران',
    brandName: 'جیران',
    logoAlt: 'لوگوی تیم جیران',
    menuLabel: 'فهرست اصلی',
    openMenu: 'باز کردن فهرست',
    langToggleTo: 'EN',
    langToggleLabel: 'English',
  },
  en: {
    home: 'Home',
    coach: 'Coach',
    services: 'Services',
    races: 'Races',
    calendar: 'Calendar',
    partners: 'Partnerships',
    gallery: 'Gallery',
    blog: 'Blog',
    app: 'Member login',
    join: 'Join',
    brandAria: 'Jeyrun',
    brandName: 'Jeyrun',
    logoAlt: 'Jeyrun team logo',
    menuLabel: 'Main navigation',
    openMenu: 'Open menu',
    langToggleTo: 'فا',
    langToggleLabel: 'فارسی',
  },
} as const;

export const footer = {
  fa: {
    tagline: 'باشگاه دو و کوهستان جیران — تهران',
    home: 'خانه',
    blog: 'بلاگ',
    partners: 'همکاری با برندها',
    igSalar: 'اینستاگرام سالار',
    igClub: 'اینستاگرام جیران',
    strava: 'استراوا',
    copy: '© ۱۴۰۵ — سالار پیری · جیران',
  },
  en: {
    tagline: 'Jeyrun Running & Mountain Club — Tehran',
    home: 'Home',
    blog: 'Blog (Persian)',
    partners: 'Brand partnerships',
    igSalar: "Salar's Instagram",
    igClub: "Jeyrun's Instagram",
    strava: 'Strava',
    copy: '© 2026 — Salar Piri · Jeyrun',
  },
} as const;

// GitHub Pages serves every page as a folder and 301s /x to /x/, so every
// internal URL ends in a slash: a link to /x costs a redirect, and Google
// reports a canonical or sitemap entry at /x as "Page with redirect".
export function withSlash(path: string): string {
  const [p, hash] = path.split('#');
  const out = p.endsWith('/') ? p : p + '/';
  return hash === undefined ? out : `${out}#${hash}`;
}

export function prefix(lang: Lang, path: string): string {
  if (lang === 'en') return withSlash('/en' + (path === '/' ? '' : path));
  return withSlash(path);
}

export function altLangUrl(lang: Lang, currentPath: string): string {
  const clean = currentPath.replace(/\/$/, '') || '/';
  if (lang === 'fa') {
    if (clean === '/') return '/en/';
    return withSlash('/en' + clean);
  }
  if (clean === '/en') return '/';
  if (clean.startsWith('/en/')) return withSlash(clean.slice(3));
  return '/';
}
