import { useMemo } from 'react';
import { useStore } from '../../store';
import { synced } from '../../lib/synced';
import { today } from '../../lib/dates';
import { pruneEntries, withEntry, withoutToday, type EntryKind, type GymEntry, type PlanKey } from './rotation';

const LOG_KEY = 'ledger-gym-log';
const MODE_KEY = 'ledger-gym-mode';
const PICK_KEY = 'ledger-gym-pick';
export const startKey = (m: PlanKey) => (m === 'A' ? 'ledger-gym-start' : 'ledger-gym-startB');

const parse = <T,>(raw: string | null | undefined, fallback: T): T => { try { return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; } };
const useKvRaw = (id: string) => useStore((s) => s.kv.find((k) => k.id === id)?.value);

/** Which plan is active (A or B). Synced. */
export function useGymMode(): [PlanKey, (m: PlanKey) => void] {
  const raw = useKvRaw(MODE_KEY);
  const mode: PlanKey = raw === 'B' ? 'B' : 'A';
  return [mode, (m) => synced.setItem(MODE_KEY, m)];
}

/** The rotation log: one entry per session done (or off day) across both plans. Synced. */
export function useGymLog() {
  const raw = useKvRaw(LOG_KEY);
  const entries = useMemo(() => parse<GymEntry[]>(raw, []), [raw]);
  const read = () => parse<GymEntry[]>(synced.getItem(LOG_KEY), []);
  const write = (l: GymEntry[]) => synced.setItem(LOG_KEY, JSON.stringify(l));
  return {
    entries,
    record: (e: GymEntry) => { const cur = read(); const same = cur.some((x) => x.plan === e.plan && x.date === e.date && x.session === e.session && x.kind === e.kind); if (!same) write(pruneEntries(withEntry(cur, e), today())); },
    clear: (plan: PlanKey, date: string, kinds: EntryKind[]) => write(withoutToday(read(), plan, date, kinds)),
  };
}

/** The session picked for today instead of the suggested one (reset each day). */
export function useGymPick(): [string | null, (id: string | null) => void] {
  const raw = useKvRaw(PICK_KEY);
  const v = parse<{ date: string; session: string } | null>(raw, null);
  const d = today();
  return [v && v.date === d ? v.session : null, (id) => synced.setItem(PICK_KEY, JSON.stringify(id ? { date: d, session: id } : null))];
}

/** The plan's start date (when you began it); today if it was never set. Pure, safe to call while rendering. */
export const planStartDate = (m: PlanKey): string => synced.getItem(startKey(m)) ?? today();
/** Make sure a start date exists for the plan (call from an effect, not while rendering). */
export const ensureStart = (m: PlanKey): void => { if (!synced.getItem(startKey(m))) synced.setItem(startKey(m), today()); };
export const restartPlan = (m: PlanKey) => synced.setItem(startKey(m), today());
