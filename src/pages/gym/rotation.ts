/* Rotation engine for the gym plans. Pure functions, no React, so it is unit-tested (tests/unit/gymRotation.test.ts).

   A plan is a cycle of sessions (Plan A: 6, Plan B: 8; the free day sits outside the cycle). There are no fixed weekdays:
   - "Up next" is the session that was done the longest ago (never done = oldest, ties follow the cycle order), so a skipped
     session stays next and a session you picked instead just moves to the back.
   - A session is OVERDUE, and locked in as next, when it has not been done for 2 cycles of sessions (2 x N) OR for
     2 cycles + 3 calendar days (2 x N + 3 days), whichever comes first. The most overdue goes first.
   - One day off at most, never two in a row. An off day (or "can't today") still has minimal work, does not move the cycle,
     and the day after it must be a full session. */

export type PlanKey = 'A' | 'B';
export type EntryKind = 'full' | 'off' | 'cant' | 'free';
export interface GymEntry { date: string; plan: PlanKey; session: string; kind: EntryKind }
export interface CycleItem { id: string; name: string }

export const limitsFor = (n: number) => ({ sessions: 2 * n, days: 2 * n + 3 });
export const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const addDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export interface SessionStatus {
  id: string; name: string; last: string | null; neverDone: boolean;
  daysSince: number; sessionsSince: number; overdue: boolean;
  /** 0..1+ : how close to the limit, the larger of the session and day ratios */
  pressure: number;
}
export interface Analysis {
  statuses: SessionStatus[];
  limits: { sessions: number; days: number };
  /** the session to do next (the most overdue if any is overdue) */
  next: string | null;
  locked: boolean;
  /** a full session already logged today */
  doneToday: GymEntry | null;
  offToday: GymEntry | null;
  yesterdayOff: boolean;
  /** today must be a full session (yesterday was an off day) */
  mustTrain: boolean;
  offAllowed: boolean;
  /** distinct days with any entry in the last 7 days, today included */
  trained7: number;
}

export function analyse(cycle: CycleItem[], all: GymEntry[], plan: PlanKey, today: string, planStart: string): Analysis {
  const mine = all.filter((e) => e.plan === plan);
  const ids = new Set(cycle.map((c) => c.id));
  // chronological (stable: ties keep log order)
  const full = mine.map((e, i) => ({ e, i })).filter(({ e }) => e.kind === 'full' && ids.has(e.session) && e.date <= today)
    .sort((a, b) => (a.e.date === b.e.date ? a.i - b.i : a.e.date < b.e.date ? -1 : 1)).map((x) => x.e);
  const limits = limitsFor(cycle.length);

  const statuses: SessionStatus[] = cycle.map((c) => {
    let lastIdx = -1;
    for (let i = full.length - 1; i >= 0; i--) if (full[i].session === c.id) { lastIdx = i; break; }
    const last = lastIdx >= 0 ? full[lastIdx].date : null;
    const sessionsSince = lastIdx >= 0 ? full.length - 1 - lastIdx : full.length;
    const daysSince = last ? dayDiff(last, today) : Math.max(0, dayDiff(planStart, today));
    const overdue = sessionsSince >= limits.sessions || daysSince >= limits.days;
    return { id: c.id, name: c.name, last, neverDone: last === null, daysSince, sessionsSince, overdue, pressure: Math.max(sessionsSince / limits.sessions, daysSince / limits.days) };
  });

  const overdue = statuses.filter((s) => s.overdue).sort((a, b) => b.pressure - a.pressure);
  let next: string | null = null; let locked = false;
  if (overdue.length) { next = overdue[0].id; locked = true; }
  else if (statuses.length) {
    // least recently done; never-done sessions are oldest and keep the cycle order
    const lastIndex = (id: string) => { for (let i = full.length - 1; i >= 0; i--) if (full[i].session === id) return i; return -1; };
    next = [...cycle].map((c, order) => ({ id: c.id, li: lastIndex(c.id), order })).sort((a, b) => a.li - b.li || a.order - b.order)[0].id;
  }

  const doneToday = [...mine].reverse().find((e) => e.date === today && e.kind === 'full') ?? null;
  const offToday = [...mine].reverse().find((e) => e.date === today && (e.kind === 'off' || e.kind === 'cant')) ?? null;
  const y = addDay(today, -1);
  const yEntries = mine.filter((e) => e.date === y);
  const yesterdayOff = yEntries.some((e) => e.kind === 'off' || e.kind === 'cant') && !yEntries.some((e) => e.kind === 'full' || e.kind === 'free');
  const week = new Set(mine.filter((e) => e.date <= today && dayDiff(e.date, today) < 7).map((e) => e.date));
  return {
    statuses, limits, next, locked, doneToday, offToday, yesterdayOff,
    mustTrain: yesterdayOff && !doneToday,
    offAllowed: !yesterdayOff && !doneToday && !offToday,
    trained7: week.size,
  };
}

/** Add an entry. One full/free entry per session per day; one off/can't entry per day (a real session replaces it). */
export function withEntry(all: GymEntry[], e: GymEntry): GymEntry[] {
  const same = (x: GymEntry) => x.plan === e.plan && x.date === e.date;
  if (e.kind === 'off' || e.kind === 'cant') return [...all.filter((x) => !(same(x) && (x.kind === 'off' || x.kind === 'cant'))), e];
  // a real session cancels that day's off marker
  const rest = all.filter((x) => !(same(x) && (x.kind === 'off' || x.kind === 'cant')) && !(same(x) && x.session === e.session && x.kind === e.kind));
  return [...rest, e];
}
export const withoutToday = (all: GymEntry[], plan: PlanKey, date: string, kinds: EntryKind[]): GymEntry[] => all.filter((x) => !(x.plan === plan && x.date === date && kinds.includes(x.kind)));

/** "3 days ago", "yesterday", "today" */
export const agoText = (days: number): string => (days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`);

/** Drop entries older than `keepDays` so the synced log stays small. The limits only look back about 3 weeks, so this never changes a result. */
export const pruneEntries = (all: GymEntry[], today: string, keepDays = 120): GymEntry[] => all.filter((e) => dayDiff(e.date, today) <= keepDays);
