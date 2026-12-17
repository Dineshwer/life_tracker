import { useEffect, useMemo, useRef, useState } from 'react';
import { Collapse, Num, Swap, useThumb } from '../components/motion';
import { DUR, reduceMotion, useAfterFirstFrame, useFlip } from '../lib/motion';
import { useStore } from '../store';
import type { Habit, Stat } from '../types';
import { Button, Page, SectionHeader, Sheet } from '../components/ui';
import { IconFlame, IconPlus } from '../components/icons';
import { STATS, STAT_LABEL } from '../lib/xp';
import { addDays, fromISO, today } from '../lib/dates';
import { logHabitUndoable } from '../lib/feedback';
import { MISSED_PENALTY } from '../lib/xp';
import Heatmap from './habits/Heatmap';
import HabitSheet from './habits/HabitSheet';
import { cadenceText, isSched, logSet, streak, weekly } from './habits/stats';
import './habits/habits.css';
import { synced } from '../lib/synced';

type Metric = 'streaks' | 'heatmap' | 'percentage';
const KEY = 'ledger-habit-view';
const ALL: Metric[] = ['streaks', 'heatmap', 'percentage'];
const loadView = (): Metric[] => {
  try { const v = JSON.parse(synced.getItem(KEY) ?? ''); if (Array.isArray(v)) return v.filter((x) => ALL.includes(x)); } catch { /* ignore */ }
  return ALL;
};

/** Keeps something on screen for a moment after it is switched off so it can fade out (Collapse is for blocks; this is for grid cells). */
function usePresence(on: boolean): { mounted: boolean; leaving: boolean; changed: boolean } {
  const [mounted, setMounted] = useState(on);
  const changed = useRef(false); const first = useRef(on);
  if (on !== first.current) { changed.current = true; first.current = on; }
  useEffect(() => {
    if (on) { setMounted(true); return; }
    if (reduceMotion()) { setMounted(false); return; }
    const t = window.setTimeout(() => setMounted(false), DUR.fast + 20); return () => window.clearTimeout(t);
  }, [on]);
  return { mounted: on || mounted, leaving: !on, changed: changed.current };
}
const cellCls = (p: { leaving: boolean; changed: boolean }) => (p.leaving ? ' hb-cell-out' : p.changed ? ' mo-swap' : '');

/** None / Min / Full for one day, with a thumb that glides to the chosen one. */
function FixSeg({ habit, d, cur }: { habit: Habit; d: string; cur: 'none' | 'min' | 'full' }) {
  const ref = useRef<HTMLDivElement>(null);
  const opts = ['none', 'min', 'full'] as const;
  useThumb(ref, opts.indexOf(cur));
  return (
    <div className="hb-fix-seg" role="group" aria-label={`${habit.name}, ${d}`} ref={ref}>
      <span className="mo-thumb hb-fix-thumb" aria-hidden />
      {opts.map((lv) => (
        <button key={lv} type="button" data-thumb aria-pressed={cur === lv} className={cur === lv ? 'on' : ''}
          onClick={() => logHabitUndoable(habit.id, d, lv === 'none' ? null : lv)}>{lv === 'none' ? 'Not done' : lv === 'min' ? 'Min' : 'Full'}</button>
      ))}
    </div>
  );
}

