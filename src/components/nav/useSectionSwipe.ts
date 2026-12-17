import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { sectionOf, useSections, type Section } from '../../lib/nav';
import { DUR, IOS, setNextEnter } from '../../lib/motion';
import { pageSnapshot } from './Stage';

/* Swipe sideways on a phone to move to the previous / next section of the bottom bar (in your order).
   While you drag, the page follows your finger 1:1 and a preview of the next section comes in beside it: the page as you last
   left it, or a light outline (title + cards) if you have not opened it yet. Let go past a quarter of the screen, or flick, and
   both glide the rest of the way at your speed; otherwise they spring back. At the first / last section it resists like iOS.
   Ignored: vertical scrolls (the first clear direction wins), swipes that start within 24 px of a screen edge (the phone's own
   Back gesture), touches on inputs, open sheets, anything marked data-noswipe, and anything inside a sideways-scrolling list.
   The top bar and bottom bar stay still: only the page stage moves. */

const EDGE = 24;
const scrollsSideways = (el: Element | null, stop: Element): boolean => {
  for (let n = el; n && n !== stop; n = n.parentElement) {
    const s = getComputedStyle(n);
    if ((s.overflowX === 'auto' || s.overflowX === 'scroll') && n.scrollWidth > n.clientWidth + 2) return true;
  }
  return false;
};
const rubber = (x: number, w: number) => Math.sign(x) * (1 - 1 / (Math.abs(x) * 0.55 / w + 1)) * w;

function outline(s: Section): HTMLElement {
  const g = document.createElement('div'); g.className = 'page ghost-outline';
  const h = document.createElement('h1'); h.className = 'display page-title'; h.textContent = s.pages[0].label;
  g.appendChild(h);
  for (let i = 0; i < 4; i++) { const c = document.createElement('div'); c.className = 'card ghost-card'; c.style.height = `${[180, 120, 150, 110][i]}px`; g.appendChild(c); }
  return g;
}

