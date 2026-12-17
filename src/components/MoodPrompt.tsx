import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useStore } from '../store';
import { Button, Sheet } from './ui';
import { toast } from './Toast';
import { MoodIcon } from './MoodIcon';
import { MOOD_WORDS, slotFor } from '../couple/rules';
import { today } from '../lib/dates';
import type { Mood, MoodSlot } from '../types';
import { pop, reduceMotion } from '../lib/motion';
import './mood-prompt.css';

/* The mood check-in popup: when the app is opened (or comes back to the front) and this time of day's check-in is not logged yet,
   ask once. "Not now" hides it until the next slot (on this device). ?checkin=1 (a reminder notification) always opens it.
   Not shown while a browser test drives the page (navigator.webdriver), unless ?checkin=1 asks for it. */

const SKIP_KEY = 'ledger-mood-skip';
const readSkip = (): string => { try { return localStorage.getItem(SKIP_KEY) ?? ''; } catch { return ''; } };
const writeSkip = (v: string) => { try { localStorage.setItem(SKIP_KEY, v); } catch { /* ignore */ } };
const LEVELS = [1, 2, 3, 4, 5] as const;
const PHRASE: Record<MoodSlot, string> = { morning: 'this morning', afternoon: 'this afternoon', evening: 'this evening', night: 'tonight' };

export default function MoodPrompt() {
  const logMood = useStore((s) => s.logMood);
  const moods = useStore((s) => s.moods);
  const loc = useLocation(); const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(''); // date:slot the popup is for
  const [slot, setSlot] = useState<MoodSlot>('morning'); const [date, setDate] = useState(today());

  useEffect(() => {
    const forced = new URLSearchParams(loc.search).get('checkin') === '1';
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      const d = today(); const sl = slotFor(new Date().getHours()) as MoodSlot; const k = `${d}:${sl}`;
      const logged = useStore.getState().moods.some((m) => m.date === d && m.slot === sl);
      if (logged && !forced) return; // a long-press or a reminder opens it anyway (to change it)
      if (!forced && (readSkip() === k || navigator.webdriver)) return;
      // never over a page that is still moving or another sheet: try again a moment later
      if (document.querySelector('.route-exit') || document.documentElement.classList.contains('sheet-open')) { retry = window.setTimeout(check, 700); return; }
      setDate(d); setSlot(sl); setKey(k); setOpen(true);
    };
    let retry = 0;
    // a moment after opening, so a fresh device has pulled today's check-ins from the cloud first
    const t = window.setTimeout(check, forced ? 300 : 1500);
    document.addEventListener('visibilitychange', check);
    return () => { window.clearTimeout(t); window.clearTimeout(retry); document.removeEventListener('visibilitychange', check); };
  }, [loc.search]);

  // logged meanwhile (another device, or the Today card): close
  const opened = useRef<number>(0);
  useEffect(() => { if (open) opened.current = moods.filter((m) => `${m.date}:${m.slot}` === key).length; }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open && !opened.current && moods.some((m) => `${m.date}:${m.slot}` === key)) setOpen(false); }, [moods, open, key]);

  const clearParam = () => {
    const q = new URLSearchParams(loc.search);
    if (q.has('checkin')) { q.delete('checkin'); nav({ pathname: loc.pathname, search: q.toString() ? `?${q}` : '' }, { replace: true }); }
  };
  const close = (skip: boolean) => { if (skip) writeSkip(key); setOpen(false); clearParam(); };
  const [chosen, setChosen] = useState<number | null>(null);
  useEffect(() => { if (open) setChosen(null); }, [open]);
  const pick = (lv: Mood['mood'], el?: HTMLElement) => {
    logMood(date, slot, lv);
    // show the choice for a beat (it lights up and pops), then the sheet slides away
    setChosen(lv); pop(el?.querySelector('.mp-ic') ?? null, 1.2);
    const done = () => { setOpen(false); clearParam(); };
    if (reduceMotion()) done(); else window.setTimeout(done, 220);
    toast(`Logged: ${MOOD_WORDS[lv]} ${PHRASE[slot]}`, { undo: () => useStore.getState().logMood(date, slot, null) });
  };

  return (
    <Sheet open={open} onClose={() => close(true)} title={`How are you ${PHRASE[slot]}?`}>
      <div className="mp" data-testid="mood-prompt">
        <div className="mp-levels" role="group" aria-label={`How are you ${PHRASE[slot]}?`}>
          {LEVELS.map((lv) => (
            <button key={lv} type="button" className={`mp-lv${chosen === lv ? ' on' : ''}`} aria-pressed={chosen === lv} onClick={(e) => pick(lv, e.currentTarget)}>
              <span className="mp-ic"><MoodIcon level={lv} size={34} /></span>
              <span>{MOOD_WORDS[lv]}</span>
            </button>
          ))}
        </div>
        <div className="mp-foot"><Button variant="ghost" onClick={() => close(true)}>Not now</Button></div>
      </div>
    </Sheet>
  );
}
