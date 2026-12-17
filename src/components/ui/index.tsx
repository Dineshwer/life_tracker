import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { pop, reduceMotion } from '../../lib/motion';
import { IconCheck } from '../icons';
import './ui.css';

export function Button({ variant = 'solid', className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'solid' | 'ghost' | 'text' }) {
  return <button {...p} className={`btn btn-${variant} ${className}`} />;
}

/** Circular check: empty ring, half = minimum version, full = done. */
export function Ring({ state, onClick, label, color = 'var(--accent)' }: { state: 'none' | 'min' | 'full'; onClick?: () => void; label: string; color?: string }) {
  return (
    <button className={`ring ring-${state}`} style={{ ['--c' as string]: color }} onClick={(e) => { const el = e.currentTarget; onClick?.(); requestAnimationFrame(() => { el.dataset.just = '1'; pop(el, 1.15); window.setTimeout(() => { delete el.dataset.just; }, 500); }); }} aria-label={label} aria-pressed={state !== 'none'}>
      {state === 'full' && <IconCheck size={14} />}
      {state === 'min' && <span className="ring-half" />}
    </button>
  );
}

export function Bar({ pct, color = 'var(--accent)', height = 2 }: { pct: number; color?: string; height?: number }) {
  return (
    <div className="bar" style={{ height }} role="progressbar" aria-valuenow={Math.round(pct * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className="bar-fill" style={{ width: `${Math.min(1, Math.max(0, pct)) * 100}%`, background: color }} />
    </div>
  );
}

export function SectionHeader({ label, right }: { label: string; right?: ReactNode }) {
  return (
    <div className="section-header">
      <span className="label">{label}</span>
      <span className="section-rule" />
      {right && <span className="label">{right}</span>}
    </div>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="stat">
      <div className="label">{label}</div>
      <div className="display stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

let sheetSeq = 0;
let openSheets = 0;
const lockScroll = (on: boolean) => {
  openSheets = Math.max(0, openSheets + (on ? 1 : -1));
  document.documentElement.classList.toggle('sheet-open', openSheets > 0); // the page behind does not scroll (and the bar does not flicker)
};

/** A bottom sheet (a side panel on desktop). Slides up, has a handle, and can be dragged down to close; the page behind is locked.
    Rendered into <body> so a moving page can never misplace it. Keeps its last content while it slides away. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const last = useRef({ title, children });
  if (open) last.current = { title, children };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  // The phone's back button closes the sheet instead of leaving the page: an open sheet owns one history entry (same URL).
  // Closing it any other way removes that entry again. A sheet whose entry is still current stays open when an inner sheet is closed by Back.
  useEffect(() => {
    if (!open) return;
    const id = ++sheetSeq;
    let pushed = false;
    const t = window.setTimeout(() => { window.history.pushState({ ...(window.history.state ?? {}), ledgerSheet: id }, ''); pushed = true; }, 0);
    const onPop = () => { if ((window.history.state as { ledgerSheet?: number } | null)?.ledgerSheet !== id) closeRef.current(); };
    window.addEventListener('popstate', onPop);
    lockScroll(true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('popstate', onPop);
      lockScroll(false);
      if (pushed && (window.history.state as { ledgerSheet?: number } | null)?.ledgerSheet === id) window.history.back();
    };
  }, [open]);
  // stay on screen while sliding away
  const [shown, setShown] = useState(open);
  const [closing, setClosing] = useState(false);
  const dragged = useRef(false);
  useEffect(() => {
    if (open) { setShown(true); setClosing(false); dragged.current = false; return; }
    if (!shown) return;
    if (reduceMotion() || dragged.current) { setShown(false); return; }
    setClosing(true);
    const t = window.setTimeout(() => { setShown(false); setClosing(false); }, 260);
    return () => window.clearTimeout(t);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // drag down to close: from the handle / header anywhere, or from the content when it is scrolled to the top
  const sheetRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sheetRef.current; if (!open || !el) return;
    let y0 = 0, dy = 0, t0 = 0, active = false, decided = false;
    const set = (y: number, ms = 0) => {
      el.style.transition = ms ? `transform ${ms}ms cubic-bezier(.32,.72,0,1)` : 'none';
      el.style.transform = y ? `translate3d(0,${y}px,0)` : '';
      const sc = scrimRef.current; if (sc) { sc.style.transition = ms ? `opacity ${ms}ms ease` : 'none'; sc.style.opacity = y ? String(Math.max(0, 1 - y / el.offsetHeight)) : ''; }
    };
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || window.innerWidth >= 860) return;
      const tg = e.target as Element;
      const onHandle = !!tg.closest('.sheet-grab, .sheet-head');
      if (!onHandle && (el.scrollTop > 0 || tg.closest('input, textarea, select, [contenteditable], [data-noswipe]'))) return;
      y0 = e.touches[0].clientY; dy = 0; t0 = performance.now(); active = true; decided = onHandle;
    };
    const onMove = (e: TouchEvent) => {
      if (!active) return;
      dy = e.touches[0].clientY - y0;
      if (!decided) { if (Math.abs(dy) < 6) return; if (dy < 0 || el.scrollTop > 0) { active = false; return; } decided = true; }
      if (e.cancelable) e.preventDefault();
      set(dy > 0 ? dy : dy * 0.15);
    };
    const onEnd = () => {
      if (!active) return; active = false; if (!decided) return;
      const v = dy / Math.max(1, performance.now() - t0);
      if (dy > el.offsetHeight * 0.3 || (v > 0.5 && dy > 24)) {
        dragged.current = true;
        set(el.offsetHeight + 40, 220);
        window.setTimeout(() => closeRef.current(), 200);
      } else set(0, 300);
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd, { passive: true });
    el.addEventListener('touchcancel', onEnd, { passive: true });
    return () => { el.removeEventListener('touchstart', onStart); el.removeEventListener('touchmove', onMove); el.removeEventListener('touchend', onEnd); el.removeEventListener('touchcancel', onEnd); };
  }, [open, shown]);

  if (!open && !shown) return null;
  const c = open ? { title, children } : last.current;
  return createPortal(
    <div className={`sheet-scrim${closing ? ' closing' : ''}`} ref={scrimRef} onClick={onClose} aria-hidden={closing || undefined}>
      <div className="sheet" ref={sheetRef} role="dialog" aria-modal="true" aria-label={c.title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grab" aria-hidden />
        <div className="sheet-head"><h2 className="display">{c.title}</h2><Button variant="text" onClick={onClose}>Close</Button></div>
        {c.children}
      </div>
    </div>,
    document.body,
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span className="label">{label}</span>{children}</label>;
}

export function Page({ title, kicker, actions, children }: { title: string; kicker?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="page">
      <header className="page-head">
        <div>{kicker && <div className="label">{kicker}</div>}<h1 className="display page-title">{title}</h1></div>
        {actions}
      </header>
      {children}
    </div>
  );
}
