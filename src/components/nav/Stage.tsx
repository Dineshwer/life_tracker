import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, type Location } from 'react-router-dom';
import { useSections } from '../../lib/nav';
import { DUR, enterFor, reduceMotion, takePendingEnter, type Enter } from '../../lib/motion';

/* The page stage. On a page change the old page stays on screen for a moment and moves out while the new one moves in (both
   together, like iPhone / One UI), instead of vanishing in one frame. The scroll goes back to the top before the new page is
   painted (no jump), and the old page is pinned where it was so it does not jump either.
   A copy of each page is kept when you leave it: the swipe shows it as the preview of the page you are swiping to. */

const cache = new Map<string, HTMLElement>();
/** A static copy of the page at `path` as it looked when you last left it (no ids, not focusable), or null. */
export function pageSnapshot(path: string): HTMLElement | null {
  const c = cache.get(path); return c ? (c.cloneNode(true) as HTMLElement) : null;
}
function remember(path: string, el: HTMLElement | null) {
  const page = el?.firstElementChild as HTMLElement | null; if (!page) return;
  try {
    const copy = page.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    copy.querySelectorAll('input, textarea, select, button, a, [tabindex]').forEach((n) => n.setAttribute('tabindex', '-1'));
    copy.querySelectorAll('iframe, video, canvas').forEach((n) => n.remove());
    cache.set(path, copy);
  } catch { /* ignore */ }
}

interface Layer { loc: Location; enter: Enter }

export function Stage({ render, stageRef }: { render: (loc: Location) => ReactNode; stageRef?: (el: HTMLDivElement | null) => void }) {
  const loc = useLocation(); const sections = useSections();
  const cur = useRef<Layer>({ loc, enter: 'open' });
  const exit = useRef<(Layer & { top: number }) | null>(null);
  const curEl = useRef<HTMLDivElement>(null);
  const [, force] = useState(0);

  if (cur.current.loc.pathname !== loc.pathname) {
    const prev = cur.current.loc.pathname;
    let enter = takePendingEnter() ?? enterFor(prev, loc.pathname, sections.map((s) => s.id), (id) => sections.find((s) => s.id === id)?.pages.map((p) => p.to) ?? []);
    if (reduceMotion() && enter !== 'none' && enter !== 'swipe') enter = 'fade';
    remember(prev, curEl.current);
    exit.current = enter === 'none' || enter === 'swipe' || reduceMotion() ? null : { loc: cur.current.loc, enter, top: typeof window === 'undefined' ? 0 : window.scrollY };
    cur.current = { loc, enter };
  } else if (cur.current.loc !== loc) {
    cur.current = { ...cur.current, loc }; // same page, new ?query: no transition
  }

  const key = loc.pathname;
  useLayoutEffect(() => {
    window.scrollTo(0, 0); // before paint: the new page never shows at the old scroll position
    if (!exit.current) return;
    const t = window.setTimeout(() => { exit.current = null; force((n) => n + 1); }, DUR.slow + 60);
    return () => window.clearTimeout(t);
  }, [key]);

  const x = exit.current; const c = cur.current;
  return (
    <div className="stage" ref={stageRef}>
      {x && (
        <div key={x.loc.pathname} className="route route-exit" data-exit={x.enter} aria-hidden
          style={{ top: -x.top, clipPath: x.top ? `polygon(-100vw ${x.top}px, 200vw ${x.top}px, 200vw 100000px, -100vw 100000px)` : undefined }}>
          {render(x.loc)}
        </div>
      )}
      <div key={c.loc.pathname} ref={curEl} className="route" data-enter={c.enter}>{render(c.loc)}</div>
    </div>
  );
}
