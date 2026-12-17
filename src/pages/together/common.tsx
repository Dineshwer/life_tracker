import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { DUR, pop, reduceMotion } from '../../lib/motion';

const OPEN_KEY = 'ledger-together-open';
const loadOpen = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(OPEN_KEY) ?? '{}') ?? {}; } catch { return {}; } };

/** A titled, collapsible module. The header is one 44px button; the open state is remembered on this device.
    The body opens and closes smoothly (height + fade) and the module comes in with the page's one soft entrance. */
export function Section({ id, title, meta, defaultOpen = true, order, children, className = '' }: { id: string; title: string; meta?: ReactNode; defaultOpen?: boolean; order: number; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(() => loadOpen()[id] ?? defaultOpen);
  const toggle = () => {
    const next = !open; setOpen(next);
    try { localStorage.setItem(OPEN_KEY, JSON.stringify({ ...loadOpen(), [id]: next })); } catch { /* private mode */ }
  };
  return (
    <section className={`tg-sec enter ${className}`} style={{ order, ['--i' as string]: Math.min(5, Math.round(order / 10)) } as CSSProperties} data-sec={id} aria-labelledby={`tg-h-${id}`}>
      <h2 className="tg-sec-h" id={`tg-h-${id}`}>
        <button type="button" className="tg-sec-btn" aria-expanded={open} aria-controls={`tg-b-${id}`} onClick={toggle}>
          <span className="label tg-sec-title">{title}</span>
          <span className="tg-sec-rule" />
          {meta !== undefined && <span className="tg-sec-meta">{meta}</span>}
          <span className="tg-chev" aria-hidden />
        </button>
      </h2>
      <Fold open={open} id={`tg-b-${id}`}><div className="tg-sec-body">{children}</div></Fold>
    </section>
  );
}

/** Opens and closes the section body (height + fade, the shared .mo-collapse styles). Unlike <Collapse> it opens in the same
    render, not a frame later: the box is always in the page, so the height transition still starts from closed, and a page that
    is measured right after a tap sees the section fully open. Keeps the last content on screen while closing. */
function Fold({ open, id, children }: { open: boolean; id: string; children: ReactNode }) {
  const last = useRef(children); if (open) last.current = children;
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) { setMounted(true); return; }
    const t = window.setTimeout(() => setMounted(false), reduceMotion() ? 0 : DUR.mid + 40);
    return () => window.clearTimeout(t);
  }, [open]);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = box.current; if (!el) return; if (open) el.removeAttribute('inert'); else el.setAttribute('inert', ''); }, [open]);
  return (
    <div ref={box} className={`mo-collapse${open ? ' open' : ''}`} id={id} aria-hidden={!open || undefined}>
      <div className="mo-collapse-in">{open ? children : mounted ? last.current : null}</div>
    </div>
  );
}

/** Two small initials, used to show who did a thing. Pops when it turns on. */
export function Who({ name, on, you }: { name: string; on: boolean; you?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const was = useRef(on);
  useEffect(() => { if (on && !was.current) pop(ref.current, 1.2); was.current = on; }, [on]);
  return <span ref={ref} role="img" className={`tg-who${on ? ' on' : ''}${you ? ' you' : ''}`} title={`${name}: ${on ? 'done' : 'not yet'}`} aria-label={`${name}: ${on ? 'done' : 'not yet'}`}>{name.slice(0, 1).toUpperCase()}</span>;
}

