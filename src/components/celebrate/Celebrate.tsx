import { useEffect, useMemo, useRef, useState } from 'react';
import { DUR, lastTap, reduceMotion } from '../../lib/motion';
import { useStore } from '../../store';
import { useCouple, itemsOf } from '../../couple/store';
import { duoStreak, type Rescue } from '../../couple/rules';
import { sinceDate } from '../../couple/hooks';
import { today } from '../../lib/dates';
import { haptic } from '../../lib/haptic';
import { playSound } from '../../lib/sound';
import { diff, duoWins, looksLikePull, sampleWin, snapshot, type Snap, type Win } from './detect';
import { celebrate, next, useQ } from './queue';
import './celebrate.css';

/* Celebrations. Small wins (every habit done, a gym record, every 10 rejections, a reward unlocked, any partner win) get a burst from
   where you tapped and a card at the top for ~2 s. Big wins (level up, duo streak milestones, every 100 rejections) get a full-screen
   moment for ~2.5 s; tap to skip. One at a time, each win once (keys kept in localStorage).
   Your own wins only count right after you touched the app, so a sync pull or the first load never celebrates. Partner wins and duo
   milestones arrive by sync, so they are compared against the partner data already on this phone. */

/* where the last touch was, so a burst starts from the thing you tapped */
const touch = { x: 0, y: 0, t: 0 };
const RECENT_MS = 10_000;
const recentlyTouched = () => Date.now() - touch.t < RECENT_MS;
const origin = () => lastTap() ?? { x: innerWidth / 2, y: 96 }; // the shared tap tracker in lib/motion
/** QA: ?celebrate=…&hold=1 keeps a sample on screen (screenshots, contrast checks) until tapped */
const held = (w: Win) => w.key.startsWith('qa:') && new URLSearchParams(location.search).has('hold');
const reduced = reduceMotion;

/* ---------------- detection wiring ---------------- */
function useDetect() {
  useEffect(() => {
    const onDown = (e: PointerEvent) => { touch.x = e.clientX; touch.y = e.clientY; touch.t = Date.now(); };
    const onKey = () => { touch.t = Date.now(); touch.x = innerWidth / 2; touch.y = innerHeight / 2; };
    window.addEventListener('pointerdown', onDown, { capture: true, passive: true });
    window.addEventListener('keydown', onKey, { capture: true });

    const mine = () => { const s = useStore.getState(); return snapshot(s, today()); };
    let base: Snap = mine();
    let timer = 0;
    const checkMine = () => {
      timer = 0;
      const now = mine();
      if (!looksLikePull(base, now) && recentlyTouched()) {
        const rewards = useStore.getState().rewards;
        for (const w of diff(base, now, { rewardTitle: (id) => rewards.find((r) => r.id === id)?.title ?? 'A reward' })) celebrate(w);
      }
      base = now;
    };
    const unMine = useStore.subscribe((s, p) => {
      if (s.xp === p.xp && s.habitLogs === p.habitLogs && s.habits === p.habits && s.rejections === p.rejections && s.workouts === p.workouts && s.rewards === p.rewards) return;
      // right after a tap the burst should land with the tick (next frame); otherwise wait a little so a burst of sync writes settles
      if (!timer) timer = Date.now() - touch.t < 1500 ? requestAnimationFrame(() => requestAnimationFrame(checkMine)) : window.setTimeout(checkMine, 250);
    });

    // partner + duo: compared with what this phone already had (the couple cache persists), never on the first look
    let pBase: { id: string; snap: Snap } | null = null;
    let duoBase: { id: string; n: number } | null = null;
    let pTimer = 0;
    const checkCouple = () => {
      pTimer = 0;
      const c = useCouple.getState(); const st = c.status;
      if (!st?.linked || !st.partner_id) { pBase = null; duoBase = null; return; }
      const p = c.partner; const name = p.meta[0]?.name || st.partner_name || 'Partner';
      if (p.habits.length || p.xp.length) {
        const snap = snapshot({ habits: p.habits, habitLogs: p.habitLogs, xp: p.xp, rejections: p.rejections, workouts: p.workouts }, today());
        if (pBase && pBase.id === st.partner_id && !looksLikePull(pBase.snap, snap)) for (const w of diff(pBase.snap, snap, { who: name, id: st.partner_id })) celebrate(w);
        pBase = { id: st.partner_id, snap };
      }
      if (st.since && c.owner) {
        const s = useStore.getState();
        const rescues = itemsOf<Rescue>(c.items, 'rescues').map((r) => r.data);
        const n = duoStreak({ id: c.owner, name: s.settings.name, habits: s.habits, habitLogs: s.habitLogs, xp: s.xp },
          { id: st.partner_id, name, habits: p.habits, habitLogs: p.habitLogs, xp: p.xp }, sinceDate(st.since), today(), rescues).streak;
        const id = st.couple_id ?? st.partner_id;
        if (duoBase && duoBase.id === id) for (const w of duoWins(duoBase.n, n, id, name)) celebrate(w);
        duoBase = { id, n };
      }
    };
    const queueCouple = () => { if (!pTimer) pTimer = window.setTimeout(checkCouple, 400); };
    checkCouple();
    const unCouple = useCouple.subscribe((s, p) => { if (s.partner !== p.partner || s.status !== p.status || s.items !== p.items) queueCouple(); });
    const unMine2 = useStore.subscribe((s, p) => { if (s.habitLogs !== p.habitLogs || s.habits !== p.habits) queueCouple(); });

    return () => {
      window.removeEventListener('pointerdown', onDown, { capture: true });
      window.removeEventListener('keydown', onKey, { capture: true });
      unMine(); unCouple(); unMine2(); window.clearTimeout(timer); window.clearTimeout(pTimer);
    };
  }, []);

  // QA: ?celebrate=levelup|allhabits|pr|rej10|rej100|reward|duo|partner
  useEffect(() => {
    const k = new URLSearchParams(location.search).get('celebrate');
    const w = k ? sampleWin(k) : null;
    if (!w) return;
    const h = window.setTimeout(() => celebrate(w, true), 300);
    return () => window.clearTimeout(h);
  }, []);
}

