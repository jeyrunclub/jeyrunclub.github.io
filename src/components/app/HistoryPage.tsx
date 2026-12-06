// The streak page now lives inside the profile, which shows the same grid with
// the numbers and the activities behind it. Old links and home-screen
// shortcuts still land somewhere useful.

import { useEffect } from 'react';
import { navigate } from '../../lib/router.js';

export function HistoryPage() {
  useEffect(() => { navigate('/app/profile', { replace: true }); }, []);
  return null;
}
