import type { Stat, XPEvent } from '../types';

export const STATS: Stat[] = ['body', 'mind', 'skill', 'discipline'];
export const STAT_LABEL: Record<Stat, string> = { body: 'Body', mind: 'Mind', skill: 'Skill', discipline: 'Discipline' };

/** XP needed to go from level L to L+1. Gentle curve. */
export const xpForLevel = (level: number) => Math.round(100 + (level - 1) * 60 + Math.pow(level - 1, 1.6) * 8);

export interface LevelInfo { level: number; into: number; need: number; pct: number; total: number }

/** Total XP (never negative) -> level info. Level never drops below what's earned; floor at 0 total. */
export function levelFromXP(totalRaw: number): LevelInfo {
  const total = Math.max(0, totalRaw);
  let level = 1, rest = total;
  while (rest >= xpForLevel(level)) { rest -= xpForLevel(level); level++; }
  const need = xpForLevel(level);
  return { level, into: rest, need, pct: rest / need, total };
}

/** XP per stat, floored at 0 at every step (in date order, a day's gains before its penalties): penalties can take a
    stat down to 0 but never into debt, so XP earned after a bad stretch always counts. */
export function sumByStat(events: XPEvent[]): Record<Stat, number> {
  const out: Record<Stat, number> = { body: 0, mind: 0, skill: 0, discipline: 0 };
  const sorted = [...events].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.amount - a.amount));
  for (const e of sorted) if (out[e.stat] !== undefined) out[e.stat] = Math.max(0, out[e.stat] + e.amount);
  return out;
}

/** Raw combined XP of all four stats (the Rewards currency and the "total XP" figure). The overall LEVEL uses overallInfo. */
export const overallXP = (events: XPEvent[]) => Object.values(sumByStat(events)).reduce((a, b) => a + b, 0);

/* ---- Overall level: 1.5x the stat curve, a soft cap for lopsided stats, and a balanced-day bonus ---- */
export const OVERALL_FACTOR = 1.5;
/** A stat more than this many levels above the weakest stat sends only half of the XP beyond that line to the overall level. */
export const SOFT_CAP_GAP = 2;
/** XP toward the overall level on a day with XP earned in all four stats. Derived, never stored. */
export const BALANCE_BONUS = 7;

/** Level info on any per-level cost curve. */
function levelOn(totalRaw: number, cost: (level: number) => number): LevelInfo {
  const total = Math.max(0, totalRaw);
  let level = 1, rest = total;
  while (rest >= cost(level)) { rest -= cost(level); level++; }
  const need = cost(level);
  return { level, into: rest, need, pct: rest / need, total };
}
export const xpForOverallLevel = (level: number) => Math.round(xpForLevel(level) * OVERALL_FACTOR);
/** Total stat XP needed to reach `level` from zero. */
export const xpToReach = (level: number) => { let t = 0; for (let l = 1; l < level; l++) t += xpForLevel(l); return t; };

/** Days (sorted) on which all four stats ended the day with net XP above zero. */
export function balancedDays(events: XPEvent[]): string[] {
  const by = new Map<string, Record<Stat, number>>();
  for (const e of events) {
    const d = by.get(e.date) ?? { body: 0, mind: 0, skill: 0, discipline: 0 };
    if (d[e.stat] !== undefined) d[e.stat] += e.amount;
    by.set(e.date, d);
  }
  return [...by].filter(([, d]) => STATS.every((s) => d[s] > 0)).map(([d]) => d).sort();
}

export interface OverallInfo extends LevelInfo {
  /** XP per stat (floored), and the part of it that counts toward the overall level after the soft cap */
  stats: Record<Stat, number>; counted: Record<Stat, number>;
  /** stats currently slowed by the soft cap, and the XP line above which their XP counts half */
  capped: Stat[]; capLine: number;
  bonus: number; bonusDays: number;
  /** 0..1, 1 = all four stats have equal XP */
  balance: number;
  weakest: Stat;
  /** true when one stat is clearly behind (a level behind the strongest, or balance under 85%) */
  lagging: boolean;
}

export function overallInfo(events: XPEvent[]): OverallInfo {
  const stats = sumByStat(events);
  const levels = Object.fromEntries(STATS.map((s) => [s, levelFromXP(stats[s]).level])) as Record<Stat, number>;
  const weakest = STATS.reduce((a, b) => (stats[b] < stats[a] ? b : a), STATS[0]);
  const capLine = xpToReach(levels[weakest] + SOFT_CAP_GAP);
  const counted = {} as Record<Stat, number>; const capped: Stat[] = [];
  for (const s of STATS) {
    const over = stats[s] - capLine;
    counted[s] = over > 0 ? capLine + over / 2 : stats[s];
    if (over > 0) capped.push(s);
  }
  const bonusDays = balancedDays(events).length;
  const bonus = bonusDays * BALANCE_BONUS;
  const sum = STATS.reduce((a, s) => a + counted[s], 0) + bonus;
  const max = Math.max(...STATS.map((s) => stats[s]));
  const balance = max > 0 ? STATS.reduce((a, s) => a + stats[s] / max, 0) / STATS.length : 1;
  const maxLevel = Math.max(...STATS.map((s) => levels[s]));
  const info = levelOn(Math.floor(sum), xpForOverallLevel);
  return { ...info, stats, counted, capped, capLine, bonus, bonusDays, balance, weakest, lagging: max > 0 && (maxLevel > levels[weakest] || balance < 0.85) };
}

export const TASK_XP = { 1: 10, 2: 20, 3: 40 } as const;
export const MISSED_PENALTY = 8; // per missed scheduled habit-day, applied by store.settleDay
