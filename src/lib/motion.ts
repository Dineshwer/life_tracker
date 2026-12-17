import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate, type NavigateFunction } from 'react-router-dom';
import { sectionOf } from './nav';

/* One motion system for every theme. Colours come from the theme; timing and curves come from here and styles/motion.css.
   Rules (iPhone feel):
   - one curve for movement (--ios, a critically damped spring shape), --spring only for small pops
   - one motion per change: the page moves OR its cards rise, softly and together, never stacked
   - things leave the way they came; nothing appears from nowhere; everything can be interrupted
   - only transform and opacity animate (no layout properties, no blur) so it stays at full frame rate
   - reduce motion: slides and zooms become plain fades */

export const reduceMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Durations in ms, kept in step with motion.css. */
export const DUR = { fast: 160, mid: 280, slow: 420 } as const;
export const IOS = 'cubic-bezier(.32,.72,0,1)';
export const SPRING = 'cubic-bezier(.34,1.4,.64,1)';

/* ---------------- where the last touch / click was ---------------- */
let tap = { x: 0, y: 0, t: 0 };
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => { tap = { x: e.clientX, y: e.clientY, t: Date.now() }; }, { capture: true, passive: true });
}
/** The last tap point if it happened in the last 1.2 s (what was just pressed), else null. */
export function lastTap(): { x: number; y: number } | null {
  return Date.now() - tap.t < 1200 ? { x: tap.x, y: tap.y } : null;
}

/* ---------------- page transitions (used by components/nav/Stage.tsx) ---------------- */
export type Enter = 'open' | 'none' | 'swipe' | 'next' | 'prev' | 'tab-next' | 'tab-prev' | 'up' | 'down' | 'fade';
let pending: Enter | null = null;
/** The next page change was already animated by someone else (the swipe, a morph): no slide, no exit layer. */
export function setNextEnter(e: Enter) { pending = e; }
export function takePendingEnter(): Enter | null { const p = pending; pending = null; return p; }

const isUp = (p: string) => sectionOf(p) === 'me' || p === '/settings';

/** How the page we are going to should come in, from where we were. */
export function enterFor(prev: string, next: string, order: string[], pagesOf: (sec: string) => string[]): Enter {
  if (prev === next) return 'none';
  if (isUp(next) && !isUp(prev)) return 'up';
  if (isUp(prev) && !isUp(next)) return 'down';
  const a = sectionOf(prev), b = sectionOf(next);
  if (a && b && a === b) {
    const ps = pagesOf(a); const i = ps.indexOf(prev), j = ps.indexOf(next);
    if (i >= 0 && j >= 0) return j > i ? 'tab-next' : 'tab-prev';
    return 'fade';
  }
  const i = order.indexOf(a ?? ''), j = order.indexOf(b ?? '');
  if (i >= 0 && j >= 0) return j > i ? 'next' : 'prev';
  return 'fade';
}

/* ---------------- tiles that open into their page ----------------
   A card link (a.card or anything with data-morph) grows into the header of the page it opens while the rest cross-fades
   (View Transitions: Android Chrome, iPhone Safari 18+). Without them it is an ordinary page change. */
type VTDoc = Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };

export function morphNavigate(from: HTMLElement, to: string, go: NavigateFunction) {
  const d = document as VTDoc;
  if (reduceMotion() || typeof d.startViewTransition !== 'function') { go(to); return; }
  from.style.viewTransitionName = 'morph';
  const vt = d.startViewTransition(() => {
    from.style.viewTransitionName = '';
    setNextEnter('none');
    flushSync(() => go(to));
    window.scrollTo(0, 0);
    const head = document.querySelector<HTMLElement>('.route:not(.route-exit) .page-head, .route:not(.route-exit) .hero, .route:not(.route-exit) > * > :first-child');
    if (head) head.style.viewTransitionName = 'morph';
  });
  vt.finished.finally(() => { document.querySelectorAll<HTMLElement>('.route [style*="view-transition-name"]').forEach((el) => { el.style.viewTransitionName = ''; }); });
}

/** Wire the card links on every page: one listener for the whole app, so pages need no changes. */
export function useMorphLinks() {
  const go = useNavigate();
  const live = useRef(go); live.current = go;
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target || a.hasAttribute('download')) return;
      if (!a.closest('.route') || !a.matches('.card, [data-morph]')) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      e.preventDefault(); e.stopPropagation();
      morphNavigate(a, url.pathname + url.search + url.hash, live.current);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);
}

