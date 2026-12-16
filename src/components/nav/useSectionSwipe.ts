import { useEffect, useRef, type RefObject } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { haptic } from '../../lib/haptic';
import { sectionOf, useSections } from '../../lib/nav';
import { skipNextEnter } from '../../lib/motion';

/* Swipe sideways on a phone to move to the previous / next section of the bottom bar (in your order). The page follows the finger
   and snaps. Ignored: vertical scrolls (the first clear direction wins), swipes that start within 24 px of a screen edge (the phone's
   own Back gesture), touches on inputs, open sheets, anything marked data-noswipe, and anything inside a sideways-scrolling list. */

const EDGE = 24;
const scrollsSideways = (el: Element | null, stop: Element): boolean => {
  for (let n = el; n && n !== stop; n = n.parentElement) {
    const s = getComputedStyle(n);
    if ((s.overflowX === 'auto' || s.overflowX === 'scroll') && n.scrollWidth > n.clientWidth + 2) return true;
  }
  return false;
};

export function useSectionSwipe(ref: RefObject<HTMLElement>) {
  const sections = useSections(); const loc = useLocation(); const nav = useNavigate();
  const live = useRef({ sections, path: loc.pathname, nav });
  live.current = { sections, path: loc.pathname, nav };

  useEffect(() => {
    const el = ref.current; if (!el) return;
    if (typeof window === 'undefined' || !('ontouchstart' in window)) return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let x0 = 0, y0 = 0, t0 = 0, dx = 0, mode: 'idle' | 'x' | 'y' | 'off' = 'off';
    let target = -1; // index of the next section
    const set = (x: number, ms = 0) => { el.style.transition = ms ? `transform ${ms}ms cubic-bezier(.2,.7,.2,1), opacity ${ms}ms` : 'none'; el.style.transform = x ? `translateX(${x}px)` : ''; el.style.opacity = x ? String(Math.max(.55, 1 - Math.abs(x) / innerWidth)) : ''; };

    const onStart = (e: TouchEvent) => {
      mode = 'off';
      if (e.touches.length !== 1 || innerWidth >= 860) return;
      const t = e.touches[0]; const tgt = e.target as Element | null;
      if (t.clientX < EDGE || t.clientX > innerWidth - EDGE) return;
      if (!tgt || tgt.closest('input, textarea, select, [contenteditable], .sheet-scrim, [data-noswipe], iframe, video')) return;
      if (scrollsSideways(tgt, el)) return;
      const cur = sectionOf(live.current.path);
      if (!cur || cur === 'me') return;
      x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); dx = 0; mode = 'idle';
    };
    const onMove = (e: TouchEvent) => {
      if (mode === 'off' || mode === 'y') return;
      const t = e.touches[0]; const ddx = t.clientX - x0, ddy = t.clientY - y0;
      if (mode === 'idle') {
        if (Math.abs(ddy) > 10 && Math.abs(ddy) >= Math.abs(ddx)) { mode = 'y'; return; }
        if (Math.abs(ddx) > 14 && Math.abs(ddx) > Math.abs(ddy) * 1.4) mode = 'x'; else return;
      }
      const { sections: ss, path } = live.current;
      const i = ss.findIndex((s) => s.id === sectionOf(path));
      target = ddx < 0 ? i + 1 : i - 1;
      const edge = target < 0 || target >= ss.length;
      dx = ddx;
      set(edge ? ddx * 0.2 : ddx * 0.85);
    };
    const onEnd = () => {
      if (mode !== 'x') { mode = 'off'; return; }
      mode = 'off';
      const { sections: ss, nav: go } = live.current;
      const fast = Math.abs(dx) / Math.max(1, Date.now() - t0) > 0.5 && Math.abs(dx) > 40;
      if (target >= 0 && target < ss.length && (Math.abs(dx) > innerWidth * 0.22 || fast)) {
        const dir = dx < 0 ? -1 : 1;
        if (reduce) { set(0); skipNextEnter(); go(ss[target].pages[0].to); haptic(); return; }
        set(dir * innerWidth * 0.5, 120);
        window.setTimeout(() => {
          skipNextEnter(); go(ss[target].pages[0].to); haptic();
          set(-dir * innerWidth * 0.3); // the new page comes in from the other side
          requestAnimationFrame(() => requestAnimationFrame(() => set(0, 180)));
          window.setTimeout(() => { el.style.transition = ''; }, 220);
        }, 120);
      } else {
        set(0, 160);
      }
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: true });
    el.addEventListener('touchend', onEnd, { passive: true });
    el.addEventListener('touchcancel', onEnd, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onStart); el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd); el.removeEventListener('touchcancel', onEnd);
      el.style.transform = ''; el.style.opacity = ''; el.style.transition = '';
    };
  }, [ref]);
}