/** Set any of the last 7 days to none / minimum / full. Logging a missed day takes its penalty back; clearing a settled day puts it back. */
function FixDays({ habit, onClose }: { habit: Habit | null; onClose: () => void }) {
  const logs = useStore((s) => s.habitLogs);
  const t0 = today();
  const days = Array.from({ length: 7 }, (_, i) => addDays(t0, -i));
  // keep the last habit while the sheet slides away, so it does not empty out on the way down
  const lastRef = useRef(habit); if (habit) lastRef.current = habit;
  const shownHabit = habit ?? lastRef.current;
  return (
    <Sheet open={!!habit} onClose={onClose} title={shownHabit ? shownHabit.name : ''}>
      {shownHabit && ((habit) => (
        <div className="hb-fix">
          <p className="hb-fix-note">Forgot to tick a day? Set it here. A missed day costs {MISSED_PENALTY} XP; logging it takes that back.</p>
          {days.map((d) => {
            const cur = logs.find((l) => l.habitId === habit.id && l.date === d)?.level ?? 'none';
            const missed = cur === 'none' && d < t0 && isSched(habit, d);
            return (
              <div className="hb-fix-row" key={d}>
                <div className="hb-fix-day">
                  <span>{d === t0 ? 'Today' : d === addDays(t0, -1) ? 'Yesterday' : fromISO(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
                  {missed && <small className="hb-fix-miss">missed</small>}
                </div>
                <FixSeg habit={habit} d={d} cur={cur} />
              </div>
            );
          })}
        </div>
      ))(shownHabit)}
    </Sheet>
  );
}

export default function Habits() {
  const habits = useStore((s) => s.habits);
  const logs = useStore((s) => s.habitLogs);
  const upsert = useStore((s) => s.upsert);
  const [view, setView] = useState<Metric[]>(loadView);
  const [editing, setEditing] = useState<Habit | null>(null);
  const [open, setOpen] = useState(false);
  const [fixing, setFixing] = useState<Habit | null>(null);

  const toggle = (m: Metric) => {
    const next = view.includes(m) ? view.filter((x) => x !== m) : ALL.filter((x) => x === m || view.includes(x));
    setView(next);
    try { synced.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };
  const show = (m: Metric) => view.includes(m);
  const pStreak = usePresence(show('streaks'));
  const pPct = usePresence(show('percentage'));
  const drawn = useAfterFirstFrame();
  const listRef = useRef<HTMLDivElement>(null);

  const active = habits.filter((h) => !h.archived);
  const archived = habits.filter((h) => h.archived);

  const rows = useMemo(() => active.map((h) => {
    const m = logSet(logs, h.id);
    return { h, m, st: streak(h, m), wk: weekly(h, m) };
  }), [active, logs]);

  const overall = rows.length ? rows.reduce((a, r) => a + r.wk, 0) / rows.length : 0;
  const best = rows.reduce((a, r) => (r.st.unit === 'd' ? Math.max(a, r.st.n) : a), 0);
  const holding = rows.filter((r) => r.st.n > 0).length;

  const aggLevel = (d: string) => {
    const sched = active.filter((h) => isSched(h, d) || (h.cadence.type === 'weekly' && logSet(logs, h.id).has(d)));
    if (!sched.length) return -1;
    const done = sched.filter((h) => logSet(logs, h.id).has(d)).length;
    return done === 0 ? 0 : Math.max(1, Math.ceil((done / sched.length) * 4));
  };

  const edit = (h: Habit | null) => { setEditing(h); setOpen(true); };
  // rows glide to their new place when a habit is archived, restored or moved to another stat; new ones rise in
  useFlip(listRef, habits.map((h) => `${h.id}:${h.stat}:${h.archived ? 1 : 0}`).join());

  const ringPct = overall;
  const R = 62, CIRC = 2 * Math.PI * R;
  const t0 = today();
  const week = Array.from({ length: 7 }, (_, i) => addDays(t0, i - 6));
  let n = 0;

  return (
    <Page title="Habits" kicker={`${active.length} active`} actions={<Button variant="ghost" onClick={() => edit(null)}><IconPlus size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />Add</Button>}>
      <section className="card hb-hero enter" style={{ ['--i' as string]: 0 }}>
        <div className="hb-score">
          <div className="hb-ringw" role="img" aria-label={`Weekly score ${Math.round(overall * 100)} percent`}>
            <svg viewBox="0 0 150 150">
              <circle cx="75" cy="75" r={R} fill="none" stroke="var(--line-strong)" strokeWidth="1.5" />
              <circle className={`hb-arc${show('percentage') ? '' : ' off'}`} cx="75" cy="75" r={R} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeDasharray={CIRC} strokeDashoffset={drawn && show('percentage') ? CIRC * (1 - ringPct) : CIRC} transform="rotate(-90 75 75)" />
            </svg>
            <div className="c"><Swap k={show('percentage') ? 'pct' : 'off'}>{show('percentage') ? <div className="display hb-big"><Num value={Math.round(overall * 100)} /><small>%</small></div> : <div className="display hb-big" style={{ color: 'var(--faint)' }}>&mdash;</div>}</Swap></div>
          </div>
          <div>
            <div className="label">Weekly score</div>
            <h2 className="display hb-lede"><Swap k={overall >= 0.8 ? 'a' : overall >= 0.5 ? 'b' : 'c'} as="span">{overall >= 0.8 ? 'Locked in.' : overall >= 0.5 ? 'Holding steady.' : 'Room to grow.'}</Swap></h2>
            <div className="hb-metrics" role="group" aria-label="Metrics shown">
              {ALL.map((m) => <button key={m} className="hb-chip" aria-pressed={show(m)} onClick={() => toggle(m)}>{m}</button>)}
            </div>
          </div>
        </div>
        <div className="hb-aside">
          <Collapse open={show('streaks')}>
            <div className="hb-best">
              <div><div className="label">Longest running</div><div className="display n"><Num value={best} /><span className="label"> days</span></div></div>
              <div><div className="label">Holding streaks</div><div className="display n"><Num value={holding} /><span className="label"> of {rows.length}</span></div></div>
            </div>
          </Collapse>
          <Collapse open={show('heatmap')}><Heatmap color="var(--accent)" level={aggLevel} label="Overall 12-week completion" /></Collapse>
        </div>
      </section>

      <div className="hb-lists" ref={listRef}>
      {STATS.map((s: Stat) => {
        const g = rows.filter((r) => r.h.stat === s);
        if (!g.length) return null;
        const color = `var(--${s})`;
        return (
          <section className="hb-group" key={s}>
            <SectionHeader label={STAT_LABEL[s]} right={<><i className="hb-dot" style={{ background: color }} />{g.length}</>} />
            <div className="hb-list">
            {g.map(({ h, m, st, wk }) => (
              <div className="card hb-row enter" key={h.id} data-flip={h.id} style={{ ['--c' as string]: color, ['--i' as string]: 1 + Math.min(n++, 10) }}>
                <div className="hb-id">
                  <button className="name" onClick={() => edit(h)}>{h.name}</button>
                  <div className="hb-cad">{h.mustDo && <span className="hb-must-tag">must-do</span>}{cadenceText(h)} &middot; {h.xp} XP</div>
                </div>
                {pStreak.mounted && (
                  <div className={`hb-streak${st.n ? ' on' : ''}${cellCls(pStreak)}`} title="Current streak">
                    <IconFlame size={18} />
                    <span className="display v"><Num value={st.n} /></span><i>{st.unit}</i>
                  </div>
                )}
                <button type="button" className="hb-week" onClick={() => setFixing(h)} aria-label={`${h.name}: last 7 days. Tap to fix a day`} title="Tap to fix a day">
                  {week.map((d) => {
                    const l = m.get(d);
                    const st2 = l ? (l.level === 'full' ? 'full' : 'min') : isSched(h, d) ? 'miss' : 'off';
                    return <span key={d} className={`hb-d hb-d-${st2}${d === t0 ? ' hb-now' : ''}`} />;
                  })}
                </button>
                {pPct.mounted && <div className={`hb-pct${cellCls(pPct)}`}><span className="display v"><Num value={Math.round(wk * 100)} /></span><i>%</i></div>}
                <Collapse open={show('heatmap')} className="hb-hm">
                  <Heatmap color={color} label={`${h.name} 12-week history`} level={(d) => {
                    const l = m.get(d); if (l) return l.level === 'full' ? 4 : 2;
                    if (h.cadence.type === 'weekly') return d < addDays(today(), 0) ? 0 : -1;
                    return isSched(h, d) ? (d < today() ? 0 : -1) : -1;
                  }} />
                </Collapse>
              </div>
            ))}
            </div>
          </section>
        );
      })}
      {!active.length && <p className="hb-empty">No habits yet. Add one to begin.</p>}

      {archived.length > 0 && (
        <section className="hb-arch">
          <SectionHeader label="Archived" right={archived.length} />
          <div className="hb-list">
          {archived.map((h) => <div className="card hb-arow" key={h.id} data-flip={h.id}><div><button className="name" onClick={() => edit(h)}>{h.name}</button><div className="hb-cad">{STAT_LABEL[h.stat]} &middot; {cadenceText(h)}</div></div></div>)}
          </div>
        </section>
      )}

      </div>

      <FixDays habit={fixing} onClose={() => setFixing(null)} />
      <HabitSheet habit={editing} open={open} onClose={() => setOpen(false)} onSave={(h) => upsert('habits', h)} />
    </Page>
  );
}
