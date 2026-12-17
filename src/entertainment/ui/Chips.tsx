import { useRef } from 'react';
import { TOPICS, FIN_SUBS, type TopicId, type FinSub } from '../contract';
import { Collapse, useThumb } from '../../components/motion';

/** Topic filter row. `available` limits chips to topics that have items; 'all' is always first. */
export function TopicChips({ value, onChange, available, sub, onSub }: {
  value: TopicId | 'all'; onChange: (t: TopicId | 'all') => void; available?: TopicId[];
  sub?: FinSub | 'all'; onSub?: (s: FinSub | 'all') => void;
}) {
  const topics = TOPICS.filter((t) => !available || available.includes(t.id));
  return (
    <div className="en-chipwrap">
      <div className="en-chiprow" role="group" aria-label="Topic">
        <button type="button" className={value === 'all' ? 'on' : ''} aria-pressed={value === 'all'} onClick={() => onChange('all')}>All</button>
        {topics.map((t) => <button key={t.id} type="button" className={value === t.id ? 'on' : ''} aria-pressed={value === t.id} onClick={() => onChange(t.id)}>{t.label}</button>)}
      </div>
      <Collapse open={value === 'fin' && !!onSub}>
      {onSub && (
        <div className="en-chiprow en-subrow" role="group" aria-label="Finance type">
          <button type="button" className={sub === 'all' || !sub ? 'on' : ''} aria-pressed={sub === 'all' || !sub} onClick={() => onSub('all')}>All finance</button>
          {FIN_SUBS.map((s) => <button key={s.id} type="button" className={sub === s.id ? 'on' : ''} aria-pressed={sub === s.id} onClick={() => onSub(s.id)}>{s.label}</button>)}
        </div>
      )}
      </Collapse>
    </div>
  );
}

/** Two-way segmented control (Mine | Suggested, All mixed | One channel). */
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { id: T; label: string; count?: number }[]; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useThumb(ref, options.findIndex((o) => o.id === value));
  return (
    <div className="en-segmented" role="tablist" aria-label={label} ref={ref}>
      <span className="mo-thumb" aria-hidden />
      {options.map((o) => (
        <button key={o.id} data-thumb type="button" role="tab" aria-selected={value === o.id} className={value === o.id ? 'on' : ''} onClick={() => onChange(o.id)}>
          {o.label}{o.count !== undefined && <span className="en-count">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Placeholder rows shaped like video rows, shown while a list loads. */
export function SkelRows({ n = 3, label }: { n?: number; label?: string }) {
  return (
    <ul className="en-skel" aria-busy="true" aria-label={label}>
      {Array.from({ length: n }, (_, i) => <li key={i} aria-hidden><span /><b><i /><i /></b></li>)}
    </ul>
  );
}
