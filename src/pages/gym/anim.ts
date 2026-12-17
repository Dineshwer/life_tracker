import { DUR, pop, reduceMotion } from '../../lib/motion';

/* Gym motion helpers. Auto-advance never jumps: the finished row closes first, then the next one opens and is brought into view. */

/** Close every row, then (a beat later) open the first unfinished one (`undefined`) and scroll it into view if needed. */
export function advance(setOpen: (v: string | null | undefined) => void) {
  if (reduceMotion()) { setOpen(undefined); return; }
  setOpen(null);
  window.setTimeout(() => {
    setOpen(undefined);
    window.setTimeout(() => {
      document.querySelector<HTMLElement>('.route:not(.route-exit) .acc-row.open')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, DUR.mid);
  }, 140);
}

/** Pop the element marked data-pop="<id>" once it has re-rendered (a step dot turning into ✓, a stepper value). */
export function popId(id: string, scale = 1.18) {
  requestAnimationFrame(() => pop(document.querySelector(`.route:not(.route-exit) [data-pop="${CSS.escape(id)}"]`), scale));
}
