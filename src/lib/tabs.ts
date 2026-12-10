import { useMemo } from 'react';
import { useStore } from '../store';

/* Which tabs this person hides (per account, synced through kv). Today and Settings can never be hidden. */
export const TABS_KEY = 'ledger-tabs-hidden';
export const ALWAYS = ['/today', '/settings'];

const parse = (v?: string): string[] => { try { const a = JSON.parse(v ?? '[]'); return Array.isArray(a) ? a.filter((x) => typeof x === 'string' && !ALWAYS.includes(x)) : []; } catch { return []; } };
export const hiddenTabs = (): string[] => parse(useStore.getState().kv.find((k) => k.id === TABS_KEY)?.value);
export function useHiddenTabs(): string[] {
  const v = useStore((s) => s.kv.find((k) => k.id === TABS_KEY)?.value);
  return useMemo(() => parse(v), [v]);
}
export function setHiddenTabs(list: string[]) {
  const clean = [...new Set(list.filter((x) => !ALWAYS.includes(x)))].sort();
  useStore.getState().setKV(TABS_KEY, JSON.stringify(clean));
}

/** Every tab a person can show or hide (Settings lists these). Keep in step with NAV in src/App.tsx. */
export const TAB_LIST: { to: string; label: string }[] = [
  { to: '/today', label: 'Today' }, { to: '/habits', label: 'Habits' }, { to: '/tasks', label: 'Tasks' }, { to: '/rejections', label: 'Rejections' },
  { to: '/gym', label: 'Gym' }, { to: '/one', label: 'The one' }, { to: '/together', label: 'Together' }, { to: '/journal', label: 'Journal' },
  { to: '/books', label: 'Books' }, { to: '/entertainment', label: 'Entertainment' }, { to: '/character', label: 'Character' }, { to: '/rewards', label: 'Rewards' },
  { to: '/settings', label: 'Settings' },
];