export function useSectionSwipe(main: HTMLElement | null, stage: HTMLElement | null) {
  const sections = useSections(); const loc = useLocation(); const nav = useNavigate();
  const live = useRef({ sections, path: loc.pathname, nav });
  live.current = { sections, path: loc.pathname, nav };

  useEffect(() => {
    if (!main || !stage) return;
    if (typeof window === 'undefined' || !('ontouchstart' in window)) return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let x0 = 0, y0 = 0, dx = 0, mode: 'idle' | 'x' | 'y' | 'off' | 'settling' = 'off';
    let samples: { x: number; t: number }[] = [];
    let target: Section | null = null; let dir = 0; let ghost: HTMLElement | null = null; let W = 0;

    const place = (x: number, ms = 0, ease = IOS) => {
      const tr = ms ? `transform ${ms}ms ${ease}` : 'none';
      stage.style.transition = tr; stage.style.transform = x ? `translate3d(${x}px,0,0)` : '';
      if (ghost) { ghost.style.transition = tr; ghost.style.transform = `translate3d(${x + dir * W}px,0,0)`; }
    };
    const dropGhost = (fade = false) => {
      const g = ghost; ghost = null; if (!g) return;
      if (!fade) { g.remove(); return; }
      g.style.transition = `opacity ${DUR.fast}ms ease`; g.style.opacity = '0';
      window.setTimeout(() => g.remove(), DUR.fast + 30);
    };
    const makeGhost = (s: Section) => {
      const r = stage.getBoundingClientRect(); W = r.width + Math.max(16, (innerWidth - r.width) / 2);
      const g = document.createElement('div'); g.className = 'swipe-ghost'; g.setAttribute('aria-hidden', 'true');
      g.style.left = `${r.left}px`; g.style.width = `${r.width}px`; g.style.top = `${Math.max(0, r.top)}px`;
      g.appendChild(pageSnapshot(s.pages[0].to) ?? outline(s));
      document.body.appendChild(g);
      return g;
    };

    const onStart = (e: TouchEvent) => {
      if (mode === 'settling') return;
      mode = 'off';
      if (e.touches.length !== 1 || innerWidth >= 860) return;
      const t = e.touches[0]; const tgt = e.target as Element | null;
      if (t.clientX < EDGE || t.clientX > innerWidth - EDGE) return;
      if (!tgt || tgt.closest('input, textarea, select, [contenteditable], .sheet-scrim, [data-noswipe], iframe, video')) return;
      if (scrollsSideways(tgt, main)) return;
      const cur = sectionOf(live.current.path);
      if (!cur || cur === 'me') return;
      x0 = t.clientX; y0 = t.clientY; dx = 0; samples = [{ x: x0, t: performance.now() }]; mode = 'idle';
    };
    const onMove = (e: TouchEvent) => {
      if (mode !== 'idle' && mode !== 'x') return;
      const t = e.touches[0]; const ddx = t.clientX - x0, ddy = t.clientY - y0;
      if (mode === 'idle') {
        if (Math.abs(ddy) > 10 && Math.abs(ddy) >= Math.abs(ddx)) { mode = 'y'; return; }
        if (Math.abs(ddx) > 12 && Math.abs(ddx) > Math.abs(ddy) * 1.3) {
          mode = 'x';
          const { sections: ss, path } = live.current; const i = ss.findIndex((s) => s.id === sectionOf(path));
          dir = ddx < 0 ? 1 : -1; target = ss[i + dir] ?? null;
          const r = stage.getBoundingClientRect(); W = r.width + Math.max(16, (innerWidth - r.width) / 2); // always: the commit distance depends on it
          ghost = target && !reduce ? makeGhost(target) : null;
          stage.style.willChange = 'transform';
          x0 = t.clientX; // start following from here, so there is no jump at the moment the swipe is recognised
        } else return;
      }
      if (e.cancelable) e.preventDefault(); // a sideways drag never scrolls the page at the same time
      dx = t.clientX - x0;
      const now = performance.now(); samples.push({ x: t.clientX, t: now }); while (samples.length > 2 && now - samples[0].t > 90) samples.shift();
      // dragging back past the start towards the other side: no preview there, just resistance
      const towards = dx < 0 ? 1 : -1;
      place(target && towards === dir ? dx : rubber(dx, W));
    };
    const finish = (commit: boolean) => {
      const { nav: go } = live.current;
      if (!commit || !target) {
        mode = 'settling'; place(0, DUR.mid);
        window.setTimeout(() => { dropGhost(); stage.style.transition = ''; stage.style.willChange = ''; mode = 'off'; }, DUR.mid + 20);
        return;
      }
      const to = target.pages[0].to;
      if (reduce) { place(0); dropGhost(); setNextEnter('fade'); go(to); mode = 'off'; return; }
      const s0 = samples[0], s1 = samples[samples.length - 1];
      const v = Math.abs((s1.x - s0.x) / Math.max(1, s1.t - s0.t)); // px per ms at release
      const left = W - Math.abs(dx);
      const ms = Math.round(Math.min(DUR.slow, Math.max(180, v > 0.1 ? left / v * 1.6 : DUR.slow)));
      mode = 'settling';
      place(-dir * W, ms);
      window.setTimeout(() => {
        setNextEnter('swipe'); go(to);
        stage.style.transition = 'none'; stage.style.transform = ''; stage.style.willChange = '';
        // the real page is now where the preview was: fade the preview off it
        requestAnimationFrame(() => { dropGhost(true); mode = 'off'; });
      }, ms);
    };
    const onEnd = () => {
      if (mode !== 'x') { if (mode !== 'settling') mode = 'off'; return; }
      const s0 = samples[0], s1 = samples[samples.length - 1];
      const v = (s1.x - s0.x) / Math.max(1, s1.t - s0.t);
      const flick = Math.abs(v) > 0.45 && Math.sign(v) === -dir && Math.abs(dx) > 30;
      const far = Math.abs(dx) > W * 0.25 && Math.sign(dx) === -dir;
      finish(!!target && (flick || far));
    };
    const onCancel = () => { if (mode === 'x') finish(false); else if (mode !== 'settling') mode = 'off'; };
    main.addEventListener('touchstart', onStart, { passive: true });
    main.addEventListener('touchmove', onMove, { passive: false });
    main.addEventListener('touchend', onEnd, { passive: true });
    main.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      main.removeEventListener('touchstart', onStart); main.removeEventListener('touchmove', onMove);
      main.removeEventListener('touchend', onEnd); main.removeEventListener('touchcancel', onCancel);
      stage.style.transform = ''; stage.style.transition = ''; stage.style.willChange = ''; dropGhost();
    };
  }, [main, stage]);
}
