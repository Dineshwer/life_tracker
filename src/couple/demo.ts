import { addDays, today } from '../lib/dates';
import type { Habit, HabitLog, Mood, XPEvent } from '../types';
import { useCouple, resetCouple } from './store';
import { DEFAULT_LADDER } from './rules';

/* QA only: a fake linked partner for local runs without the cloud (?demo=1&couple=1, or ?couple=1 on an empty account).
   Nothing is sent anywhere (couple sync never runs without Supabase); shared writes just stay in this browser. */
export function applyCoupleDemo(opts: { linkedDaysAgo?: number; partnerName?: string } = {}) {
  const t = today(); const since = addDays(t, -(opts.linkedDaysAgo ?? 10));
  const habits: Habit[] = [
    { id: 'gym', name: 'Gym (full session)', stat: 'body', xp: 30, cadence: { type: 'weekly', perWeek: 3 }, mustDo: true, minimum: '15 min rehab at home' },
    { id: 'rehab', name: 'Neck and upper-back rehab (12 min)', stat: 'body', xp: 20, cadence: { type: 'daily' }, mustDo: true, minimum: 'Chin tucks and nerve glides' },
    { id: 'skin-am', name: 'Skin care, morning', stat: 'discipline', xp: 10, cadence: { type: 'daily' } },
    { id: 'skin-pm', name: 'Skin care, night', stat: 'discipline', xp: 10, cadence: { type: 'daily' } },
    { id: 'read', name: 'Read instead of Instagram', stat: 'mind', xp: 15, cadence: { type: 'daily' }, minimum: '5 pages' },
    { id: 'paint', name: 'Paint', stat: 'skill', xp: 30, cadence: { type: 'weekly', perWeek: 1 } },
  ];
  const logs: HabitLog[] = []; const xp: XPEvent[] = []; const moods: Mood[] = [];
  for (let i = 10; i >= 0; i--) {
    const d = addDays(t, -i);
    const done = i === 0 ? ['rehab', 'skin-am'] : i % 4 === 3 ? ['skin-am'] : ['rehab', 'skin-am', 'skin-pm', 'read', ...(i % 2 ? ['gym'] : [])];
    for (const h of done) {
      logs.push({ id: `hl:${h}:${d}`, habitId: h, date: d, level: 'full' });
      const hb = habits.find((x) => x.id === h)!;
      xp.push({ id: `x:${h}:${d}`, date: d, stat: hb.stat, amount: hb.xp, reason: hb.name, ref: `habit:${h}:${d}` });
    }
    moods.push({ id: `mood:${d}:morning`, date: d, slot: 'morning', mood: (2 + (i % 4)) as Mood['mood'], word: i % 3 ? 'rested' : 'sleepy' });
  }
  resetCouple('demo-me');
  const items: Record<string, { collection: 'rewards' | 'cheers'; id: string; data: Record<string, unknown>; deleted: boolean; version: number; author?: string; updated_at?: string }> = {};
  DEFAULT_LADDER.forEach((r, i) => { items[`rewards/ladder-${i + 1}`] = { collection: 'rewards', id: `ladder-${i + 1}`, data: { id: `ladder-${i + 1}`, title: r.title, at: r.at }, deleted: false, version: 1, author: 'demo-partner' }; });
  items['cheers/c1'] = { collection: 'cheers', id: 'c1', data: { id: 'c1', from: 'demo-partner', to: 'demo-me', text: 'Keep going, you have got this', at: new Date().toISOString() }, deleted: false, version: 1, author: 'demo-partner', updated_at: new Date().toISOString() };
  useCouple.setState({
    owner: 'demo-me',
    status: { linked: true, couple_id: 'demo-couple', partner_id: 'demo-partner', partner_name: opts.partnerName ?? 'Keneisha', since: `${since}T10:00:00.000Z`, ended_at: null, archive: false, invite: null },
    partner: { habits, habitLogs: logs, xp, workouts: [], wake: [{ date: t, time: '06:55' }], rejections: [], moods, meta: [{ name: opts.partnerName ?? 'Keneisha', wakeTime: '06:50', theme: 'light' }] },
    partnerFor: 'demo-partner', coupleFor: 'demo-couple', items, lastSync: new Date().toISOString(),
  });
}
