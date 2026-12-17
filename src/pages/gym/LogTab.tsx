import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore, uid } from '../../store';
import { today, fmtLong } from '../../lib/dates';
import { synced } from '../../lib/synced';
import type { QueueItem, Workout, WorkoutSet } from '../../types';
import { SectionHeader } from '../../components/ui';
import { IconClose } from '../../components/icons';
import { toast } from '../../components/Toast';
import { ONE_BY_ID } from '../../lib/oneExercise';
import { useOne } from '../one/useOne';
import CardioCard from './CardioCard';
import DrillRows from './DrillRows';
import { DemoBody, findDemoKey, useDemos } from './demos';
import { computePRs, exerciseNames, fmtSet, isRehabPlan, lastSession, norm, num, PR_LABEL, queueFrom, shortDate, type Plan, type PlanSession, type Unit } from './lib';
import { MOBILITY, SKILLS, routineForB, scaleForWeek } from './program';
import { agoText, analyse, dayDiff, type Analysis, type PlanKey } from './rotation';
import { planStartDate, useGymLog, useGymPick } from './useGymState';
import { Collapse, Num, Swap } from '../../components/motion';
import { haptic } from '../../lib/haptic';
import { reduceMotion } from '../../lib/motion';
import { advance, popId } from './anim';
import './log.css';

const volumeOf = (w?: Workout) => (w ? w.sets.reduce((a, s) => a + (s.unit === 'kg' ? s.weight * s.reps : 0), 0) : 0);
const fmtVol = (n: number) => (n >= 10000 ? `${(n / 1000).toFixed(1)}k` : Math.round(n).toLocaleString('en-IN'));
const UNIT_LABEL: Record<Unit, string> = { kg: 'Weighted', bw: 'Bodyweight', sec: 'Hold' };
const num0 = (v: string) => Math.min(9999, Math.round(Number(v.replace(/[^0-9.]/g, ''))) || 0);
const rxOf = (q: QueueItem) => q.text ?? `${q.sets} × ${q.reps}${q.unit === 'sec' ? ' s' : ''}`;
const repsOf = (w: Workout, q: QueueItem) => w.sets.filter((s) => norm(s.exercise) === norm(q.name)).reduce((a, s) => a + s.reps, 0);

