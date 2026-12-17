import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ImgHTMLAttributes, type ReactNode, type RefObject } from 'react';
import { DUR, reduceMotion, useAfterFirstFrame, useCountUp } from '../../lib/motion';

/* Shared motion building blocks. Use these instead of page-specific keyframes so everything moves the same way.
   - <Collapse open>        anything that opens/closes or appears/disappears in the flow (no height jump)
   - <Swap k>               content that is replaced in place (a label, a number, a view): a short cross-fade + 4px rise
   - <Num value>            a number that counts to its new value, with tabular digits
   - useThumb(ref, index)   a sliding highlight under the chosen item of a segmented control / tab row
   - <FadeImg>              an image that fades in when loaded instead of popping
   - <Defer>                heavy parts that can render one frame after the page starts moving
   - .enter (CSS)           the one soft entrance for page content: style={{ ['--i']: n }} staggers (capped)
   Lists: useListPresence + useFlip from lib/motion. */

/** Opens and closes smoothly (height + fade). Keeps its last content while closing. */
export function Collapse({ open, children, className = '', style, id }: { open: boolean; children: ReactNode; className?: string; style?: CSSProperties; id?: string }) {
  const last = useRef(children); if (open) last.current = children;
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) { setMounted(true); return; }
    const t = window.setTimeout(() => setMounted(false), reduceMotion() ? 0 : DUR.mid + 40);
    return () => window.clearTimeout(t);
  }, [open]);
  // open in the frame after mounting so the transition runs from closed
  const [shown, setShown] = useState(open);
  useEffect(() => {
    if (!open) { setShown(false); return; }
    if (shown) return;
    if (reduceMotion()) { setShown(true); return; } // no animation wanted: open in the same frame
    // one frame closed, then open, so the height transition runs (already-mounted content opens straight away below)
    const r = requestAnimationFrame(() => setShown(true)); return () => cancelAnimationFrame(r);
  }, [open, shown]);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = box.current; if (!el) return; if (open) el.removeAttribute('inert'); else el.setAttribute('inert', ''); }, [open]);
  return (
    <div ref={box} className={`mo-collapse${open && (shown || reduceMotion()) ? ' open' : ''} ${className}`} style={style} id={id} aria-hidden={!open || undefined}>
      <div className="mo-collapse-in">{mounted || open ? (open ? children : last.current) : null}</div>
    </div>
  );
}

/** Replaced content fades in (and rises 4px) when `k` changes. */
export function Swap({ k, children, className = '', as: Tag = 'div' }: { k: string | number; children: ReactNode; className?: string; as?: 'div' | 'span' }) {
  const first = useRef(true); const prev = useRef(k);
  const animate = !first.current && prev.current !== k;
  first.current = false; prev.current = k;
  return <Tag key={k} className={`${animate ? 'mo-swap ' : ''}${className}`}>{children}</Tag>;
}

/** A number that counts up/down to its new value. */
export function Num({ value, format, className = '' }: { value: number; format?: (n: number) => string; className?: string }) {
  const n = useCountUp(value);
  return <span className={`mo-num ${className}`}>{format ? format(n) : n}</span>;
}

/** A sliding highlight: put an element with class `mo-thumb` inside `ref`, give each option `data-thumb`,
    and pass the active index. The thumb glides (transform only) to the active option. */
export function useThumb(ref: RefObject<HTMLElement>, index: number) {
  useLayoutEffect(() => {
    const box = ref.current; if (!box) return;
    const place = () => {
      const opts = box.querySelectorAll<HTMLElement>('[data-thumb]'); const el = opts[index];
      if (!el) { box.style.setProperty('--thumb-o', '0'); return; }
      box.style.setProperty('--thumb-x', `${el.offsetLeft}px`); box.style.setProperty('--thumb-y', `${el.offsetTop}px`);
      box.style.setProperty('--thumb-w', `${el.offsetWidth}px`); box.style.setProperty('--thumb-h', `${el.offsetHeight}px`);
      box.style.setProperty('--thumb-o', '1');
    };
    place();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null; ro?.observe(box);
    return () => ro?.disconnect();
  }, [ref, index]);
}

/** An image that fades in once loaded (keeps the placeholder background until then). */
export function FadeImg({ className = '', onLoad, ...p }: ImgHTMLAttributes<HTMLImageElement>) {
  const [ok, setOk] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => { setOk(!!ref.current?.complete && (ref.current?.naturalWidth ?? 0) > 0); }, [p.src]);
  return <img ref={ref} {...p} className={`mo-img${ok ? ' loaded' : ''} ${className}`} onLoad={(e) => { setOk(true); onLoad?.(e); }} />;
}

/** Renders children one frame after mount, or `after` ms later (e.g. DUR.slow: once the page has finished sliding in),
    so the page can start moving first. Shows `fallback` (or an empty box of `minHeight`) until then. */
export function Defer({ children, minHeight, after, fallback }: { children: ReactNode; minHeight?: number; after?: number; fallback?: ReactNode }) {
  const frame = useAfterFirstFrame();
  const [late, setLate] = useState(!after);
  useEffect(() => { if (!after) return; const t = window.setTimeout(() => setLate(true), after); return () => window.clearTimeout(t); }, [after]);
  return frame && late ? <>{children}</> : <>{fallback ?? <div style={{ minHeight }} aria-hidden />}</>;
}
