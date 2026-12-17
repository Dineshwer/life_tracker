import { useMemo, useRef, useState } from 'react';
import { Collapse, Num, Swap } from '../../components/motion';
import { useFlip } from '../../lib/motion';
import { IconClose, IconPlus } from '../../components/icons';
import { uid } from '../../store';
import { today } from '../../lib/dates';
import { isRehabPlan, programPlan, programPlanB, programPlanRehab, type Plan, type PlanExercise, type PlanSession, type Unit } from './lib';
import { TARGETS, scaleForWeek } from './program';
import { DemoThumb } from './demos';
import { agoText, analyse, dayDiff, type PlanKey } from './rotation';
import { planStartDate, restartPlan, useGymLog } from './useGymState';
import './plan.css';

const KIND: Record<string, string> = { workout: 'Lifting', mobility: 'Mobility', free: 'Free day' };
const split = (t?: string) => { const i = t?.indexOf(' · ') ?? -1; return i < 0 ? [t ?? '', ''] : [t!.slice(0, i), t!.slice(i + 3)]; };

/** The two programs Plan A can run. Switching replaces Plan A and restarts it at week 1. */
const PROGRAMS = [
  { id: 'strength', name: 'Strength and skills (7-day)', line: 'Heavy lifting, calisthenics skills and two long mobility days.', make: programPlan },
  { id: 'rehab', name: 'Rehab first: beginner (draft)', line: 'Neck and upper-back rehab first, light full-body strength, the first push-up and pull-up.', make: programPlanRehab },
] as const;
type ProgId = (typeof PROGRAMS)[number]['id'];

const BLURB: Record<PlanKey, { name: string; line: string }> = {
  A: { name: 'Plan A', line: '4 lifting sessions and 2 mobility sessions in a rotating cycle, plus an optional free day.' },
  B: { name: 'Plan B', line: 'One muscle group a day from an 8-day rotation (a rep total within a time cap), with tendon and mobility work every day.' },
};

