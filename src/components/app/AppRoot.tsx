// The whole member app, as one React tree that stays loaded.
//
// Each /app/* page used to be its own Astro page with its own React root:
// switching tabs fetched a document (a round trip from Tehran), re-parsed it,
// mounted a new tree, redrew the header and showed skeletons while the screen
// re-read its cache. Now every /app/* URL boots this one component, which
// keeps the header and the phone bar mounted, catches clicks on /app links,
// and swaps only the screen — in memory, with nothing fetched but data.

import { useEffect, useState, type ComponentType } from 'react';
import { enableSpa, isAppPath, appUrl, NAV_EVENT } from '../../lib/router.js';
import { AppChrome } from './AppChrome';
import { StudentPage } from './StudentPage';
import { NewsPage } from './NewsPage';
import { ProfilePage } from './ProfilePage';
import { ActivityPage } from './ActivityPage';
import { LeaderboardPage } from './LeaderboardPage';
import { EventPage } from './EventPage';
import { HistoryPage } from './HistoryPage';
import { LoginPage } from './LoginPage';
import { PendingPage } from './PendingPage';
import { ResetPage } from './ResetPage';
import { CoachPage } from '../coach/CoachPage';

const ROUTES: Record<string, ComponentType> = {
  '/app': StudentPage,
  '/app/coach': CoachPage,
  '/app/news': NewsPage,
  '/app/profile': ProfilePage,
  '/app/activity': ActivityPage,
  '/app/leaderboard': LeaderboardPage,
  '/app/event': EventPage,
  '/app/history': HistoryPage,
  '/app/login': LoginPage,
  '/app/pending': PendingPage,
  '/app/reset': ResetPage,
};

// Screens that are not inside the member area draw their own bare header.
const NO_CHROME = new Set(['/app/login', '/app/pending', '/app/reset']);

const TITLES: Record<string, string> = {
  '/app': 'برنامه‌ی من', '/app/coach': 'پنل مربی', '/app/news': 'باشگاه', '/app/profile': 'پروفایل',
  '/app/activity': 'فعالیت', '/app/leaderboard': 'قهرمان‌ها', '/app/event': 'رکوردگیری',
  '/app/login': 'ورود', '/app/pending': 'در انتظار تأیید', '/app/reset': 'رمز تازه',
};

function here() {
  return appUrl(window.location.href);
}

enableSpa();

export function AppRoot() {
  const [url, setUrl] = useState(here);

  useEffect(() => {
    const sync = () => setUrl(here());
    window.addEventListener(NAV_EVENT, sync);
    window.addEventListener('popstate', sync);

    // Any click on a same-origin /app link becomes an in-app move. Anything
    // with a modifier, a target or a download stays a normal link.
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a');
      if (!a || a.target || a.hasAttribute('download')) return;
      const href = a.getAttribute('href');
      if (!href || href.startsWith('#') || !isAppPath(a.href)) return;
      e.preventDefault();
      const to = appUrl(a.href);
      if (to !== here()) history.pushState({}, '', to);
      setUrl(here());
      window.scrollTo({ top: 0 });
    };
    document.addEventListener('click', onClick);
    return () => {
      window.removeEventListener(NAV_EVENT, sync);
      window.removeEventListener('popstate', sync);
      document.removeEventListener('click', onClick);
    };
  }, []);

  const path = url.split(/[?#]/)[0] || '/app';
  const Screen = ROUTES[path] || StudentPage;
  // A new query is a new screen (another runner's profile, another activity)
  // — except the coach page, which keeps its own ?u= in sync itself.
  const key = path === '/app/coach' ? path : url;

  useEffect(() => {
    document.title = `${TITLES[path] || 'پنل'} — جیران`;
    // Tell anything listening (the bars, analytics) that the screen changed.
    document.dispatchEvent(new Event('astro:page-load'));
  }, [url]);

  return (
    <>
      {!NO_CHROME.has(path) && <AppChrome />}
      <Screen key={key} />
    </>
  );
}
