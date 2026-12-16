import { lazy, Suspense, useEffect, useLayoutEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import { useStore } from './store';
import { supabase } from './lib/supabase';
import { startSync, stopSync } from './sync';
import { startCouple, stopCouple } from './couple/sync';
import { wireCoupleEffects } from './couple/hooks';
import { BottomBar, QuickSheets, RailNav, TopBar, useQuickAction } from './components/nav/Nav';
import { useSectionSwipe } from './components/nav/useSectionSwipe';
import { useMorphLinks, usePageEnter, useZoomStyle } from './lib/motion';
import Auth from './Auth';
import { DEFAULT_SKIN, loadSkinFonts } from './themes';
import { setActiveSkin } from './lib/activeSkin';
import { applyDemo } from './demo';
import { applyCoupleDemo } from './couple/demo';

/** URL overrides for QA: ?skin=paper&mode=light&demo=1 (demo only when cloud sync is off). Never persisted. */
const QS = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
if (!supabase && QS.get('demo')) applyDemo();
if (!supabase && QS.get('couple')) applyCoupleDemo();
import { IconMoon, IconSun } from './components/icons';
import Today from './pages/Today';
import Habits from './pages/Habits';
import Tasks from './pages/Tasks';
import Gym from './pages/Gym';
import Journal from './pages/Journal';
import Character from './pages/Character';
import Rewards from './pages/Rewards';
import Settings from './pages/Settings';
import Rejections from './pages/Rejections';
import Entertainment from './pages/Entertainment';
import Books from './pages/Books';
import OneExercise from './pages/OneExercise';
import Together from './pages/Together';
// warm the 3D character (code + model files) when the user is about to open the Character screen
const warm = (to: string) => { if (to === '/character') import('./components/avatar/Avatar3D').then((m) => (m as { warmAvatar?: () => void }).warmAvatar?.()).catch(() => {}); };
const SyncUiLab = lazy(() => import('./pages/SyncUiLab')); // QA page: the Data & sync UI with fake data
const AvatarLab = lazy(() => import('./pages/AvatarLab')); // QA page: keeps three.js out of the main bundle
import SyncBanner from './components/SyncBanner';
import { Toaster } from './components/Toast';
import Celebrations from './components/celebrate/Celebrate';
import MoodPrompt from './components/MoodPrompt';
import './styles/shell.css';
import './styles/motion.css';

/* navigation: src/lib/nav.ts (sections) and src/components/nav (bottom bar, top bar, rail, swipe) */

export default function App() {
  const storedTheme = useStore((s) => s.settings.theme);
  const storedSkin = useStore((s) => s.settings.skin ?? DEFAULT_SKIN);
  const theme = (QS.get('mode') === 'light' || QS.get('mode') === 'dark' ? QS.get('mode') : storedTheme) as 'dark' | 'light';
  const skin = QS.get('skin') ?? storedSkin;
  const setTheme = useStore((s) => s.setTheme);
  const settle = useStore((s) => s.settle);
  // undefined = still checking, null = signed out
  const location = useLocation();
  // each route starts at the top (the page scrolls, not an inner container)
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);
  // the bottom bar hides while you scroll down and comes back when you scroll up (or change page)
  const [barHidden, setBarHidden] = useState(false);
  useEffect(() => { setBarHidden(false); }, [location.pathname]);
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (y > last + 8 && y > 80) setBarHidden(true);
      else if (y < last - 8 || y < 40) setBarHidden(false);
      last = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => { document.body.dataset.bar = barHidden ? 'hidden' : 'shown'; }, [barHidden]);
  // a state ref, not useRef: <main> only appears after sign-in, and the swipe must attach when it does
  const [mainEl, setMainEl] = useState<HTMLElement | null>(null);
  useSectionSwipe(mainEl);
  const quick = useQuickAction();
  useMorphLinks();
  const page = usePageEnter();
  const zoomStyle = useZoomStyle(page.enter, page.key);
  const [session, setSession] = useState<Session | null | undefined>(supabase ? undefined : null);

  useLayoutEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useLayoutEffect(() => { document.documentElement.dataset.skin = skin; setActiveSkin(skin); loadSkinFonts(skin); }, [skin]);
  useEffect(() => { settle(); }, [settle]);

  useEffect(() => {
    if (!supabase) return;
    // Offline-first: if Supabase can't answer within 2s (no network), open with the saved login so local data still shows.
    let settled = false;
    const stored = () => {
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith('sb-') && k.endsWith('-auth-token')) { const v = JSON.parse(localStorage.getItem(k) || 'null'); if (v?.user?.id) return v as Session; }
        }
      } catch { /* ignore */ }
      return null;
    };
    const timer = window.setTimeout(() => { if (!settled) { settled = true; setSession(stored()); } }, 2000);
    supabase.auth.getSession().then(({ data }) => { settled = true; window.clearTimeout(timer); setSession(data.session); }).catch(() => { if (!settled) { settled = true; window.clearTimeout(timer); setSession(stored()); } });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => { window.clearTimeout(timer); data.subscription.unsubscribe(); };
  }, []);

  const uid = session?.user.id;
  useEffect(() => {
    if (!uid) return;
    startSync(uid);
    wireCoupleEffects();
    startCouple(uid);
    return () => { stopCouple(); stopSync(); };
  }, [uid]);

  if (supabase && session === undefined) return null;
  if (supabase && !session) return <Auth />;

  return (
    <div className="shell">
      <aside className="rail">
        <div className="brand display">Ledger<span>.</span></div>
        <RailNav warm={warm} />
        <button className="theme-toggle" onClick={() => setTheme(storedTheme === 'dark' ? 'light' : 'dark')} aria-label="Toggle theme">
          {theme === 'dark' ? <IconSun size={16} /> : <IconMoon size={16} />}<span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
        </button>
      </aside>
      <main className="main" ref={setMainEl}>
        <SyncBanner />
        <TopBar />
        <div className="route" key={page.key} data-enter={page.enter} style={zoomStyle}>
        <Routes>
          <Route path="/" element={<Navigate to="/today" replace />} />
          <Route path="/today" element={<Today />} />
          <Route path="/habits" element={<Habits />} />
          <Route path="/tasks" element={<Tasks />} />
          <Route path="/rejections" element={<Rejections />} />
          <Route path="/books" element={<Books />} />
          <Route path="/avatar-lab" element={<Suspense fallback={null}><AvatarLab /></Suspense>} />
          <Route path="/sync-ui-lab" element={<Suspense fallback={null}><SyncUiLab /></Suspense>} />
          <Route path="/entertainment" element={<Entertainment />} />
          <Route path="/gym" element={<Gym />} />
          <Route path="/one" element={<OneExercise />} />
          <Route path="/together" element={<Together />} />
          <Route path="/journal" element={<Journal />} />
          <Route path="/character" element={<Character />} />
          <Route path="/rewards" element={<Rewards />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/today" replace />} />
        </Routes>
        </div>
      </main>
      <BottomBar hidden={barHidden} onQuick={quick.run} />
      <QuickSheets open={quick.open} close={quick.close} />
      <MoodPrompt />
      <Toaster />
      <Celebrations />
    </div>
  );
}