/** The Log tab: the rotation decides what is next, you can pick another, take your one off day, or use the emergency button. */
export default function LogTab({ plan, setPlan, mode, otherIds, onGoPlan }: { plan: Plan; setPlan: (p: Plan) => void; mode: PlanKey; /** session ids of the other plan */ otherIds?: Set<string>; onGoPlan?: () => void; onDemo?: (k: string) => void }) {
  const workouts = useStore((s) => s.workouts);
  const habitLogs = useStore((s) => s.habitLogs);
  const upsert = useStore((s) => s.upsert);
  const addXP = useStore((s) => s.addXP);
  const logHabit = useStore((s) => s.logHabit);
  const { entries, record, clear } = useGymLog();
  const [pick, setPick] = useGymPick();
  const date = today();
  const start = planStartDate(mode);
  const week = Math.max(1, Math.floor(dayDiff(start, date) / 7) + 1);
  const scale = mode === 'B' ? scaleForWeek(week) : 1;

  const cycle = useMemo(() => plan.sessions.filter((s) => s.kind !== 'free'), [plan]);
  const an = useMemo(() => analyse(cycle.map((s) => ({ id: s.id, name: s.name })), entries, mode, date, start), [cycle, entries, mode, date, start]);
  // today's saved workout: one that belongs to this plan, or an old one with no (or an unknown) session. A workout from the other plan is left alone.
  const stored = [...workouts].reverse().find((w) => w.date === date && !(w.planId && otherIds?.has(w.planId)));
  const storedKnown = stored?.planId && plan.sessions.some((s) => s.id === stored.planId) ? stored.planId : undefined;
  const sessionId = storedKnown ?? pick ?? an.doneToday?.session ?? an.next;
  const session = plan.sessions.find((s) => s.id === sessionId) ?? plan.sessions.find((s) => s.id === an.next) ?? plan.sessions[0];
  const finished = habitLogs.some((l) => l.habitId === 'gym' && l.date === date && l.level === 'full');
  const past = workouts.filter((w) => w.date !== date && w.sets.length).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 6);
  const [pickerOpen, setPickerOpen] = useState(false);

  // Today's session exists from the moment you open the tab. It is only saved once you log something or change the list.
  const [virtId] = useState(uid);
  const fresh = useMemo(() => queueFrom(session, scale), [session, scale]);
  const workout: Workout = stored ?? { id: virtId, date, name: session?.name ?? 'Training', sets: [], queue: fresh, planId: session?.id };

  // A saved session that belongs to another session (you changed your pick) or has an empty list is rebuilt, keeping logged sets.
  useEffect(() => {
    if (!stored || !session) return;
    if (stored.planId === session.id && (stored.queue?.length ?? 0) > 0) return;
    const planQ = queueFrom(session, scale);
    const extra = [...new Set(stored.sets.map((s) => s.exercise))].filter((n) => !planQ.some((q) => norm(q.name) === norm(n)))
      .map((n): QueueItem => { const s = stored.sets.find((x) => x.exercise === n)!; return { id: uid(), name: n, sets: stored.sets.filter((x) => x.exercise === n).length, reps: s.reps, unit: s.unit }; });
    upsert('workouts', { ...stored, name: session.name, planId: session.id, queue: [...planQ, ...extra] });
  }, [stored?.id, session?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const started = (stored?.sets.length ?? 0) > 0;
  const choose = (id: string) => {
    if (started && id !== session.id) return;
    const next = id === an.next && !started ? null : id;
    setPickerOpen(false);
    // the picker folds away first, then the session cross-fades to the new one
    if (reduceMotion()) setPick(next); else window.setTimeout(() => setPick(next), 160);
  };
  const recordSession = () => { if (session) record({ date, plan: mode, session: session.id, kind: session.kind === 'free' ? 'free' : 'full' }); };
  const takeOff = (kind: 'off' | 'cant') => {
    if (kind === 'cant' && an.yesterdayOff && !window.confirm("Yesterday was already an off day. Taking another stretches your rule of one off day in a row. Do it anyway?")) return;
    record({ date, plan: mode, session: session?.id ?? 'x', kind });
  };

  if (!session) return <div className="gym-stack"><div className="lg-empty-row">This plan has no sessions yet. Add some in the Plan tab.</div></div>;

  const offActive = !!an.offToday && !an.doneToday && !started;
  return (
    <div className="gym-stack">
      <RotationBar an={an} cycle={cycle} session={session} mode={mode} started={started} pickerOpen={pickerOpen} setPickerOpen={setPickerOpen}
        onChoose={choose} onOff={() => takeOff('off')} onCant={() => takeOff('cant')} freeSession={plan.sessions.find((s) => s.kind === 'free')} onGoPlan={onGoPlan} />
      <Swap k={offActive ? 'off' : `${mode}:${session.id}`} className="gym-stack">
      {offActive
        ? <MinimalDay rehab={mode === 'A' && isRehabPlan(plan)} kind={an.offToday!.kind} onUndo={() => clear(mode, date, ['off', 'cant'])} nextName={cycle.find((s) => s.id === an.next)?.name} />
        : <Day key={`${mode}:${session.id}`} workout={workout} todays={session} finished={finished} plan={plan} setPlan={setPlan} mode={mode} scale={scale}
            onFinish={() => { recordSession(); logHabit('gym', date, 'full'); }} onReopen={() => logHabit('gym', date, null)}
            onRecord={recordSession} addXP={addXP} upsert={upsert} past={past} names={exerciseNames(workouts)} />}
      {offActive && <History past={past} />}
      </Swap>
    </div>
  );
}

// ------------------------------------------------------------------ rotation header

function RotationBar({ an, cycle, session, mode, started, pickerOpen, setPickerOpen, onChoose, onOff, onCant, freeSession, onGoPlan }: {
  an: Analysis; cycle: PlanSession[]; session: PlanSession; mode: PlanKey; started: boolean; pickerOpen: boolean; setPickerOpen: (b: boolean) => void;
  onChoose: (id: string) => void; onOff: () => void; onCant: () => void; freeSession?: PlanSession; onGoPlan?: () => void;
}) {
  const nextName = cycle.find((s) => s.id === an.next)?.name ?? '—';
  const lockedS = an.locked ? an.statuses.find((s) => s.id === an.next) : undefined;
  const picked = session.id !== an.next;
  const last = [...an.statuses].filter((s) => s.last).sort((a, b) => a.daysSince - b.daysSince)[0];
  return (
    <section className="card rot enter">
      <div className="rot-top">
        <div>
          <div className="label">Plan {mode} · {an.doneToday ? "today's session" : 'up next'}</div>
          <h2 className="display rot-name">{an.doneToday ? cycle.find((s) => s.id === an.doneToday!.session)?.name ?? session.name : nextName}</h2>
          {an.doneToday && <div className="rot-sub">Next up: {nextName}</div>}
        </div>
        <div className="rot-tally" title="Days with any training in the last 7 days"><Num className="display" value={an.trained7} /><span className="label">of 7 days</span></div>
      </div>

      <Collapse open={!!lockedS}>{lockedS && <div className="rot-note rot-locked" role="status"><b>Overdue, locked in.</b> {lockedS.name} {lockedS.neverDone ? 'has not been done yet' : `was last done ${agoText(lockedS.daysSince)}`} ({lockedS.sessionsSince} sessions, limit {an.limits.sessions} sessions or {an.limits.days} days). Do it before anything else.</div>}</Collapse>
      <Collapse open={an.mustTrain && !an.doneToday}><div className="rot-note" role="status"><b>Full session today.</b> Yesterday was your off day, so today has to be a real session.</div></Collapse>
      <Collapse open={picked && !started && !an.doneToday}><div className="rot-note">You picked <b>{session.name}</b>. {nextName} stays next.</div></Collapse>
      {!an.locked && !an.doneToday && last && <div className="rot-sub">Last session: {last.name}, {agoText(last.daysSince)}</div>}

      <div className="rot-actions">
        <button className="gym-btn gym-btn-ghost gym-btn-sm" onClick={() => setPickerOpen(!pickerOpen)} aria-expanded={pickerOpen} disabled={started}>Pick a different session</button>
        {an.offAllowed && <button className="gym-btn gym-btn-ghost gym-btn-sm" onClick={onOff}>Take my off day</button>}
        {!an.doneToday && !an.offToday && <button className="gym-btn gym-btn-ghost gym-btn-sm" onClick={onCant}>Can't today</button>}
        {onGoPlan && <button className="gym-btn gym-btn-ghost gym-btn-sm" onClick={onGoPlan}>See the cycle</button>}
      </div>
      <Collapse open={started}><div className="rot-sub">You've started {session.name}, so the pick is locked for today.</div></Collapse>

      <Collapse open={pickerOpen}>
        <ul className="rot-picker">
          {cycle.map((c) => {
            const st = an.statuses.find((x) => x.id === c.id)!;
            const blocked = an.locked && c.id !== an.next;
            return (
              <li key={c.id}>
                <button className={`rot-opt ${c.id === session.id ? 'on' : ''}`} disabled={blocked} onClick={() => onChoose(c.id)}>
                  <span className="rot-opt-main"><span className="rot-opt-name">{c.name}</span><span className="rot-opt-sub">{st.neverDone ? 'not done yet' : `last ${agoText(st.daysSince)} · ${st.sessionsSince} sessions ago`}</span></span>
                  <span className="rot-opt-tags">{c.id === an.next && <span className="rot-tag">{an.locked ? 'locked next' : 'up next'}</span>}{st.overdue && <span className="rot-tag warn">overdue</span>}{blocked && <span className="rot-tag">locked</span>}</span>
                </button>
                <div className="rot-meter" aria-hidden><i style={{ ['--p' as string]: Math.min(1, st.pressure) }} className={st.overdue ? 'warn' : ''} /></div>
              </li>
            );
          })}
          {freeSession && <li><button className={`rot-opt ${freeSession.id === session.id ? 'on' : ''}`} disabled={an.locked} onClick={() => onChoose(freeSession.id)}><span className="rot-opt-main"><span className="rot-opt-name">{freeSession.name}</span><span className="rot-opt-sub">outside the cycle, counts toward your 7-day tally only</span></span></button></li>}
        </ul>
      </Collapse>
    </section>
  );
}

// ------------------------------------------------------------------ off day

function MinimalDay({ kind, onUndo, nextName, rehab }: { kind: 'off' | 'cant' | 'full' | 'free'; onUndo: () => void; nextName?: string; rehab?: boolean }) {
  const { top } = useOne();
  const easy = ONE_BY_ID[top.id];
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const primer = MOBILITY.find((m) => m.id === (rehab ? 'neck' : 'primer'))!;
  return (
    <>
      <section className="card lg-minimal">
        <div className="label">{kind === 'cant' ? "Can't today" : 'Off day'}</div>
        <h2 className="display lg-title">Minimal work today.</h2>
        <p className="gym-muted">Do the {rehab ? 'neck and upper-back rehab' : 'tendon and mobility block'} and one easy exercise for about 10 minutes. Tomorrow is a full session{nextName ? ` (${nextName} is next)` : ''}. The cycle does not move today.</p>
        {rehab
          ? <div className="lg-minimal-one"><div><div className="label">One easy exercise</div><div className="gym-set-ex">Wall push-up</div><div className="lg-rx mono">2 × 10</div></div></div>
          : <div className="lg-minimal-one"><div><div className="label">One easy exercise</div><div className="gym-set-ex">{easy.name}</div><div className="lg-rx mono">{easy.dose}</div></div><Link to="/one" className="gym-btn gym-btn-ghost gym-btn-sm lg-one-link">Log it in The one</Link></div>}
        <button className="gym-btn gym-btn-ghost gym-btn-sm" onClick={onUndo}>Undo, I'll train today</button>
      </section>
      <DrillRows routine={primer} openId={open} setOpenId={setOpen} />
    </>
  );
}

// ------------------------------------------------------------------ the day's session

interface DProps {
  workout: Workout; todays: PlanSession; finished: boolean; plan: Plan; setPlan: (p: Plan) => void; mode: PlanKey; scale: number;
  onFinish: () => void; onReopen: () => void; onRecord: () => void;
  addXP: ReturnType<typeof useStore.getState>['addXP']; upsert: ReturnType<typeof useStore.getState>['upsert'];
  past: Workout[]; names: string[];
}

function Day({ workout, todays, finished, plan, setPlan, mode, scale, onFinish, onReopen, onRecord, addXP, upsert, past, names }: DProps) {
  const manifest = useDemos();
  const workouts = useStore((s) => s.workouts);
  const date = workout.date;
  const queue = workout.queue ?? [];
  const mobility = todays.kind === 'mobility';
  const prs = useMemo(() => computePRs(workouts), [workouts]);
  // undefined = open the first unfinished row, null = everything closed, string = that row
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);
  const [flash, setFlash] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null); // the set just logged settles in
  const flashT = useRef<number>(); const freshT = useRef<number>();
  useEffect(() => () => { window.clearTimeout(flashT.current); window.clearTimeout(freshT.current); }, []);

  const countOf = (q: QueueItem) => workout.sets.filter((s) => norm(s.exercise) === norm(q.name)).length;
  const isDone = (q: QueueItem) => (q.total ? repsOf(workout, q) >= q.total : countOf(q) >= q.sets);
  const firstOpen = queue.find((q) => !q.skipped && !isDone(q));
  const openKey = openId === undefined ? (mobility ? null : firstOpen?.id ?? null) : openId;
  const mobOpenArg = openId === undefined ? undefined : openId;
  const doneN = queue.filter((q) => isDone(q)).length;
  const routineB = mode === 'B' && todays.tendon ? routineForB(todays.id, todays.tendon) : null;

  const latest = () => useStore.getState().workouts.find((w) => w.id === workout.id) ?? workout;
  const saveWorkout = (patch: Partial<Workout>) => upsert('workouts', { ...latest(), ...patch });
  const setQueue = (qs: QueueItem[]) => saveWorkout({ queue: qs });
  const patchItem = (id: string, p: Partial<QueueItem>) => {
    const cur = queue.find((q) => q.id === id);
    const nextQ = queue.map((q) => (q.id === id ? { ...q, ...p } : q));
    // renaming an exercise carries its logged sets along (sets are matched by name)
    if (cur && p.name !== undefined && norm(p.name) !== norm(cur.name)) {
      const w = latest();
      saveWorkout({ queue: nextQ, sets: w.sets.map((s) => (norm(s.exercise) === norm(cur.name) ? { ...s, exercise: p.name as string } : s)) });
    } else setQueue(nextQ);
  };
  const flashMsg = (m: string, ms = 3500) => { window.clearTimeout(flashT.current); setFlash(m); flashT.current = window.setTimeout(() => setFlash(null), ms); };

  /** Record XP for a new best. The "New record" celebration card says it (one message, not a flash + toast + card at once). */
  const awardPRs = (set: WorkoutSet): boolean => {
    const st = useStore.getState();
    const types = computePRs(st.workouts).get(set.id);
    if (!types) return false;
    for (const t of types) {
      const ref = `pr:${set.exercise}:${date}:${t}`;
      if (!st.xp.some((e) => e.ref === ref)) addXP({ date, stat: 'body', amount: 15, reason: `PR: ${set.exercise}`, ref });
    }
    return true;
  };
  const logSet = (q: QueueItem, reps: number, weight: number) => {
    const set: WorkoutSet = { id: uid(), exercise: q.name, reps, weight: q.unit === 'kg' ? weight : 0, unit: q.unit };
    const w = latest();
    upsert('workouts', { ...w, queue: w.queue ?? queue, sets: [...w.sets, set] });
    window.clearTimeout(freshT.current); setFresh(set.id); freshT.current = window.setTimeout(() => setFresh(null), 700);
    const pr = awardPRs(set);
    onRecord(); // the first logged set counts today as a session in the rotation
    // training counts for the Gym habit: the first set ticks the minimum (Finish workout makes it full).
    // When this set is also a record, the habit note waits until the record card has had its moment.
    if (useStore.getState().autoHabit('gym', date, 'min')) {
      const say = () => toast('Gym habit ticked: minimum. Finish the workout for full.', { undo: () => useStore.getState().logHabit('gym', date, null) });
      if (pr) window.setTimeout(say, 2600); else say();
    }
    if (q.total ? repsOf(w, q) + reps >= q.total : countOf(q) + 1 >= q.sets) { popId(`dot:${q.id}`); haptic('done'); advance(setOpenId); }
  };
  /** After a set is edited or deleted: record XP for this day follows the sets that are still records (taken back, or given for a new record). */
  const reconcilePRs = () => {
    const st = useStore.getState();
    const prsNow = computePRs(st.workouts);
    const want = new Map<string, string>(); // ref -> exercise
    for (const w of st.workouts) if (w.date === date) for (const set of w.sets) for (const t of prsNow.get(set.id) ?? []) want.set(`pr:${set.exercise}:${date}:${t}`, set.exercise);
    const isTodayPR = (ref?: string) => !!ref && ref.startsWith('pr:') && /:(weight|reps|hold)$/.test(ref) && ref.slice(0, ref.lastIndexOf(':')).endsWith(`:${date}`);
    const lost = st.xp.filter((e) => isTodayPR(e.ref) && !want.has(e.ref!));
    if (lost.length) useStore.setState({ xp: st.xp.filter((e) => !lost.includes(e)) });
    for (const [ref, ex] of want) if (!useStore.getState().xp.some((e) => e.ref === ref)) addXP({ date, stat: 'body', amount: 15, reason: `PR: ${ex}`, ref });
    if (lost.length) toast(`Record XP taken back: −${lost.reduce((a, e) => a + e.amount, 0)} XP`);
  };
  const editSet = (id: string, reps: number, weight: number) => { saveWorkout({ sets: latest().sets.map((s) => (s.id === id ? { ...s, reps, weight: s.unit === 'kg' ? weight : 0 } : s)) }); reconcilePRs(); };
  const delSet = (id: string) => { saveWorkout({ sets: latest().sets.filter((s) => s.id !== id) }); reconcilePRs(); };

  const addItem = (name: string, sets: number, reps: number, unit: Unit, demo?: string) => {
    const it: QueueItem = { id: uid(), name: name.trim(), sets, reps, unit, demo: demo ?? findDemoKey(manifest, name) ?? undefined };
    setQueue([...queue, it]); setOpenId(it.id);
  };
  const removeItem = (id: string) => { setQueue(queue.filter((q) => q.id !== id)); if (openId === id) setOpenId(undefined); };
  const saveToPlan = () => {
    setPlan({ sessions: plan.sessions.map((s) => (s.id === todays.id ? { ...s, exercises: queue.map((q) => ({ id: q.id, name: q.name, sets: q.sets, reps: q.total ?? q.reps, unit: q.unit, demo: q.demo, text: q.total ? undefined : q.text, note: q.note })) } : s)) });
    flashMsg('Saved to your plan', 2500);
  };
  const reload = () => {
    if (!window.confirm("Reload today's plan? Exercises you added or removed today are reset. Logged sets stay.")) return;
    setQueue(queueFrom(todays, scale)); setOpenId(undefined);
  };

  const vol = volumeOf(workout);
  const totalGoal = queue.reduce((a, q) => a + (q.total ?? 0), 0);
  const totalDone = queue.reduce((a, q) => a + (q.total ? Math.min(repsOf(workout, q), q.total) : 0), 0);
  return (
    <>
      <section className="card gym-hero enter" style={{ ['--i' as string]: 1 }}>
        <div className="gym-hero-top">
          <div className="label">{fmtLong(date)}{finished ? ' · finished' : ''}</div>
          {mobility ? null : finished
            ? <button className="gym-btn gym-btn-ghost gym-btn-sm" onClick={onReopen}>Reopen</button>
            : <button className="gym-btn gym-btn-sm" disabled={!workout.sets.length} onClick={onFinish}>Finish workout</button>}
        </div>
        <h2 className="display gym-hero-title">{todays.name}</h2>
        {todays.blurb && <p className="gym-muted">{mobility ? 'Open a drill, do it, tick it. Then log the one exercise below.' : todays.blurb}</p>}
        <div className="gym-hero-stats">
          {totalGoal > 0
            ? <div><div className="display gym-big-num"><Num value={totalDone} /><span className="gym-big-u">/{totalGoal}</span></div><div className="label">Reps{queue[0]?.minutes ? ` · ${queue[0].minutes} min` : ''}</div></div>
            : <div><div className="display gym-big-num"><Num value={doneN} /><span className="gym-big-u">/{queue.length}</span></div><div className="label">Exercises</div></div>}
          <div><div className="display gym-big-num"><Num value={workout.sets.length} /></div><div className="label">Sets</div></div>
          <div><div className="display gym-big-num"><Num value={vol} format={fmtVol} /><span className="gym-big-u">kg</span></div><div className="label">Volume</div></div>
        </div>
      </section>
      <Collapse open={!!flash}><div className="gym-flash lg-flash" role="status">{flash}</div></Collapse>

      {mobility && <DrillRows routine={MOBILITY.find((m) => m.id === (todays.routine ?? (todays.name.includes('shoulders') ? 'sun' : 'wed'))) ?? MOBILITY[0]} openId={mobOpenArg} setOpenId={setOpenId} onProgress={(d, t) => { if (d * 2 >= t) onRecord(); }} />}

      <section className="acc-group">
        <div className="acc-group-h"><span className="label">{mobility ? "Today's one exercise" : "Today's exercises"}</span><span className="label mono">{doneN}/{queue.length}</span></div>
        {queue.length === 0 && <div className="lg-empty-row">Nothing planned for this session. Add an exercise below.</div>}
        <ol className="acc">
          {queue.map((q, i) => {
            const n = countOf(q); const done = isDone(q); const open = openKey === q.id;
            const progress = q.total ? `${Math.min(repsOf(workout, q), q.total)}/${q.total}` : `${n}/${q.sets}`;
            return (
              <li key={q.id} className={`acc-row ${done ? 'done' : ''} ${q.skipped ? 'skipped' : ''} ${open ? 'open' : ''}`}>
                <button className="acc-h" aria-expanded={open} onClick={() => { if (q.skipped) patchItem(q.id, { skipped: false }); setOpenId(open ? null : q.id); }}>
                  <span className="lg-dot" data-pop={`dot:${q.id}`} aria-hidden>{done ? '✓' : i + 1}</span>
                  <span className="acc-main"><span className="acc-name">{q.name}</span><span className="acc-sub mono">{q.skipped ? 'skipped' : rxOf(q)}</span></span>
                  <span className="acc-n mono">{progress}</span>
                  <span className="acc-chev" aria-hidden>+</span>
                </button>
                <Collapse open={open}>{q.total
                  ? <TotalBody q={q} workout={workout} workouts={workouts} prs={prs} editing={editing === q.id} setEditing={(b) => setEditing(b ? q.id : null)}
                      onLog={(r, w) => logSet(q, r, w)} onEditSet={editSet} onDelSet={delSet} onPatch={(p) => patchItem(q.id, p)} onRemove={() => removeItem(q.id)} fresh={fresh} />
                  : <ExerciseBody q={q} workout={workout} workouts={workouts} prs={prs} editing={editing === q.id} setEditing={(b) => setEditing(b ? q.id : null)}
                      onLog={(r, w) => logSet(q, r, w)} onEditSet={editSet} onDelSet={delSet} onPatch={(p) => patchItem(q.id, p)}
                      onSkip={() => { patchItem(q.id, { skipped: true }); advance(setOpenId); }} onRemove={() => removeItem(q.id)} fresh={fresh} />}</Collapse>
              </li>
            );
          })}
        </ol>
      </section>

      {routineB && (
        <div className="lg-block">
          <div className="lg-block-note"><span className="label">Not optional</span> Tendon and mobility work for today. About 25 minutes.</div>
          <DrillRows routine={routineB} openId={mobOpenArg} setOpenId={setOpenId} />
        </div>
      )}

      <section className="card lg-tools">
        <SkillAdd onAdd={addItem} />
        <AddExercise names={names} manifest={manifest} onAdd={addItem} />
        <div className="lg-tools-row">
          {queue.length > 0 && <button className="gym-btn gym-btn-ghost gym-btn-sm" onClick={saveToPlan}>Save this list to the plan</button>}
          <button className="gym-btn gym-btn-ghost gym-btn-sm" onClick={reload}>Reload today's plan</button>
        </div>
      </section>

      <CardioCard onDemo={() => {}} />
      <History past={past} />
    </>
  );
}