/* ---------------- visuals ---------------- */
const COLORS = ['var(--accent)', 'var(--accent-2)', 'var(--body)', 'var(--mind)', 'var(--skill)', 'var(--discipline)'];
function Burst({ x, y, n, spread }: { x: number; y: number; n: number; spread: number }) {
  const parts = useMemo(() => Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.5;
    const d = spread * (0.55 + Math.random() * 0.6);
    return {
      dx: Math.cos(a) * d, dy: Math.sin(a) * d - spread * 0.25, r: Math.round(Math.random() * 540 - 270),
      c: COLORS[i % COLORS.length], s: 5 + Math.round(Math.random() * 5), round: i % 3 === 0, delay: Math.round(Math.random() * 60),
    };
  }), [n, spread]);
  return (
    <div className="cel-burst" style={{ left: x, top: y }} aria-hidden="true">
      {parts.map((p, i) => (
        <span key={i} className={p.round ? 'cel-dot' : 'cel-bit'} style={{ ['--dx' as string]: `${p.dx}px`, ['--dy' as string]: `${p.dy}px`, ['--r' as string]: `${p.r}deg`, background: p.c, width: p.s, height: p.round ? p.s : p.s * 0.45 + 2, animationDelay: `${p.delay}ms` }} />
      ))}
    </div>
  );
}

const ICON: Record<Win['kind'], string> = { levelup: '▲', allhabits: '✓', pr: '★', rej10: '✦', rej100: '✦', reward: '◆', duo: '♥' };

