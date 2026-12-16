import type { Habit, HabitLog, ISODate, Rejection, Reward, Workout, XPEvent } from '../../types';
import { overallInfo, overallXP } from '../../lib/xp';
import { dayResult } from '../../couple/rules';

/* Win detection, pure: take a snapshot of the numbers that matter, compare two snapshots, list what was won in between.
   The component (Celebrate.tsx) decides WHEN to compare (only after a tap, never on the first load or a big sync pull). */

export type WinKind = 'levelup' | 'allhabits' | 'pr' | 'rej10' | 'rej100' | 'reward' | 'duo';
export interface Win {
  /** dedupe key, also stored in localStorage once shown */
  key: string;
  kind: WinKind;
  /** true = full-screen moment, false = burst + card */
  big: boolean;
  title: string;
  line: string;
  /** the big number shown in a full-screen moment */
  value?: string;
  /** the partner's name when it is their win */
  who?: string;
}

export interface Snap {
  level: number;
  /** today's date when every habit due today is done (and at least one was due), else null */
  allDone: ISODate | null;
  rejections: number;
  /** best set per exercise: weight*1000+reps for kg, reps (or seconds) otherwise */
  prs: Record<string, number>;
  /** pending rewards whose XP cost is reached */
  unlocked: string[];
  /** sizes of the lists, to spot a sync pull (many records at once) */
  sizes: number;
}

export interface SnapInput { habits: Habit[]; habitLogs: HabitLog[]; xp: XPEvent[]; rejections: Rejection[]; workouts: Workout[]; rewards?: Reward[] }

export const setScore = (s: { reps: number; weight: number; unit: string }) => (s.unit === 'kg' ? Math.round(s.weight * 1000) + s.reps : s.reps);

export function bestSets(workouts: Workout[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const w of workouts) for (const s of w.sets ?? []) {
    if (!s || !s.exercise || !(s.reps > 0)) continue;
    const k = `${s.exercise.trim().toLowerCase()}|${s.unit}`;
    const v = setScore(s);
    if (!(k in out) || v > out[k]) out[k] = v;
  }
  return out;
}

export function snapshot(d: SnapInput, date: ISODate): Snap {
  const r = dayResult(d.habits, d.habitLogs, date);
  const total = overallXP(d.xp);
  const unlocked = (d.rewards ?? []).filter((x) => !x.claimedAt && x.cost > 0 && total >= x.cost).map((x) => x.id).sort();
  return {
    level: overallInfo(d.xp).level,
    allDone: r.due > 0 && r.done >= r.due ? date : null,
    rejections: d.rejections.length,
    prs: bestSets(d.workouts),
    unlocked,
    sizes: d.xp.length + d.habitLogs.length + d.rejections.length + d.workouts.length,
  };
}

/** More than this many new records in one change = a sync pull or an import, not a tap: re-baseline without celebrating. */
export const PULL_JUMP = 6;
export const looksLikePull = (a: Snap, b: Snap) => b.sizes - a.sizes > PULL_JUMP || b.level - a.level > 2;

const exName = (k: string) => { const n = k.split('|')[0]; return n.charAt(0).toUpperCase() + n.slice(1); };
const fmtPR = (k: string, v: number) => {
  const unit = k.split('|')[1];
  if (unit === 'kg') { const kg = Math.floor(v / 1000); const reps = v % 1000; return `${kg} kg × ${reps}`; }
  return unit === 'sec' ? `${v} s` : `${v} reps`;
};

