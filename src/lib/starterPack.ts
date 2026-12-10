/* Starter packs: a ready-made setup for a new person (habits, wake time, gym program, hidden tabs, empty Entertainment).
   Settings calls listPacks() and applyPack(id). Applying a pack is safe to run twice and never touches XP history. */
import { useStore } from '../store';
import type { Habit } from '../types';
import { setHiddenTabs } from './tabs';
import { synced } from './synced';
import { isRehabPlan, loadPlan, programPlanRehab, savePlan } from '../pages/gym/lib';
import { restartPlan } from '../pages/gym/useGymState';

export interface StarterPack { id: string; name: string; line: string; draft?: boolean }

const PACKS: StarterPack[] = [
  { id: 'rehab', name: 'Rehab and routine (her setup)', draft: true,
    line: 'Neck and upper-back rehab every day, the Rehab-first gym program, skin and hair care, reading, painting. Wake at 06:50, The one hidden, Entertainment emptied.' },
];
export const listPacks = (): StarterPack[] => PACKS;

const d = { type: 'daily' } as const;
/** The habits of the rehab pack. Ids matter: 'gym' is auto-ticked by gym sets, 'read' is the reading habit. */
export const REHAB_HABITS: Habit[] = [
  { id: 'gym', name: 'Gym (full session)', stat: 'body', cadence: { type: 'weekly', perWeek: 3 }, xp: 30, mustDo: true, minimum: '15 min of rehab at home' },
  { id: 'rehab', name: 'Neck and upper-back rehab (12 min)', stat: 'body', cadence: d, xp: 20, mustDo: true, minimum: 'Chin tucks and nerve glides, 5 min' },
  { id: 'skin-am', name: 'Skin care, morning', stat: 'discipline', cadence: d, xp: 10, minimum: 'Cleanser and sunscreen' },
  { id: 'skin-pm', name: 'Skin care, night', stat: 'discipline', cadence: d, xp: 10, minimum: 'Cleanser and moisturiser' },
  { id: 'hair', name: 'Hair care (minoxidil and dandruff serum)', stat: 'discipline', cadence: d, xp: 10, minimum: 'Minoxidil only' },
  { id: 'vitamins', name: 'Vitamins (omega and probiotic)', stat: 'body', cadence: d, xp: 5 },
  { id: 'vit-d3', name: 'Vitamin D3', stat: 'body', cadence: { type: 'days', days: [2] }, xp: 5 },
  { id: 'read', name: 'Read instead of Instagram', stat: 'mind', cadence: d, xp: 15, minimum: '5 pages' },
  { id: 'paint', name: 'Paint', stat: 'skill', cadence: { type: 'weekly', perWeek: 1 }, xp: 30, minimum: '20 min sketch' },
  { id: 'junk', name: 'Less junk food', stat: 'discipline', cadence: d, xp: 10, minimum: 'At most one junk item' },
];

function applyRehab(): string {
  const st = useStore.getState();
  const keep = new Set(REHAB_HABITS.map((h) => h.id));

  // habits: archive everything else that is active, then write the pack's habits (active)
  let archived = 0;
  for (const h of st.habits) if (!h.archived && !keep.has(h.id)) { st.upsert('habits', { ...h, archived: true }); archived++; }
  for (const h of REHAB_HABITS) st.upsert('habits', { ...h, archived: false });

  // wake time
  useStore.setState((s) => (s.settings.wakeTime === '06:50' ? s : { settings: { ...s.settings, wakeTime: '06:50' } }));

  // gym: Plan A becomes the Rehab-first program (kept as is when it already is, so her edits survive a second run)
  const fresh = !isRehabPlan(loadPlan('A'));
  if (fresh) { savePlan(programPlanRehab(), 'A'); restartPlan('A'); }
  synced.setItem('ledger-gym-mode', 'A');

  // tabs: hide The one
  setHiddenTabs(['/one']);

  // Entertainment: nothing of the owner's own; everything that was "mine" becomes a suggestion she can pick from
  let moved = 0;
  for (const c of useStore.getState().channels) if (!c.list || c.list === 'mine') { useStore.getState().upsert('channels', { ...c, list: 'suggested' }); moved++; }
  for (const c of useStore.getState().courses) if (!c.list || c.list === 'mine') { useStore.getState().upsertCourse({ ...c, list: 'suggested' }); moved++; }

  return `Set up: ${REHAB_HABITS.length} habits${archived ? `, ${archived} archived` : ''}, wake 06:50, ${fresh ? 'Rehab-first gym plan (draft)' : 'gym plan kept'}, The one hidden${moved ? `, ${moved} Entertainment items moved to suggested` : ''}.`;
}

/** Apply a pack to the signed-in person's own data. Returns a short summary for a toast. */
export function applyPack(id: string): string {
  if (id === 'rehab') return applyRehab();
  return 'Nothing to apply.';
}
