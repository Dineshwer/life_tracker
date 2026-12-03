import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './styles/tokens.css';
import './styles/skins/index.css';
import './styles/touch.css';
import App from './App';
import { registerSW } from 'virtual:pwa-register';
import { migrateLegacyPrefs } from './lib/synced';
import { supabase } from './lib/supabase';
import { scheduleEntertainmentMigration } from './entertainment/migrate';
import { scheduleHabitFull } from './lib/habitFull';
import { scheduleSkillCycle } from './lib/skillCycle';
import { scheduleMissReconcile } from './lib/missReconcile';

// PWA: apply new versions when the app is next backgrounded/refocused; check hourly
try {
  const upd = registerSW({
    immediate: true,
    onRegisteredSW(_u, r) { if (r) setInterval(() => { r.update().catch(() => {}); }, 3600_000); },
    onNeedRefresh() {
      const apply = () => { if (document.visibilityState === 'hidden') { document.removeEventListener('visibilitychange', apply); upd(true); } };
      document.addEventListener('visibilitychange', apply);
    },
  });
} catch { /* ignore */ }
window.addEventListener('vite:preloadError', () => {
  try { if (!sessionStorage.getItem('ledger-reloaded')) { sessionStorage.setItem('ledger-reloaded', '1'); location.reload(); } } catch { /* ignore */ }
});

migrateLegacyPrefs(); // move any data kept only in this browser into the synced store
scheduleHabitFull(!!supabase); // starter habits show their full amount in the name, once
scheduleSkillCycle(!!supabase); // skill of the day becomes a cycle (cyber, draw, cyber, photo), once
scheduleEntertainmentMigration(!!supabase); // swap the old default channels for the new picks once (after the first cloud sync when signed in)
scheduleMissReconcile(); // a "missed" penalty for a day that another device logged is taken back as soon as the log arrives
createRoot(document.getElementById('root')!).render(
  <StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>,
);