export default function PlanTab({ plan, setPlan, mode, setMode, onDemo, onOpenLog }: {
  plan: Plan; setPlan: (p: Plan) => void; mode: PlanKey; setMode: (m: PlanKey) => void;
  onDemo: (k: string) => void; onOpenLog: () => void;
}) {
  const { entries } = useGymLog();
  const date = today();
  const start = planStartDate(mode);
  const week = Math.max(1, Math.floor(dayDiff(start, date) / 7) + 1);
  const cycle = useMemo(() => plan.sessions.filter((s) => s.kind !== 'free'), [plan]);
  const free = plan.sessions.find((s) => s.kind === 'free');
  const an = useMemo(() => analyse(cycle.map((s) => ({ id: s.id, name: s.name })), entries, mode, date, start), [cycle, entries, mode, date, start]);
  const [open, setOpen] = useState<string | null>(null);
  const [edit, setEdit] = useState(false);
  const tgt = TARGETS[Math.min(12, week) - 1];
  const rehab = mode === 'A' && isRehabPlan(plan);
  const prog: ProgId = rehab ? 'rehab' : 'strength';
  const switchTo = (id: ProgId) => {
    if (id === prog) return;
    const p = PROGRAMS.find((x) => x.id === id)!;
    if (!window.confirm(`Switch Plan A to "${p.name}"? It replaces Plan A (your edits to it are lost) and restarts it at week 1.`)) return;
    setPlan(p.make()); restartPlan('A');
  };
  // sessions and exercises that are added fade in; the rest glide to their new places
  const boxRef = useRef<HTMLDivElement>(null);
  useFlip(boxRef, plan.sessions.map((x) => `${x.id}:${x.exercises.map((e) => e.id).join(',')}`).join('|') + (edit ? ':e' : ''));
  const lineA = rehab ? '3 light full-body sessions and 1 rehab day in a rotating cycle. Rehab comes first, every day.' : BLURB.A.line;

  const patch = (id: string, f: (s: PlanSession) => PlanSession) => setPlan({ sessions: plan.sessions.map((s) => (s.id === id ? f(s) : s)) });
  const patchEx = (sid: string, eid: string, p: Partial<PlanExercise>) => patch(sid, (s) => ({ ...s, exercises: s.exercises.map((e) => (e.id === eid ? { ...e, ...p } : e)) }));
  const reset = () => { if (window.confirm(`Replace Plan ${mode} with the original program? Your edits to it will be lost.`)) setPlan(mode === 'A' ? (rehab ? programPlanRehab() : programPlan()) : programPlanB()); };

  const row = (s: PlanSession, i: number | null) => {
    const st = an.statuses.find((x) => x.id === s.id);
    const isNext = an.next === s.id;
    const isOpen = open === s.id;
    return (
      <li key={s.id} data-flip={s.id} className={`cy-row ${isOpen ? 'open' : ''} ${isNext ? 'next' : ''}`}>
        <button className="cy-h" onClick={() => setOpen(isOpen ? null : s.id)} aria-expanded={isOpen}>
          <span className="cy-i mono">{i === null ? '–' : String(i + 1).padStart(2, '0')}</span>
          <span className="cy-main">
            <span className="cy-name">{s.name}{isNext && <span className="cy-tag now">{an.locked ? 'locked next' : 'up next'}</span>}{st?.overdue && <span className="cy-tag warn">overdue</span>}</span>
            <span className="cy-sub">{KIND[s.kind ?? 'workout']}{s.target ? ` · ${s.target.reps} reps in ${s.target.minutes} min` : ''}{st ? ` · ${st.neverDone ? 'not done yet' : `last ${agoText(st.daysSince)}`}` : ''}</span>
          </span>
          {st && <span className="cy-meter" aria-hidden title={`${st.sessionsSince} of ${an.limits.sessions} sessions, ${st.daysSince} of ${an.limits.days} days`}><i style={{ ['--p' as string]: Math.min(1, st.pressure) }} className={st.overdue ? 'warn' : ''} /></span>}
          <span className="cy-chev" aria-hidden>+</span>
        </button>
        <Collapse open={isOpen}>
          <div className="cy-body">
            {s.blurb && <p className="cy-blurb">{s.blurb}</p>}
            <Swap k={edit ? 'edit' : 'read'} className="cy-body-in">
            {edit && <input className="gym-title-input display" value={s.name} onChange={(e) => patch(s.id, (x) => ({ ...x, name: e.target.value }))} aria-label="Session name" />}
            {s.exercises.length === 0 && !edit && <div className="cy-empty">{s.kind === 'free' ? 'Your choice: home dumbbells, skills, a run or a sport.' : 'No exercises yet.'}</div>}
            {!edit && s.exercises.length > 0 && (
              <ol className="cy-ex">
                {s.exercises.map((e, k) => {
                  const [rx, extra] = split(e.text ?? (s.target ? `${Math.round(s.target.reps * (mode === 'B' ? scaleForWeek(week) : 1))} reps in ${s.target.minutes} min` : `${e.sets} × ${e.reps}${e.unit === 'sec' ? ' s' : ''}`));
                  return (
                    <li key={e.id}>
                      <span className="cy-ex-i mono">{String(k + 1).padStart(2, '0')}</span>
                      <div className="cy-ex-main"><div className="cy-ex-name">{e.name}{e.one && <span className="cy-tag">1–10</span>}</div>{e.note && <div className="cy-ex-note">{e.note}</div>}</div>
                      <div className="cy-ex-rx"><span className="mono">{rx}</span>{extra && <span className="cy-ex-x">{extra}</span>}</div>
                      <DemoThumb k={e.demo} onOpen={onDemo} size={44} />
                    </li>
                  );
                })}
              </ol>
            )}
            {edit && (
              <>
                {s.target && (
                  <div className="cy-edit-row">
                    <label className="lg-f"><span className="label">Total reps</span><input className="gym-mini" inputMode="numeric" value={s.target.reps} onChange={(ev) => patch(s.id, (x) => ({ ...x, target: { ...x.target!, reps: Number(ev.target.value.replace(/\D/g, '')) || 0 } }))} /></label>
                    <label className="lg-f"><span className="label">Minutes</span><input className="gym-mini" inputMode="numeric" value={s.target.minutes} onChange={(ev) => patch(s.id, (x) => ({ ...x, target: { ...x.target!, minutes: Number(ev.target.value.replace(/\D/g, '')) || 0 } }))} /></label>
                  </div>
                )}
                <ul className="gym-plan-ex">
                  {s.exercises.map((e) => (
                    <li key={e.id} data-flip={`${s.id}:${e.id}`}>
                      <input className="gym-input" placeholder="Exercise" value={e.name} onChange={(ev) => patchEx(s.id, e.id, { name: ev.target.value })} />
                      <div className="gym-plan-nums">
                        {!s.target && <><input className="gym-mini" inputMode="numeric" value={e.sets} aria-label="Sets" onChange={(ev) => patchEx(s.id, e.id, { sets: Number(ev.target.value.replace(/\D/g, '')) })} /><span className="gym-x-sep">×</span><input className="gym-mini" inputMode="numeric" value={e.reps} aria-label="Reps" onChange={(ev) => patchEx(s.id, e.id, { reps: Number(ev.target.value.replace(/\D/g, '')) })} /></>}
                        <select className="gym-select" value={e.unit} aria-label="Unit" onChange={(ev) => patchEx(s.id, e.id, { unit: ev.target.value as Unit })}><option value="kg">weighted</option><option value="bw">bodyweight</option><option value="sec">hold (s)</option></select>
                        <button className="gym-x" aria-label="Remove exercise" onClick={() => patch(s.id, (x) => ({ ...x, exercises: x.exercises.filter((y) => y.id !== e.id) }))}><IconClose size={16} /></button>
                      </div>
                    </li>
                  ))}
                </ul>
                <button className="gym-add" onClick={() => patch(s.id, (x) => ({ ...x, exercises: [...x.exercises, { id: uid(), name: '', sets: 3, reps: 5, unit: 'bw' }] }))}><IconPlus size={16} /> Add exercise</button>
              </>
            )}
            </Swap>
          </div>
        </Collapse>
      </li>
    );
  };

  return (
    <div className="cy" ref={boxRef}>
      <div className="cy-switch" role="group" aria-label="Choose your plan">
        {(['A', 'B'] as PlanKey[]).map((k) => (
          <button key={k} className={mode === k ? 'on' : ''} aria-pressed={mode === k} onClick={() => setMode(k)}>
            <span className="cy-switch-n display">{BLURB[k].name}</span>
            <span className="cy-switch-l">{k === 'A' ? lineA : BLURB[k].line}</span>
          </button>
        ))}
      </div>

      <Collapse open={mode === 'A'}>
        <section className="cy-prog" aria-label="Plan A program">
          <div className="label">Plan A program</div>
          <div className="cy-prog-opts" role="radiogroup" aria-label="Plan A program">
            {PROGRAMS.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={prog === p.id} className={prog === p.id ? 'on' : ''} onClick={() => switchTo(p.id)}>
                <span className="cy-prog-dot" aria-hidden />
                <span className="cy-prog-t"><span className="cy-prog-n">{p.name}</span><span className="cy-prog-l">{p.line}</span></span>
              </button>
            ))}
          </div>
          <Collapse open={rehab}>
            <p className="cy-draft" role="note"><b>Draft: final version after her answers.</b> Weights stay light. Stop if the tingling gets worse or spreads; go back one step, and check with a doctor or physio.</p>
          </Collapse>
        </section>
      </Collapse>

      <Swap k={mode} className="cy">
      <header className="cy-head">
        <div className="cy-head-l">
          <div className="label">{BLURB[mode].name} · week {mode === 'A' && !rehab ? Math.min(12, week) : week}{mode === 'A' && !rehab ? ` of 12 · ${tgt.phase}` : rehab ? ' · rehab first' : ''}</div>
          <p className="cy-rule">No fixed weekdays. Do the one marked <b>up next</b>, or pick another. A session not done for {an.limits.sessions} sessions or {an.limits.days} days is locked in as next. One off day at most, never two in a row, and it still has minimal work.</p>
        </div>
        <div className="cy-head-r">
          <div className="cy-stat"><Num className="display" value={an.trained7} /><span className="label">of 7 days</span></div>
          {mode === 'A' && !rehab && <div className="cy-stat wide"><span className="display">{tgt.bench}</span><span className="label">bench kg</span></div>}
        </div>
      </header>

      <div className="cy-label"><span className="label">The cycle · {cycle.length} sessions</span></div>
      <ol className="cy-list">{cycle.map((s, i) => row(s, i))}</ol>
      {free && <><div className="cy-label"><span className="label">Outside the cycle</span></div><ol className="cy-list">{row(free, null)}</ol></>}
      </Swap>

      <footer className="cy-foot">
        <button className="gym-btn gym-btn-sm" onClick={onOpenLog}>Go to today's session</button>
        <button className="gym-btn gym-btn-ghost gym-btn-sm" onClick={() => setEdit(!edit)} aria-pressed={edit}>{edit ? 'Done editing' : 'Edit plan'}</button>
        {edit && <button className="gym-btn gym-btn-ghost gym-btn-sm" onClick={() => setPlan({ sessions: [...plan.sessions, { id: uid(), name: `Session ${plan.sessions.length + 1}`, days: [], kind: 'workout', exercises: [] }] })}>Add session</button>}
        <span className="cy-sp" />
        <button className="gym-btn gym-btn-ghost gym-btn-sm" onClick={() => { if (window.confirm(`Restart Plan ${mode} at week 1?`)) restartPlan(mode); }}>Restart at week 1</button>
        <button className="gym-btn gym-btn-ghost gym-btn-sm" onClick={reset}>Reset to program</button>
      </footer>
    </div>
  );
}
