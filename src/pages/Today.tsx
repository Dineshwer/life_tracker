import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../store';
import { Button, Ring, SectionHeader, Sheet } from '../components/ui';
import { fmtTime, isWeekend, minutes, nowHHMM, today as todayISO } from '../lib/dates';
import { logHabitUndoable, toggleTaskUndoable } from '../lib/feedback';
import { toast } from '../components/Toast';
import { BALANCE_BONUS, STAT_LABEL, balancedDays } from '../lib/xp';
import HeroEmblem from '../components/emblems';
import StatsSheet from '../components/StatsSheet';
import RejectionMeter from './rejections/RejectionMeter';
import { REJECTION_GOAL } from '../lib/rejections';
import { RingTap } from './today/RingTap';
import { dueToday, statVar } from './today/helpers';
import { SKILLS, SKILL_HABIT, skillKey, skillState, type SkillId } from '../lib/skillCycle';
import { CheersBanner, CoupleTiles, EveningNudge } from './today/Partner';
import { MoodCheckIn } from './today/Mood';
import { usePartner } from '../couple/hooks';
import { pop, useAfterFirstFrame, useCountUp, useFlip } from '../lib/motion';
import { Num, Swap } from '../components/motion';
import './today/today.css';

const nowMinutes = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
/** 27 -> "27 min", 447 -> "7h 27m" */
const fmtLate = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`);
/** Opening the app more than this long after the target asks when you really got up. */
const ASK_AFTER_MIN = 60;

/** "When did you get up?": used when the app is opened late, and to correct a logged time. */
function WakeSheet({ open, onClose, initial, logged, onSave, onRemove }: { open: boolean; onClose: () => void; initial: string; logged: boolean; onSave: (t: string) => void; onRemove: () => void }) {
  const [t, setT] = useState(initial);
  useEffect(() => { if (open) setT(initial); }, [open, initial]);
  const now = nowHHMM();
  const bad = !/^\d{2}:\d{2}$/.test(t) || t > now;
  return (
    <Sheet open={open} onClose={onClose} title="When did you get up?">
      <form className="wake-sheet" onSubmit={(e) => { e.preventDefault(); if (!bad) onSave(t); }}>
        <p className="hl-sub">{logged ? 'Correct the time if it is wrong. XP follows the new time.' : 'You opened the app a while after your target. Log the time you actually got up.'}</p>
        <input type="time" className="wake-time" value={t} max={now} onChange={(e) => setT(e.target.value)} aria-label="Wake-up time" />
        {t > now && <p className="hl-sub wake-late">That is later than now.</p>}
        <div className="wake-sheet-actions">
          <Button type="submit" disabled={bad}>Log {/^\d{2}:\d{2}$/.test(t) ? fmtTime(t) : ''}</Button>
          {logged && <Button type="button" variant="ghost" onClick={onRemove}>Remove today's wake-up</Button>}
        </div>
      </form>
    </Sheet>
  );
}

export default function Today() {
  const s = useStore();
  const { habits, habitLogs: logs, tasks, xp, wake, settings, tapWake, settle } = s;
  const d = todayISO();
  const [nowMin, setNow] = useState(nowMinutes);
  const [statsOpen, setStatsOpen] = useState(false);
  const [wakeOpen, setWakeOpen] = useState(false);
  const rejTotal = useStore((st) => st.rejections.length);
  const rejToday = useStore((st) => st.rejections.filter((r) => r.date === d).length);
  useEffect(() => { const t = window.setInterval(() => setNow(nowMinutes()), 60000); return () => window.clearInterval(t); }, []);

  // the page may stay open past midnight: settle yesterday's missed habits as soon as the date changes (idempotent)
  useEffect(() => { settle(); }, [d, settle]);

  const hr = Math.floor(nowMin / 60);
  const greet = hr < 5 ? 'Still up' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  const target = isWeekend(d) && settings.weekendWake ? settings.weekendWake : settings.wakeTime;
  const wakeLog = wake.find((w) => w.date === d);
  const late = wakeLog ? minutes(wakeLog.time) - minutes(target) : 0;
  const onTime = late <= 15;
  const wakeXP = (t: string) => (minutes(t) - minutes(target) <= 15 ? 15 : 5);
  const saveWake = (t: string) => {
    const prev = wakeLog?.time;
    tapWake(t); setWakeOpen(false);
    toast(`Up at ${fmtTime(useStore.getState().wake.find((w) => w.date === d)?.time ?? t)} · +${wakeXP(t)} XP`, { undo: () => (prev ? useStore.getState().tapWake(prev) : useStore.getState().clearWake()) });
  };
  const onUp = () => {
    if (nowMin - minutes(target) > ASK_AFTER_MIN) { setWakeOpen(true); return; }
    tapWake();
    toast(`Up at ${fmtTime(nowHHMM())} · +${wakeXP(nowHHMM())} XP`, { undo: () => useStore.getState().clearWake() });
  };
  const scrollToHabits = () => document.getElementById('habits-due')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });

  const due = useMemo(() => dueToday(habits, logs, d), [habits, logs, d]);
  const todays = useMemo(() => tasks.filter((t) => !t.parentId && (t.date === d || t.horizon === 'today')), [tasks, d]);

  const todayEv = xp.filter((e) => e.date === d);
  const balancedToday = balancedDays(todayEv).length > 0;
  const todayXP = todayEv.reduce((a, e) => a + e.amount, 0) + (balancedToday ? BALANCE_BONUS : 0);
  const xpShown = useCountUp(todayXP);
  const kv = useStore((st) => st.kv);
  const setKV = useStore((st) => st.setKV);
  const removeKV = useStore((st) => st.removeKV);
  const sk = useMemo(() => skillState(logs, kv, d), [logs, kv, d]);
  const skill = SKILLS[sk.today];
  const pickSkill = (id: SkillId) => (id === sk.expected ? removeKV(skillKey(d)) : setKV(skillKey(d), id));

  const [swapOpen, setSwapOpen] = useState(false);

  const habitsDone = due.filter((x) => x.level !== 'none').length;
  const dayPct = due.length ? habitsDone / due.length : 0;
  const now = new Date();
  const weekday = now.toLocaleDateString('en-IN', { weekday: 'long' });
  const dateRest = now.toLocaleDateString('en-IN', { day: 'numeric', month: 'long' });
  const R = 34, C = 2 * Math.PI * R;
  let n = 0;
  const rise = () => ({ ['--i' as string]: n++ });
  const drawn = useAfterFirstFrame(); // the progress ring draws in from empty once the page is on screen
  const habitsRef = useRef<HTMLUListElement>(null); const tasksRef = useRef<HTMLUListElement>(null);
  useFlip(habitsRef, due.map((x) => x.h.id).join());
  useFlip(tasksRef, todays.map((t) => t.id).join());
  const wakeRef = useRef<HTMLSpanElement>(null);
  const hadWake = useRef(!!wakeLog);
  useEffect(() => { if (wakeLog && !hadWake.current) pop(wakeRef.current, 1.08); hadWake.current = !!wakeLog; }, [wakeLog]);
  const linked = !!usePartner();
  const nudge = hr >= 21 && habits.some((h) => !h.archived) && !logs.some((l) => l.date === d);

  return (
    <div className="today">
      <CheersBanner />
      <EveningNudge show={nudge} />
      <section className="card hero enter" style={rise()}>
        <div className="hero-text">
          <div className="t-greet">{greet}, {settings.name}.</div>
          <h1 className="display t-date"><em>{weekday}</em><span>{dateRest}</span></h1>
          <div className="t-skill-line" data-testid="skill-of-day">
            <span className="label">Skill of the day{sk.done ? ' · done' : ''}</span>
            <span>{skill.line}</span>
            {!sk.locked && (
              <Swap k={swapOpen ? 'open' : 'closed'} as="span" className="t-skill-swap">
                {!swapOpen ? <button type="button" onClick={() => setSwapOpen(true)}>Change</button>
                  : sk.swapped ? <button type="button" onClick={() => pickSkill(sk.expected)}>Back to {SKILLS[sk.expected].title}</button>
                  : (['cyber', 'draw', 'photo'] as SkillId[]).filter((x) => x !== sk.today).map((x) => <button type="button" key={x} onClick={() => { pickSkill(x); setSwapOpen(false); }}>Swap to {SKILLS[x].title}</button>)}
              </Swap>
            )}
            {sk.lockReason === 'skipped' && <span className="t-skill-note">Skipped last time, so no swap today.</span>}
          </div>
          <div className="wake">
            <Swap k={wakeLog ? 'done' : 'up'} className="wake-swap">
            {wakeLog ? (
              <div className="wake-done">
                <button type="button" className="wake-fix" onClick={() => setWakeOpen(true)} aria-label={`Woke at ${fmtTime(wakeLog.time)}. Change the time`}><span className="display" ref={wakeRef}>{fmtTime(wakeLog.time)}</span></button>
                <span className={`label ${onTime ? 'wake-ok' : 'wake-late'}`}>{onTime ? 'Up on time' : `Up ${fmtLate(late)} late`}</span>
              </div>
            ) : (
              <button className="btn btn-solid wake-btn" onClick={onUp}><span className="display">I'm up</span><span className="wake-tap">+{wakeXP(nowHHMM())} XP</span></button>
            )}
            </Swap>
            <div className="wake-note">Target {fmtTime(target)}{wakeLog ? ' · tap the time to correct it' : ' · logged with the time you tap'}</div>
          </div>
        </div>
        <HeroEmblem onOpen={() => setStatsOpen(true)} />
        <div className="hero-foot">
          <button type="button" className="hero-hab" onClick={scrollToHabits} aria-label={`${habitsDone} of ${due.length} habits done. Show the habits list`}>
          <div className="prog" aria-hidden="true">
            <svg viewBox="0 0 80 80" width="76" height="76">
              <circle cx="40" cy="40" r={R} className="prog-track" />
              <circle cx="40" cy="40" r={R} className="prog-fill" strokeDasharray={C} strokeDashoffset={drawn ? C * (1 - dayPct) : C} transform="rotate(-90 40 40)" />
            </svg>
            <span className="display prog-n"><Num value={habitsDone} /><small>/{due.length}</small></span>
          </div>
          <div><div className="label">Habits done</div><div className="cap-sub tabular">{due.length ? `${Math.round(dayPct * 100)}% of today's due · see list` : 'Nothing due today'}</div></div>
          </button>
          <div className="hero-sep" />
          <button type="button" className="hero-hab hero-xp" onClick={() => setStatsOpen(true)} aria-label={`XP today ${todayXP}. Open your stats`} data-testid="xp-today">
            <div><div className="label">XP today</div><div className="cap-val display">{todayXP >= 0 ? '+' : ''}{xpShown}</div><div className="cap-sub">{balancedToday ? `incl. +${BALANCE_BONUS} balanced day` : 'tap for your stats'}</div></div>
          </button>
        </div>
      </section>

      <div className="t-grid">
        <div>
          <div id="habits-due" className="t-anchor" /><SectionHeader label="Habits due" right={due.length ? `${habitsDone} of ${due.length}` : undefined} />
          {due.length === 0 ? <p className="t-empty">Nothing is due. Rest is part of the plan.</p> : (
            <ul className="hl card enter" style={rise()} ref={habitsRef}>
              {due.map(({ h, level, week }) => (
                <li key={h.id} data-flip={h.id} className={level === 'full' ? 'is-done' : ''} style={{ ['--c' as string]: statVar(h.stat) }}>
                  <RingTap state={level} label={`Log ${h.name}`} color={statVar(h.stat)}
                    onFull={() => logHabitUndoable(h.id, d, 'full')} onMin={() => logHabitUndoable(h.id, d, 'min')} onClear={() => logHabitUndoable(h.id, d, null)} />
                  <div className="hl-main">
                    <div className={`hl-name${level === 'full' ? ' done' : ''}`}><i className="sdot" />{h.id === SKILL_HABIT ? `${h.name}: ${SKILLS[sk.today].title}` : h.name}</div>
                    <div className="hl-sub">
                      {level === 'min' ? `Minimum: ${h.minimum ?? 'done'}` : h.cadence.type === 'weekly' && week !== undefined ? `${week} of ${h.cadence.perWeek} this week` : h.minimum ? `Minimum: ${h.minimum}` : STAT_LABEL[h.stat]}
                      {level !== 'min' && h.cadence.type === 'weekly' && week !== undefined && h.minimum ? ` · min: ${h.minimum}` : ''}
                    </div>
                  </div>
                  {/* stays in place when logged (fades out) so the +XP chip and the name never jump sideways */}
                  <button className={`minbtn${level === 'none' ? '' : ' gone'}`} onClick={() => logHabitUndoable(h.id, d, 'min')} tabIndex={level === 'none' ? undefined : -1} aria-hidden={level !== 'none' || undefined}>min</button>
                  <span className="t-chip mono">+{h.xp}</span>
                </li>
              ))}
            </ul>
          )}

          {linked && <><SectionHeader label="Together" right="today" /><CoupleTiles date={d} style={rise()} /></>}

          <SectionHeader label="Tasks" right={todays.length ? `${todays.filter((t) => t.done).length} of ${todays.length}` : undefined} />
          {todays.length === 0 ? <p className="t-empty">No tasks for today. Add one from Tasks when something matters.</p> : (
            <ul className="hl card enter" style={rise()} ref={tasksRef}>
              {todays.map((t) => {
                const subs = tasks.filter((x) => x.parentId === t.id);
                return (
                  <li key={t.id} data-flip={t.id} className={t.done ? 'is-done' : ''} style={{ ['--c' as string]: statVar(t.stat) }}>
                    <Ring state={t.done ? 'full' : 'none'} color={statVar(t.stat)} label={`Toggle ${t.title}`} onClick={() => toggleTaskUndoable(t.id)} />
                    <div className="hl-main">
                      <div className={`hl-name${t.done ? ' done' : ''}`}><i className="sdot" />{t.title}</div>
                      <div className="hl-sub tabular">{t.context}{subs.length ? ` · ${subs.filter((x) => x.done).length} of ${subs.length} subtasks` : ''}</div>
                    </div>
                    <span className="t-chip mono">+{[0, 10, 20, 40][t.effort]}</span>
                  </li>
                );
              })}
            </ul>
          )}

          <SectionHeader label="Mood" right="check-in" />
          <MoodCheckIn date={d} hour={hr} style={rise()} compact />
        </div>

        <aside className="t-rail">
          <SectionHeader label="The 1,000" />
          <Link to="/rejections" className="card rail-block enter rj-widget" style={rise()} aria-label="Open the rejections tracker">
            <div className="rj-w-top"><span className="xp-big display">{rejTotal}</span><span className="rj-w-of">/ {REJECTION_GOAL.toLocaleString()}</span></div>
            <RejectionMeter total={rejTotal} compact />
            <div className="hl-sub" style={{ marginTop: 12 }}>{rejToday > 0 ? `${rejToday} logged today. Keep going.` : 'None logged today. Log one →'}</div>
          </Link>
        </aside>
      </div>
      <StatsSheet open={statsOpen} onClose={() => setStatsOpen(false)} />
      <WakeSheet open={wakeOpen} onClose={() => setWakeOpen(false)} initial={wakeLog?.time ?? nowHHMM()} logged={!!wakeLog} onSave={saveWake}
        onRemove={() => { const prev = wakeLog?.time; useStore.getState().clearWake(); setWakeOpen(false); if (prev) toast('Wake-up removed', { undo: () => useStore.getState().tapWake(prev) }); }} />
    </div>
  );
}
