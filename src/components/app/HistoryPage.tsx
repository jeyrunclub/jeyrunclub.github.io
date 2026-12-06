// The streak page now lives inside the profile, which shows the same grid with
// the numbers and the activities behind it. Old links and home-screen
// shortcuts still land somewhere useful.

import { useEffect } from 'react';

export function HistoryPage() {
  useEffect(() => { window.location.replace('/app/profile'); }, []);
  return null;
}
