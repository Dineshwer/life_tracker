import { useStore } from '../store';

/** The full amount of each starter habit, shown in brackets after its name ("Meditation (10 min)").
    The minimum stays in Habit.minimum. Edit the name in Habits to change either. */
export const FULL_NAMES: Record<string, [oldName: string, newName: string]> = {
  meditate: ['Meditation', 'Meditation (10 min)'],
  read: ['Reading', 'Reading (20 pages)'],
  journal: ['Journal', 'Journal (half a page)'],
  stretch: ['Stretching', 'Stretching (15 min)'],
  posture: ['Posture work', 'Posture work (10 min)'],
  gym: ['Gym', 'Gym (full session)'],
  voice: ['Voice & accent', 'Voice & accent (20 min)'],
  talk: ['Talk to someone new', 'Talk to someone new (5+ min chat)'],
  cyber: ['Cybersecurity study', 'Cybersecurity study (1h)'],
};
export const HABIT_FULL_FLAG = 'habit-full-v1';

/** Pure: rename starter habits whose name is still the old default. Habits you renamed are left alone. */
export function planHabitFull(habits: { id: string; name: string }[]): { id: string; name: string }[] {
  return habits.filter((h) => FULL_NAMES[h.id] && h.name === FULL_NAMES[h.id][0]).map((h) => ({ id: h.id, name: FULL_NAMES[h.id][1] }));
}

/** Run once, after the first cloud sync when signed in (so a fresh device edits the server's habits, not seed copies). */
export function scheduleHabitFull(cloud: boolean): void {
  const ready = () => !cloud || !!useStore.getState().syncCache?.ready;
  const attempt = (): boolean => {
    const s = useStore.getState();
    if (s.kv.some((k) => k.id === HABIT_FULL_FLAG)) return true;
    if (!ready()) return false;
    const renames = new Map(planHabitFull(s.habits).map((r) => [r.id, r.name]));
    useStore.setState({
      habits: s.habits.map((h) => (renames.has(h.id) ? { ...h, name: renames.get(h.id)! } : h)),
      kv: [...s.kv, { id: HABIT_FULL_FLAG, value: '1' }],
    });
    return true;
  };
  try {
    if (attempt()) return;
    const off = useStore.subscribe(() => { if (attempt()) off(); });
  } catch { /* storage unavailable */ }
}