// ------------------------------------------------------------------ open exercise: log first, how-to below

interface BodyProps {
  q: QueueItem; workout: Workout; workouts: Workout[]; prs: Map<string, string[]>; editing: boolean; setEditing: (b: boolean) => void;
  onLog: (reps: number, weight: number) => void; onEditSet: (id: string, reps: number, weight: number) => void; onDelSet: (id: string) => void;
  onPatch: (p: Partial<QueueItem>) => void; onRemove: () => void; fresh?: string | null;
}

function ExerciseBody({ q, workout, workouts, prs, editing, setEditing, onLog, onEditSet, onDelSet, onPatch, onSkip, onRemove, fresh }: BodyProps & { onSkip: () => void }) {
  const mine = workout.sets.filter((s) => norm(s.exercise) === norm(q.name));
  const last = lastSession(workouts, q.name, workout.id);
  const lastWeight = mine.length ? mine[mine.length - 1].weight : last?.sets[last.sets.length - 1]?.weight ?? 0;
  const rows = Math.max(q.sets, mine.length + 1);

  return (
    <div className="acc-body">
      {q.note && <p className="gym-muted lg-note">{q.note}</p>}
      {last && <div className="lg-last"><span className="label">Last · {shortDate(last.date)}</span> <span className="mono">{last.sets.map(fmtSet).join('  ·  ')}</span></div>}

      <ol className="lg-sets">
        {Array.from({ length: rows }, (_, i) => {
          const s = mine[i];
          if (s) return <LoggedRow key={s.id} i={i} s={s} fresh={fresh === s.id} pr={prs.get(s.id)} onSave={(r, w) => onEditSet(s.id, r, w)} onDel={() => onDelSet(s.id)} />;
          if (i === mine.length) return <EntryRow key={`e${i}`} i={i} q={q} defReps={q.reps} defWeight={lastWeight} onLog={onLog} />;
          return <li key={`u${i}`} className="lg-set up"><span className="lg-n mono">{i + 1}</span><span className="lg-target mono">{q.reps}{q.unit === 'sec' ? 's' : ''}{q.unit === 'kg' ? ` × ${lastWeight ? num(lastWeight) : '—'} kg` : ''}</span></li>;
        })}
      </ol>

      <div className="lg-body-actions">
        <button className="gym-btn gym-btn-ghost gym-btn-sm" onClick={() => setEditing(!editing)}>{editing ? 'Done editing' : 'Edit'}</button>
        <button className="gym-btn gym-btn-ghost gym-btn-sm" onClick={onSkip}>Skip</button>
        <button className="gym-btn gym-btn-ghost gym-btn-sm" onClick={onRemove}>Remove from today</button>
      </div>
      <Collapse open={editing}>
        <div className="lg-edit">
          <input className="gym-input" value={q.name} aria-label="Exercise name" onChange={(e) => onPatch({ name: e.target.value })} />
          <div className="lg-edit-row">
            <label className="lg-f"><span className="label">Sets</span><input className="gym-mini" inputMode="numeric" value={q.sets} onChange={(e) => onPatch({ sets: Math.max(1, num0(e.target.value)) })} /></label>
            <label className="lg-f"><span className="label">{q.unit === 'sec' ? 'Seconds' : 'Reps'}</span><input className="gym-mini" inputMode="numeric" value={q.reps} onChange={(e) => onPatch({ reps: Math.max(1, num0(e.target.value)) })} /></label>
            <select className="gym-select" value={q.unit} aria-label="Unit" onChange={(e) => onPatch({ unit: e.target.value as Unit })}>{(['kg', 'bw', 'sec'] as Unit[]).map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}</select>
          </div>
        </div>
      </Collapse>

      {q.demo && <div className="lg-demo"><div className="label">How to do it</div><DemoBody k={q.demo} /></div>}
    </div>
  );
}