function Small({ w, done }: { w: Win; done: () => void }) {
  const [out, setOut] = useState(false);
  // swipe the card up to dismiss it (like a phone notification)
  const card = useRef<HTMLDivElement>(null);
  const drag = useRef({ y0: 0, dy: 0, on: false });
  const onStart = (e: React.TouchEvent) => { drag.current = { y0: e.touches[0].clientY, dy: 0, on: true }; };
  const onMove = (e: React.TouchEvent) => {
    const d = drag.current; if (!d.on || !card.current) return;
    d.dy = Math.min(0, e.touches[0].clientY - d.y0) + Math.max(0, e.touches[0].clientY - d.y0) * 0.15;
    card.current.style.transform = `translate3d(0, ${d.dy}px, 0)`; card.current.style.transition = 'none';
  };
  const onEnd = () => {
    const d = drag.current; d.on = false; if (!card.current) return;
    card.current.style.transition = `transform ${DUR.mid}ms cubic-bezier(.32,.72,0,1)`;
    if (d.dy < -28) { card.current.style.transform = 'translate3d(0, -140%, 0)'; window.setTimeout(done, DUR.mid - 40); } else card.current.style.transform = '';
  };
  const [o] = useState(origin);
  const calm = reduced();
  useEffect(() => {
    if (held(w)) return;
    const a = window.setTimeout(() => setOut(true), w.who ? 2600 : 2200);
    return () => window.clearTimeout(a);
  }, [w]);
  useEffect(() => { if (!out) return; const h = window.setTimeout(done, 200); return () => window.clearTimeout(h); }, [out, done]);
  return (
    <>
      {!calm && <Burst x={w.who ? innerWidth / 2 : o.x} y={w.who ? 70 : o.y} n={w.who ? 14 : 28} spread={w.who ? 90 : 130} />}
      <div ref={card} className={`cel-card${w.who ? ' cel-partner' : ''}${out ? ' cel-out' : ''}${calm ? ' cel-calm' : ''}`} role="status" aria-live="polite" data-testid="celebration" data-kind={w.kind} onClick={() => setOut(true)}
        onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd}>
        <span className="cel-icon" aria-hidden="true">{ICON[w.kind]}</span>
        <span className="cel-text"><b>{w.title}</b><span>{w.line}</span></span>
      </div>
    </>
  );
}

function Big({ w, done }: { w: Win; done: () => void }) {
  const [out, setOut] = useState(false);
  const calm = reduced();
  useEffect(() => { if (held(w)) return; const a = window.setTimeout(() => setOut(true), 2600); return () => window.clearTimeout(a); }, [w]);
  useEffect(() => { if (!out) return; const h = window.setTimeout(done, 260); return () => window.clearTimeout(h); }, [out, done]);
  return (
    <div className={`cel-big${out ? ' cel-out' : ''}${calm ? ' cel-calm' : ''}`} role="dialog" aria-label={w.title} data-testid="celebration" data-kind={w.kind} onClick={() => setOut(true)}>
      {!calm && <><span className="cel-wave" /><span className="cel-wave cel-wave2" /><Burst x={innerWidth / 2} y={innerHeight * 0.42} n={36} spread={Math.min(innerWidth, 520) * 0.55} /></>}
      <div className="cel-big-body">
        <div className="cel-big-kicker">{ICON[w.kind]} {w.kind === 'levelup' ? 'Level' : w.kind === 'duo' ? 'Days together' : 'Rejections'}</div>
        {w.value && <div className="cel-big-value display">{w.value}</div>}
        <div className="cel-big-title display">{w.title}</div>
        <div className="cel-big-line">{w.line}</div>
        <div className="cel-big-skip">Tap to continue</div>
      </div>
    </div>
  );
}

export default function Celebrations() {
  useDetect();
  const w = useQ((s) => s.queue[0]);
  useEffect(() => {
    if (!w) return;
    if (!w.who) haptic(w.big ? 'big' : 'done'); // only your own wins buzz; partner and duo wins arrive by sync
    playSound(w.big ? 'big' : w.who ? 'cheer' : 'success');
  }, [w]);
  // a short breath between queued wins, so two never run into each other
  const [gap, setGap] = useState(false);
  const advance = useMemo(() => () => { next(); if (useQ.getState().queue.length) { setGap(true); window.setTimeout(() => setGap(false), 140); } }, []);
  if (!w || gap) return null;
  return w.big ? <Big key={w.key} w={w} done={advance} /> : <Small key={w.key} w={w} done={advance} />;
}
