// The header and the phone bar, mounted once and kept across page switches.
//
// Every screen used to draw its own AppHeader, so each tab switch tore the
// bar down and built it again — the bell refetched, the avatar reloaded, the
// tab highlight blinked — which is most of why the app felt like a website
// reloading rather than an app. ReactShell now renders this one copy with
// transition:persist, and screens render only their content.

import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase.js';
import { getProfile, getSessionUser, cachedProfile } from '../../lib/session.js';
import { AppHeader } from './AppHeader';

export function AppChrome() {
  const [isCoach, setIsCoach] = useState(() => cachedProfile()?.role === 'coach');

  useEffect(() => {
    let alive = true;
    getSessionUser(supabase).then(async (u: any) => {
      if (!u) return;
      const p = await getProfile(supabase, u.id);
      if (alive && p) setIsCoach(p.role === 'coach');
    });
    return () => { alive = false; };
  }, []);

  return <AppHeader isCoach={isCoach} />;
}
