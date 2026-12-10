import { useState, type CSSProperties, type ReactNode } from 'react';

const OPEN_KEY = 'ledger-together-open';
const loadOpen = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(OPEN_KEY) ?? '{}') ?? {}; } catch { return {}; } };

/** A titled, collapsible module. The header is one 44px button; the open state is remembered on this device. */
export function Section({ id, title, meta, defaultOpen = true, order, children, className = '' }: { id: string; title: string; meta?: ReactNode; defaultOpen?: boolean; order: number; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(() => loadOpen()[id] ?? defaultOpen);
  const toggle = () => {
    const next = !open; setOpen(next);
    try { localStorage.setItem(OPEN_KEY, JSON.stringify({ ...loadOpen(), [id]: next })); } catch { /* private mode */ }
  };
  return (
    <section className={`tg-sec ${className}`} style={{ order } as CSSProperties} data-sec={id} aria-labelledby={`tg-h-${id}`}>
      <h2 className="tg-sec-h" id={`tg-h-${id}`}>
        <button type="button" className="tg-sec-btn" aria-expanded={open} aria-controls={`tg-b-${id}`} onClick={toggle}>
          <span className="label tg-sec-title">{title}</span>
          <span className="tg-sec-rule" />
          {meta !== undefined && <span className="tg-sec-meta">{meta}</span>}
          <span className="tg-chev" aria-hidden />
        </button>
      </h2>
      {open && <div className="tg-sec-body" id={`tg-b-${id}`}>{children}</div>}
    </section>
  );
}

/** Two small initials, used to show who did a thing. */
export function Who({ name, on, you }: { name: string; on: boolean; you?: boolean }) {
  return <span role="img" className={`tg-who${on ? ' on' : ''}${you ? ' you' : ''}`} title={`${name}: ${on ? 'done' : 'not yet'}`} aria-label={`${name}: ${on ? 'done' : 'not yet'}`}>{name.slice(0, 1).toUpperCase()}</span>;
}
