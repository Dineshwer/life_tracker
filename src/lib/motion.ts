import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import { sectionOf, useSections } from './nav';

/* One motion system for every theme (colours come from the theme; timing and shape come from here and tokens.css).
   Rules: things grow from where you touched them, pages slide the way you moved, nothing takes longer than ~400 ms,
   everything can be interrupted, and "reduce motion" turns slides and zooms into plain fades. */

export const reduceMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------------- where the last touch / click was ---------------- */
let tap = { x: 0, y: 0, t: 0 };
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => { tap = { x: e.clientX, y: e.clientY, t: Date.now() }; }, { capture: true, passive: true });
}
/** The last tap point if it happened in the last 1.2 s (what was just pressed), else null. */
export function lastTap(): { x: number; y: number } | null {
  return Date.now() - tap.t < 1200 ? { x: tap.x, y: tap.y } : null;
}

/* ---------------- page transitions ---------------- */
export type Enter = 'none' | 'left' | 'right' | 'tab-left' | 'tab-right' | 'up' | 'down' | 'zoom' | 'fade';
let skipNext = false;
/** The section swipe animates the page itself: the next page change should not slide again. */
export function skipNextEnter() { skipNext = true; }

const isUp = (p: string) => sectionOf(p) === 'me' || p === '/settings';

/** Decide how the page that is about to show should come in, from where we were and where we are going. */
export function enterFor(prev: string, next: string, order: string[], pagesOf: (sec: string) => string[]): Enter {
  if (prev === next) return 'none';
  if (isUp(next) && !isUp(prev)) return 'up';
  if (isUp(prev) && !isUp(next)) return 'down';
  const a = sectionOf(prev), b = sectionOf(next);
  if (a && b && a === b) {
    const ps = pagesOf(a); const i = ps.indexOf(prev), j = ps.indexOf(next);
    if (i >= 0 && j >= 0) return j > i ? 'tab-right' : 'tab-left';
    return 'fade';
  }
  const i = order.indexOf(a ?? ''), j = order.indexOf(b ?? '');
  if (i >= 0 && j >= 0) return j > i ? 'right' : 'left';
  return 'fade';
}

/** The data-enter value for the page wrapper: computed while rendering, so the very first frame of the new page is already animating. */
export function usePageEnter(): { key: string; enter: Enter } {
  const loc = useLocation(); const sections = useSections();
  const prev = useRef(loc.pathname); const last = useRef<{ key: string; enter: Enter }>({ key: loc.pathname, enter: 'none' });
  if (last.current.key !== loc.pathname) {
    let enter: Enter = enterFor(prev.current, loc.pathname, sections.map((s) => s.id), (id) => sections.find((s) => s.id === id)?.pages.map((p) => p.to) ?? []);
    if (skipNext) { enter = 'none'; skipNext = false; }
    else if (morphing) enter = 'none';
    else if (zoomFrom) enter = 'zoom';
    else if (reduceMotion() && enter !== 'none') enter = 'fade';
    last.current = { key: loc.pathname, enter };
    prev.current = loc.pathname;
  }
  return last.current;
}

/* ---------------- tiles that open into their page ----------------
   A card link (a.card or anything with data-morph) grows into the page it opens. Uses the browser's View Transitions when it has them
   (Android Chrome, iPhone Safari 18+), otherwise the new page zooms out of the card's position. */
let morphing = false;
let zoomFrom: { x: number; y: number } | null = null;
/** For the zoom fallback: the point (viewport px) the page grows out of. Read once by the page wrapper. */
export function takeZoomOrigin() { const z = zoomFrom; zoomFrom = null; return z; }

type VTDoc = Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };

export function morphNavigate(from: HTMLElement, to: string, go: NavigateFunction) {
  const r = from.getBoundingClientRect();
  if (reduceMotion()) { go(to); return; }
  const d = document as VTDoc;
  if (typeof d.startViewTransition === 'function') {
    from.style.viewTransitionName = 'morph';
    morphing = true;
    const vt = d.startViewTransition(() => {
      flushSync(() => go(to));
      from.style.viewTransitionName = '';
      const page = document.querySelector<HTMLElement>('.route');
      if (page) page.style.viewTransitionName = 'morph';
    });
    vt.finished.finally(() => {
      morphing = false;
      const page = document.querySelector<HTMLElement>('.route'); if (page) page.style.viewTransitionName = '';
    });
    return;
  }
  zoomFrom = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  go(to);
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
      if (!a.closest('.route') || !(a.matches('.card, [data-morph]'))) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      const to = url.pathname + url.search + url.hash;
      if (url.pathname === location.pathname) return;
      e.preventDefault(); e.stopPropagation();
      morphNavigate(a, to, live.current);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);
}

/** Inline style for the page wrapper when it zooms out of a card (fallback for browsers without View Transitions). */
export function useZoomStyle(enter: Enter, key: string): CSSProperties | undefined {
  const [s, set] = useState<CSSProperties | undefined>();
  useLayoutEffect(() => {
    if (enter !== 'zoom') { set(undefined); return; }
    const z = takeZoomOrigin();
    set(z ? { transformOrigin: `${z.x}px ${z.y + window.scrollY}px` } : undefined);
  }, [enter, key]);
  return s;
}

/* ---------------- small helpers ---------------- */
/** A springy pop on an element (rings, badges, buttons that just changed state). */
export function pop(el: Element | null, scale = 1.14) {
  if (!el || reduceMotion() || typeof (el as HTMLElement).animate !== 'function') return;
  (el as HTMLElement).animate([{ scale: '0.86' }, { scale: String(scale) }, { scale: '1' }], { duration: 380, easing: 'cubic-bezier(.34,1.56,.64,1)' });
}

/** Where a sheet / popup should grow from: the offset from its own centre to the last tap. */
export function originOffset(el: HTMLElement): { x: number; y: number } | null {
  const t = lastTap(); if (!t) return null;
  const r = el.getBoundingClientRect();
  return { x: Math.round(t.x - (r.left + r.width / 2)), y: Math.round(t.y - (r.top + r.height / 2)) };
}

/** A number that counts up (or down) to its new value instead of jumping. Shows the value straight away on first render. */
export function useCountUp(value: number, ms = 520): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current; from.current = value;
    if (start === value) return;
    if (reduceMotion()) { setShown(value); return; }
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