/** What was won between two snapshots. `who` = partner name (their wins: no reward unlocks, keys carry their id). */
export function diff(a: Snap, b: Snap, opts: { who?: string; id?: string; rewardTitle?: (id: string) => string } = {}): Win[] {
  const wins: Win[] = [];
  const p = opts.who ? `p:${opts.id ?? opts.who}:` : '';
  const who = opts.who;
  if (b.level > a.level) wins.push({
    key: `${p}lvl:${b.level}`, kind: 'levelup', big: !who, value: String(b.level), who,
    title: who ? `${who} levelled up` : 'Level up', line: who ? `Now level ${b.level}` : `You reached level ${b.level}`,
  });
  if (b.allDone && b.allDone !== a.allDone) wins.push({
    key: `${p}allhabits:${b.allDone}`, kind: 'allhabits', big: false, who,
    title: who ? `${who} finished every habit` : 'Every habit done', line: who ? 'All of today’s habits, done' : 'All of today’s habits. Clean sweep.',
  });
  const hundred = Math.floor(b.rejections / 100) > Math.floor(a.rejections / 100);
  const ten = Math.floor(b.rejections / 10) > Math.floor(a.rejections / 10);
  if (hundred) {
    const n = Math.floor(b.rejections / 100) * 100;
    wins.push({ key: `${p}rej:${n}`, kind: 'rej100', big: !who, value: String(n), who, title: who ? `${who} hit ${n} rejections` : `${n} rejections`, line: `${n} of 1,000. Keep asking.` });
  } else if (ten) {
    const n = Math.floor(b.rejections / 10) * 10;
    wins.push({ key: `${p}rej:${n}`, kind: 'rej10', big: false, value: String(n), who, title: who ? `${who} hit ${n} rejections` : `${n} rejections`, line: `${n} of 1,000` });
  }
  for (const [k, v] of Object.entries(b.prs)) {
    const before = a.prs[k];
    if (before === undefined || v <= before) continue; // a first-ever set is not a record
    wins.push({ key: `${p}pr:${k}:${v}`, kind: 'pr', big: false, who, title: who ? `${who} set a record` : 'New record', line: `${exName(k)}: ${fmtPR(k, v)}` });
  }
  if (!who) for (const id of b.unlocked) if (!a.unlocked.includes(id)) {
    const t = opts.rewardTitle?.(id) ?? 'A reward';
    wins.push({ key: `reward:${id}`, kind: 'reward', big: false, title: 'Reward unlocked', line: t });
  }
  return wins;
}

/** Duo streak milestones (days in a row you both had a good day). */
export const DUO_MILESTONES = [3, 7, 14, 21, 30, 50, 75, 100, 150, 200, 250, 300, 365, 500, 730, 1000];
export function duoWins(before: number, after: number, coupleId: string, partner: string): Win[] {
  const hit = DUO_MILESTONES.filter((m) => before < m && after >= m);
  if (!hit.length) return [];
  const n = hit[hit.length - 1];
  return [{ key: `duo:${coupleId}:${n}`, kind: 'duo', big: true, value: String(n), title: `${n}-day duo streak`, line: `You and ${partner}, ${n} days in a row` }];
}

/** QA: ?celebrate=levelup|allhabits|pr|rej10|rej100|reward|duo|partner */
export function sampleWin(kind: string): Win | null {
  const k = `qa:${kind}:${Date.now()}`;
  switch (kind) {
    case 'levelup': return { key: k, kind: 'levelup', big: true, value: '12', title: 'Level up', line: 'You reached level 12' };
    case 'allhabits': return { key: k, kind: 'allhabits', big: false, title: 'Every habit done', line: 'All of today’s habits. Clean sweep.' };
    case 'pr': return { key: k, kind: 'pr', big: false, title: 'New record', line: 'Bench press: 60 kg × 5' };
    case 'rej10': return { key: k, kind: 'rej10', big: false, value: '40', title: '40 rejections', line: '40 of 1,000' };
    case 'rej100': return { key: k, kind: 'rej100', big: true, value: '100', title: '100 rejections', line: '100 of 1,000. Keep asking.' };
    case 'reward': return { key: k, kind: 'reward', big: false, title: 'Reward unlocked', line: 'New headphones' };
    case 'duo': return { key: k, kind: 'duo', big: true, value: '14', title: '14-day duo streak', line: 'You and Keneisha, 14 days in a row' };
    case 'partner': return { key: k, kind: 'levelup', big: false, value: '6', who: 'Keneisha', title: 'Keneisha levelled up', line: 'Now level 6' };
    default: return null;
  }
}