/* ---------------- small helpers ---------------- */
/** A springy pop on an element (rings, ticks, badges, a value that just changed). */
export function pop(el: Element | null, scale = 1.12) {
  if (!el || reduceMotion() || typeof (el as HTMLElement).animate !== 'function') return;
  (el as HTMLElement).animate([{ scale: '1' }, { scale: String(scale) }, { scale: '1' }], { duration: 340, easing: SPRING });
}

/** Where a popup should grow from: the offset from its own centre to the last tap. */
export function originOffset(el: HTMLElement): { x: number; y: number } | null {
  const t = lastTap(); if (!t) return null;
  const r = el.getBoundingClientRect();
  return { x: Math.round(t.x - (r.left + r.width / 2)), y: Math.round(t.y - (r.top + r.height / 2)) };
}

/** A number that counts to its new value instead of jumping. Shows the value straight away on first render. */
export function useCountUp(value: number, ms = 520): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current; from.current = value;
    if (start === value) return;
    if (reduceMotion() || !Number.isFinite(start) || !Number.isFinite(value)) { setShown(value); return; }
    const t0 = performance.now(); let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms); const e = 1 - Math.pow(1 - k, 3);
      setShown(Math.round(start + (value - start) * e));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); setShown(value); };
  }, [value, ms]);
  return shown;
}

/** True one frame after mount: for heavy parts of a page that can wait until the page has started moving. */
export function useAfterFirstFrame(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let r2 = 0; const r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => setReady(true)); });
    return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2); };
  }, []);
  return ready;
}

/** Items of a list plus the ones just removed (kept for `ms` with exiting: true so they can animate out). */
export function useListPresence<T>(items: T[], keyOf: (t: T) => string, ms = DUR.mid): { item: T; key: string; exiting: boolean }[] {
  const prev = useRef<{ item: T; key: string; exiting: boolean; at: number }[]>([]);
  const [, force] = useState(0);
  const now = performance.now(); // not Date.now(): a frozen or jumping wall clock must never keep a removed row on screen
  const cur = items.map((item) => ({ item, key: keyOf(item), exiting: false, at: 0 }));
  const keys = new Set(cur.map((c) => c.key));
  // removed ones stay where they were, marked exiting, until their time is up
  const out: typeof cur = [];
  let ci = 0;
  for (const p of prev.current) {
    if (keys.has(p.key)) { while (ci < cur.length && cur[ci].key !== p.key) out.push(cur[ci++]); if (ci < cur.length) out.push(cur[ci++]); }
    else if (!reduceMotion()) {
      const at = p.exiting ? p.at : now;
      if (now - at < ms) out.push({ ...p, exiting: true, at });
    }
  }
  while (ci < cur.length) out.push(cur[ci++]);
  // anything in cur not yet placed (reordered) is appended above; dedupe keeps the first
  const seen = new Set<string>(); const res = out.filter((o) => (seen.has(o.key) ? false : (seen.add(o.key), true)));
  for (const c of cur) if (!seen.has(c.key)) res.push(c);
  prev.current = res;
  const hasExit = res.some((r) => r.exiting);
  useEffect(() => { if (!hasExit) return; const t = window.setTimeout(() => force((n) => n + 1), ms + 20); return () => window.clearTimeout(t); });
  return res;
}

// useLayoutEffect without the SSR warning (tests render in node)
const useLayoutEffectSafe = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** FLIP: children of the container marked data-flip="<key>" glide from their old position to the new one after a change;
    new ones fade and rise in. Call with the list's keys (or anything that changes when the list does). */
export function useFlip(ref: RefObject<HTMLElement>, dep: unknown) {
  const pos = useRef(new Map<string, number>());
  const first = useRef(true);
  useLayoutEffectSafe(() => {
    const box = ref.current; if (!box) return;
    const next = new Map<string, number>();
    const els = box.querySelectorAll<HTMLElement>('[data-flip]');
    els.forEach((el) => {
      const k = el.dataset.flip!; const y = el.offsetTop; next.set(k, y);
      if (first.current || reduceMotion()) return;
      const was = pos.current.get(k);
      if (was === undefined) {
        if (!el.classList.contains('flip-exit')) el.animate([{ opacity: 0, transform: 'translateY(8px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: DUR.mid, easing: IOS });
      } else if (Math.abs(was - y) > 1) {
        el.animate([{ transform: `translateY(${was - y}px)` }, { transform: 'none' }], { duration: DUR.slow, easing: IOS });
      }
    });
    pos.current = next; first.current = false;
  }, [dep]);
}