/** Plan B: reach a rep total within a time cap, in any number of sets. */
function TotalBody({ q, workout, workouts, prs, editing, setEditing, onLog, onEditSet, onDelSet, onPatch, onRemove, fresh }: BodyProps) {
  const mine = workout.sets.filter((s) => norm(s.exercise) === norm(q.name));
  const done = mine.reduce((a, s) => a + s.reps, 0);
  const goal = q.total ?? 0;
  const last = lastSession(workouts, q.name, workout.id);
  const lastWeight = mine.length ? mine[mine.length - 1].weight : last?.sets[last.sets.length - 1]?.weight ?? 0;
  const lastReps = mine.length ? mine[mine.length - 1].reps : last?.sets[0]?.reps ?? Math.max(3, Math.round(goal / 12));

  return (
    <div className="acc-body">
      <div className="tot-head">
        <div className="tot-num"><Num className="display" value={done} /><span className="tot-of mono">/ {goal} reps</span></div>
        {q.minutes ? <Stopwatch minutes={q.minutes} /> : null}
      </div>
      <div className="tot-bar" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={goal} aria-label="Reps done"><i style={{ ['--p' as string]: Math.min(1, goal ? done / goal : 0) }} /></div>
      {q.note && <p className="gym-muted lg-note">{q.note}</p>}
      {last && <div className="lg-last"><span className="label">Last · {shortDate(last.date)}</span> <span className="mono">{last.sets.reduce((a, s) => a + s.reps, 0)} reps in {last.sets.length} sets</span></div>}

      <ol className="lg-sets">
        {mine.map((s, i) => <LoggedRow key={s.id} i={i} s={s} fresh={fresh === s.id} pr={prs.get(s.id)} onSave={(r, w) => onEditSet(s.id, r, w)} onDel={() => onDelSet(s.id)} />)}
        <EntryRow key={`e${mine.length}`} i={mine.length} q={q} defReps={lastReps} defWeight={lastWeight} onLog={onLog} cta="Log set" />
      </ol>

      <div className="lg-body-actions">
        <button className="gym-btn gym-btn-ghost gym-btn-sm" onClick={() => setEditing(!editing)}>{editing ? 'Done editing' : 'Edit'}</button>
        <button className="gym-btn gym-btn-ghost gym-btn-sm" onClick={onRemove}>Remove from today</button>
      </div>
      <Collapse open={editing}>
        <div className="lg-edit">
          <input className="gym-input" value={q.name} aria-label="Exercise name" onChange={(e) => onPatch({ name: e.target.value })} />
          <div className="lg-edit-row">
            <label className="lg-f"><span className="label">Total reps</span><input className="gym-mini" inputMode="numeric" value={q.total ?? 0} onChange={(e) => onPatch({ total: Math.max(1, num0(e.target.value)) })} /></label>
            <label className="lg-f"><span className="label">Minutes</span><input className="gym-mini" inputMode="numeric" value={q.minutes ?? 0} onChange={(e) => onPatch({ minutes: Math.max(1, num0(e.target.value)) })} /></label>
            <select className="gym-select" value={q.unit} aria-label="Unit" onChange={(e) => onPatch({ unit: e.target.value as Unit })}>{(['kg', 'bw', 'sec'] as Unit[]).map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}</select>
          </div>
        </div>
      </Collapse>
      {q.demo && <div className="lg-demo"><div className="label">How to do it</div><DemoBody k={q.demo} /></div>}
    </div>
  );
}

