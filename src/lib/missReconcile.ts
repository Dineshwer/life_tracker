import { useStore } from '../store';
import type { Habit, HabitLog, XPEvent } from '../types';
import { weekDays } from './dates';
import { MISSED_PENALTY } from './xp';

/* Missed-day penalties that the logs prove wrong are corrected, whichever device wrote them.

   Why: settle() runs when the app opens, with whatever this device has. A device that opens before it has pulled a log made
   elsewhere charges "Missed: X" for a day that was done (seen live on 2026-12-02: log at 22:12 on the laptop, penalty at 07:00
   from the phone). Delaying settle cannot fully prevent it (a device can be offline for days), so the data heals itself instead:
   - a daily penalty  miss:<habit>:<date>        is removed when a log exists for that habit and day
   - a weekly penalty miss:<habit>:wk:<sunday>   is recomputed from that week's logs (removed when the target was met)
   It only ever removes or shrinks a penalty because of a log; it never adds one, so it cannot fight settle() or the
   "clear a settled day" rule in logHabit. The correction syncs like any other edit. */

const DAILY = /^miss:(.+):(\d{4}-\d{2}-\d{2})$/;
const WEEKLY = /^miss:(.+):wk:(\d{4}-\d{2}-\d{2})$/;

/** Pure: the corrected XP list, or null when nothing needs to change. */
export function reconcileMisses(habits: Habit[], logs: HabitLog[], xp: XPEvent[]): XPEvent[] | null {
  if (!xp.some((e) => e.ref?.startsWith('miss:'))) return null;
  const logged = new Set(logs.map((l) => `${l.habitId}\n${l.date}`));
  const byId = new Map(habits.map((h) => [h.id, h]));
  let changed = false;
  const out: XPEvent[] = [];
  for (const e of xp) {
    const ref = e.ref ?? '';
    const wk = WEEKLY.exec(ref);
    if (wk) {
      const h = byId.get(wk[1]);
      if (h?.cadence.type === 'weekly') {
        const done = weekDays(wk[2]).filter((d) => logged.has(`${h.id}\n${d}`)).length;
        const want = -MISSED_PENALTY * Math.max(0, h.cadence.perWeek - done);
        if (want === 0) { changed = true; continue; }
        if (want > e.amount) { changed = true; out.push({ ...e, amount: want }); continue; }   // fewer days short: smaller penalty
      }
      out.push(e); continue;
    }
    const day = DAILY.exec(ref);
    if (day && logged.has(`${day[1]}\n${day[2]}`)) { changed = true; continue; }
    out.push(e);
  }
  return changed ? out : null;
}

/** Keep the store corrected: after every change to logs or XP (local edits and synced rows alike). */
export function scheduleMissReconcile(): () => void {
  const run = () => {
    const s = useStore.getState();
    const next = reconcileMisses(s.habits, s.habitLogs, s.xp);
    if (next) useStore.setState({ xp: next });
  };
  try { run(); } catch { /* storage unavailable */ }
  return useStore.subscribe((s, prev) => {
    if (s.habitLogs !== prev.habitLogs || s.xp !== prev.xp || s.habits !== prev.habits) run();
  });
}
