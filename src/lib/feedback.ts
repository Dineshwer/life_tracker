import { useStore } from '../store';
import { toast } from '../components/Toast';
import { TASK_XP } from './xp';
import { playSound } from './sound';
import { haptic } from './haptic';
import { fromISO, today } from './dates';
import type { ISODate } from '../types';

/* Actions that confirm themselves with a toast and can be undone. Screens call these instead of the raw store actions. */

const dayLabel = (d: ISODate) => (d === today() ? '' : ` on ${fromISO(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}`);

/** Log a habit (full / min / clear) for a day, with "Meditation, full +20 XP · Undo". */
export function logHabitUndoable(habitId: string, date: ISODate, level: 'full' | 'min' | null) {
  const s = useStore.getState();
  const h = s.habits.find((x) => x.id === habitId); if (!h) return;
  const prev = s.habitLogs.find((l) => l.habitId === habitId && l.date === date)?.level ?? null;
  if (prev === level) return;
  s.logHabit(habitId, date, level);
  if (level === 'full') { playSound('success'); haptic('done'); }
  const what = level === 'full' ? `full +${h.xp} XP` : level === 'min' ? `minimum +${Math.round(h.xp / 2)} XP` : 'cleared';
  toast(`${h.name}${dayLabel(date)}: ${what}`, { undo: () => useStore.getState().logHabit(habitId, date, prev) });
}

/** Complete or reopen a task, with "Done: Call bank +20 XP · Undo". Undo also removes the next copy of a recurring task. */
export function toggleTaskUndoable(id: string) {
  const s = useStore.getState();
  const t = s.tasks.find((x) => x.id === id); if (!t) return;
  const spawned = s.toggleTask(id);
  const undo = () => {
    const st = useStore.getState();
    if (st.tasks.find((x) => x.id === id)?.done !== t.done) st.toggleTask(id);
    if (spawned) st.remove('tasks', spawned);
  };
  if (!t.done) { playSound('success'); haptic('done'); }
  if (!t.done) toast(`Done: ${t.title} +${TASK_XP[t.effort]} XP`, { undo });
  else toast(`Reopened: ${t.title}`, { undo });
}