/** Counts down from the time cap. Reads the clock (not a tick count), so it never drifts; at zero it pulses and gives one buzz. */
function Stopwatch({ minutes }: { minutes: number }) {
  const [t0, setT0] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const buzzed = useRef(false);
  useEffect(() => {
    if (t0 === null) return;
    buzzed.current = false;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [t0]);
  const left = t0 === null ? minutes * 60 : Math.max(0, minutes * 60 - Math.floor((Math.max(now, t0) - t0) / 1000));
  useEffect(() => { if (t0 !== null && left === 0 && !buzzed.current) { buzzed.current = true; haptic('done'); } }, [t0, left]);
  const mm = String(Math.floor(left / 60)).padStart(2, '0'); const ss = String(left % 60).padStart(2, '0');
  return (
    <div className="tot-timer">
      <span className={`mono tot-clock ${t0 !== null && left === 0 ? 'zero' : ''}`}>{mm}:{ss}</span>
      <button className="gym-btn gym-btn-ghost gym-btn-sm" onClick={() => { setT0(t0 === null ? Date.now() : null); setNow(Date.now()); }}>{t0 === null ? 'Start timer' : 'Reset'}</button>
    </div>
  );
}

function EntryRow({ i, q, defReps, defWeight, onLog, cta = 'Log' }: { i: number; q: QueueItem; defReps: number; defWeight: number; onLog: (r: number, w: number) => void; cta?: string }) {
  const [reps, setReps] = useState(String(defReps));
  const [weight, setWeight] = useState(defWeight ? String(defWeight) : '');
  const ok = Number(reps) > 0 && (q.unit !== 'kg' || weight !== '');
  const step = (v: string, d: number) => String(Math.max(0, Math.round(((Number(v) || 0) + d) * 100) / 100));
  const bump = (which: 'w' | 'r') => popId(`${q.id}:${which}`, 1.08);
  return (
    <li className="lg-set now">
      <span className="lg-n mono">{i + 1}</span>
      <div className="lg-inputs">
        {q.unit === 'kg' && <div className="lg-stepper"><button type="button" aria-label="Lighter" onClick={() => { setWeight(step(weight, -2.5)); bump('w'); }}>−</button><input data-pop={`${q.id}:w`} inputMode="decimal" value={weight} placeholder="0" aria-label="Weight in kg" onChange={(e) => setWeight(e.target.value.replace(/[^0-9.]/g, ''))} /><button type="button" aria-label="Heavier" onClick={() => { setWeight(step(weight, 2.5)); bump('w'); }}>+</button><span className="label">kg</span></div>}
        <div className="lg-stepper"><button type="button" aria-label="Fewer" onClick={() => { setReps(step(reps, q.unit === 'sec' ? -5 : -1)); bump('r'); }}>−</button><input data-pop={`${q.id}:r`} inputMode="numeric" value={reps} aria-label={q.unit === 'sec' ? 'Seconds' : 'Reps'} onChange={(e) => setReps(e.target.value.replace(/[^0-9]/g, ''))} /><button type="button" aria-label="More" onClick={() => { setReps(step(reps, q.unit === 'sec' ? 5 : 1)); bump('r'); }}>+</button><span className="label">{q.unit === 'sec' ? 'sec' : 'reps'}</span></div>
      </div>
      <button className="gym-btn lg-log" disabled={!ok} onClick={() => onLog(Number(reps), Number(weight) || 0)}>{cta}</button>
    </li>
  );
}

function LoggedRow({ i, s, pr, fresh, onSave, onDel }: { i: number; s: WorkoutSet; pr?: string[]; fresh?: boolean; onSave: (r: number, w: number) => void; onDel: () => void }) {
  const [edit, setEdit] = useState(false);
  const [reps, setReps] = useState(String(s.reps)); const [weight, setWeight] = useState(String(s.weight || ''));
  useEffect(() => { setReps(String(s.reps)); setWeight(String(s.weight || '')); }, [s.reps, s.weight]);
  if (edit) return (
    <li className="lg-set now">
      <span className="lg-n mono">{i + 1}</span>
      <div className="lg-inputs">
        {s.unit === 'kg' && <div className="lg-stepper"><input inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value.replace(/[^0-9.]/g, ''))} aria-label="Weight" /><span className="label">kg</span></div>}
        <div className="lg-stepper"><input inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value.replace(/[^0-9]/g, ''))} aria-label="Reps" /><span className="label">{s.unit === 'sec' ? 'sec' : 'reps'}</span></div>
      </div>
      <button className="gym-btn gym-btn-sm lg-log" onClick={() => { onSave(Number(reps) || s.reps, Number(weight) || 0); setEdit(false); }}>Save</button>
    </li>
  );
  return (
    <li className={`lg-set done${fresh ? ' fresh' : ''}`}>
      <span className="lg-n mono">{i + 1}</span>
      <button className="lg-logged" onClick={() => setEdit(true)} aria-label="Edit this set"><span className="mono">{fmtSet(s)}</span>{pr && <span className="gym-pr" title={pr.map((x) => PR_LABEL[x as keyof typeof PR_LABEL]).join(', ')}>PR</span>}</button>
      <button className="gym-x" aria-label="Delete set" onClick={onDel}><IconClose size={14} /></button>
    </li>
  );
}

