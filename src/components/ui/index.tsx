import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { originOffset, pop, reduceMotion } from '../../lib/motion';
import { IconCheck } from '../icons';
import './ui.css';

export function Button({ variant = 'solid', className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'solid' | 'ghost' | 'text' }) {
  return <button {...p} className={`btn btn-${variant} ${className}`} />;
}

/** Circular check: empty ring, half = minimum version, full = done. */
export function Ring({ state, onClick, label, color = 'var(--accent)' }: { state: 'none' | 'min' | 'full'; onClick?: () => void; label: string; color?: string }) {
  return (
    <button className={`ring ring-${state}`} style={{ ['--c' as string]: color }} onClick={(e) => { const el = e.currentTarget; el.dataset.just = '1'; pop(el, 1.18); window.setTimeout(() => { delete el.dataset.just; }, 500); onClick?.(); }} aria-label={label} aria-pressed={state !== 'none'}>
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

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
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
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('popstate', onPop);
      if (pushed && (window.history.state as { ledgerSheet?: number } | null)?.ledgerSheet === id) window.history.back();
    };
  }, [open]);
  // keep the sheet on screen for a moment after it closes so it can shrink back towards where it came from
  const [shown, setShown] = useState(open);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (open) { setShown(true); setClosing(false); return; }
    if (!shown) return;
    if (reduceMotion()) { setShown(false); return; }
    setClosing(true);
    const t = window.setTimeout(() => { setShown(false); setClosing(false); }, 190);
    return () => window.clearTimeout(t);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const sheetRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open || !sheetRef.current) return;
    const o = originOffset(sheetRef.current);
    if (o) { sheetRef.current.style.setProperty('--fx', `${o.x}px`); sheetRef.current.style.setProperty('--fy', `${o.y}px`); sheetRef.current.dataset.origin = '1'; }
  }, [open]);
  if (!open && !shown) return null;
  return (
    <div className={`sheet-scrim${closing ? ' closing' : ''}`} onClick={onClose} aria-hidden={closing || undefined}>
      <div className="sheet" ref={sheetRef} role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h2 className="display">{title}</h2><Button variant="text" onClick={onClose}>Close</Button></div>
        {children}
      </div>
    </div>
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