// ------------------------------------------------------------------ add / skill add-on / history

const isHoldStep = (n: string) => /hold|lean|stand|hang|planche$/i.test(n);

/** Optional skill practice: add the current step of a skill ladder to today's list. */
function SkillAdd({ onAdd }: { onAdd: (name: string, sets: number, reps: number, unit: Unit, demo?: string) => void }) {
  const [open, setOpen] = useState(false);
  const progress = (): Record<string, number> => { try { return JSON.parse(synced.getItem('ledger-gym-skills') ?? '{}'); } catch { return {}; } };
  const prog = open ? progress() : {};
  return (
    <div className="lg-add">
      <div className="lg-skill-h"><div className="label lg-list-h">Skill practice (optional)</div><button className="gym-btn gym-btn-ghost gym-btn-sm" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Close' : 'Add a skill'}</button></div>
      <Collapse open={open}>
        <ul className="lg-skill-list">
          {SKILLS.map((sk) => {
            const step = sk.steps[Math.min(prog[sk.id] ?? 0, sk.steps.length - 1)];
            const hold = isHoldStep(step.name);
            return (
              <li key={sk.id}>
                <div className="lg-skill-main"><div className="gym-set-ex">{sk.name}</div><div className="lg-rx mono">{step.name}</div><div className="gym-muted lg-skill-gate">Gate: {step.gate}</div></div>
                <button className="gym-btn gym-btn-sm" onClick={() => { onAdd(step.name, 3, hold ? 15 : 5, hold ? 'sec' : 'bw', step.demo); setOpen(false); }}>Add to today</button>
              </li>
            );
          })}
        </ul>
      </Collapse>
    </div>
  );
}

function AddExercise({ names, manifest, onAdd }: { names: string[]; manifest: Record<string, { name: string }>; onAdd: (name: string, sets: number, reps: number, unit: Unit) => void }) {
  const [name, setName] = useState(''); const [sets, setSets] = useState('3'); const [reps, setReps] = useState('8'); const [unit, setUnit] = useState<Unit>('kg');
  const options = [...new Set([...names, ...Object.values(manifest).map((m) => m.name)])];
  const go = () => { if (!name.trim()) return; onAdd(name, Math.max(1, num0(sets)), Math.max(1, num0(reps)), unit); setName(''); };
  return (
    <div className="lg-add">
      <div className="label lg-list-h">Add an exercise to today</div>
      <input className="gym-input" list="lg-names" placeholder="Exercise name" value={name} onChange={(e) => { setName(e.target.value); const l = lastSession(useStore.getState().workouts, e.target.value); if (l) setUnit(l.sets[0].unit); }} onKeyDown={(e) => { if (e.key === 'Enter') go(); }} />
      <datalist id="lg-names">{options.map((n) => <option key={n} value={n} />)}</datalist>
      <div className="lg-add-row">
        <input className="gym-mini" inputMode="numeric" value={sets} aria-label="Sets" onChange={(e) => setSets(e.target.value)} /><span className="gym-x-sep">×</span>
        <input className="gym-mini" inputMode="numeric" value={reps} aria-label="Reps" onChange={(e) => setReps(e.target.value)} />
        <select className="gym-select" value={unit} aria-label="Unit" onChange={(e) => setUnit(e.target.value as Unit)}>{(['kg', 'bw', 'sec'] as Unit[]).map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}</select>
        <button className="gym-btn gym-btn-sm" disabled={!name.trim()} onClick={go}>Add</button>
      </div>
    </div>
  );
}

function History({ past }: { past: Workout[] }) {
  if (!past.length) return null;
  return (
    <div className="enter" style={{ ['--i' as string]: 5 }}>
      <SectionHeader label="Recent sessions" />
      <ul className="gym-hist">
        {past.map((w) => (
          <li key={w.id} className="card">
            <div className="gym-hist-h"><span className="gym-set-ex">{w.name}</span><span className="label">{shortDate(w.date)} · {w.sets.length} sets</span></div>
            <div className="gym-hist-b">{[...new Set(w.sets.map((s) => s.exercise))].join(' · ')}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}
