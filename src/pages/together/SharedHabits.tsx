import { useState } from 'react';
import type { Stat } from '../../types';
import type { SharedHabit, SharedHabitLog } from '../../couple/items';
import { useItems } from '../../couple/hooks';
import { STATS, STAT_LABEL } from '../../lib/xp';
import { Button, Field, Ring, Sheet } from '../../components/ui';
import { IconPlus } from '../../components/icons';
import { toast } from '../../components/Toast';
import { Section, Who } from './common';
import { first, newId, type Ctx } from './util';
import type { Row } from './stats';
import { Swap } from '../../components/motion';
import { haptic } from '../../lib/haptic';

function HabitForm({ c, h, onClose }: { c: Ctx; h: Row<SharedHabit> | null; onClose: () => void }) {
  const [name, setName] = useState(h?.data.name ?? '');
  const [xp, setXp] = useState(String(h?.data.xp ?? 10));
  const [stat, setStat] = useState<Stat>(h?.data.stat ?? 'body');
  const n = Number(xp);
  const valid = !!name.trim() && Number.isFinite(n) && n >= 1 && n <= 200;
  return (
    <form className="tg-form" onSubmit={(e) => {
      e.preventDefault(); if (!valid) return;
      const data: SharedHabit = { ...(h?.data ?? {}), name: name.trim(), xp: Math.round(n), stat };
      c.put('habits', h?.id ?? newId('sh'), data);
      toast(h ? 'Shared habit saved' : `Shared habit added: ${data.name}`);
      onClose();
    }}>
      <Field label="Habit you both do"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Evening walk together" maxLength={80} autoFocus={!h} /></Field>
      <Field label="XP each"><input type="number" inputMode="numeric" min={1} max={200} value={xp} onChange={(e) => setXp(e.target.value)} /></Field>
      <div className="field"><span className="label">Stat</span>
        <div className="seg tg-seg" role="radiogroup" aria-label="Stat">
          {STATS.map((s) => <button key={s} type="button" role="radio" aria-checked={stat === s} className={stat === s ? 'on' : ''} onClick={() => setStat(s)}>{STAT_LABEL[s]}</button>)}
        </div>
      </div>
      <div className="tg-form-actions">
        {h ? <Button type="button" variant="ghost" onClick={() => {
          const keep = h.data; c.del('habits', h.id);
          toast(`Removed: ${keep.name}`, { undo: () => c.put('habits', h.id, keep) }); onClose();
        }}>Remove</Button> : <span />}
        <Button type="submit" disabled={!valid}>Save</Button>
      </div>
    </form>
  );
}

export default function SharedHabits({ c }: { c: Ctx }) {
  const habits = useItems<SharedHabit>('habits').filter((h) => !h.data.archived);
  const logs = useItems<SharedHabitLog>('habitLogs');
  const [edit, setEdit] = useState<Row<SharedHabit> | null | undefined>(undefined);
  const pn = first(c.partnerName);
  const did = (hid: string, user: string) => logs.some((l) => l.data.habitId === hid && l.data.date === c.t && l.data.user === user);
  const sorted = [...habits].sort((a, b) => a.data.name.localeCompare(b.data.name));
  const both = sorted.filter((h) => did(h.id, c.meId) && did(h.id, c.partnerId)).length;
  const tick = (h: Row<SharedHabit>) => {
    const id = `${h.id}:${c.t}:${c.meId}`;
    if (did(h.id, c.meId)) { c.del('habitLogs', id); toast(`${h.data.name}: unticked`); return; }
    const log: SharedHabitLog = { habitId: h.id, date: c.t, user: c.meId };
    c.put('habitLogs', id, log);
    if (did(h.id, c.partnerId)) haptic('done'); // done together: a key moment
    toast(did(h.id, c.partnerId) ? `${h.data.name}: done together, counts double` : `${h.data.name}: done. Counts double once ${pn} does it too`, { undo: () => c.del('habitLogs', id) });
  };
  return (
    <Section id="habits" title="Shared habits" order={30} meta={sorted.length ? `${both}/${sorted.length} together` : undefined}>
      <div className="card tg-list-card">
        {sorted.length ? (
          <ul className="tg-list">
            {sorted.map((h) => {
              const mine = did(h.id, c.meId), theirs = did(h.id, c.partnerId);
              return (
                <li key={h.id} className={`tg-hrow${mine && theirs ? ' both' : ''}`} style={{ ['--c' as string]: `var(--${h.data.stat})` }} data-testid="shared-habit">
                  <Ring state={mine ? 'full' : 'none'} onClick={() => tick(h)} label={`${h.data.name}: ${mine ? 'untick' : 'tick for today'}`} color={`var(--${h.data.stat})`} />
                  <div className="tg-hrow-main">
                    <button type="button" className="tg-hrow-name" onClick={() => setEdit(h)}>{h.data.name}</button>
                    <Swap as="span" k={mine && theirs ? 'both' : 'one'} className="tg-hrow-sub">{mine && theirs ? <b className="tg-double">Both done today, counts double</b> : `${h.data.xp} XP, counts double when you both do it`}</Swap>
                  </div>
                  <div className="tg-whos"><Who name="You" on={mine} you /><Who name={pn} on={theirs} /></div>
                </li>
              );
            })}
          </ul>
        ) : <p className="tg-empty">Habits you both do, ticked separately. When you both tick one on the same day it counts double.</p>}
        <Button variant="ghost" className="tg-add" onClick={() => setEdit(null)}><IconPlus size={14} /> Add a shared habit</Button>
      </div>
      <Sheet open={edit !== undefined} onClose={() => setEdit(undefined)} title={edit ? 'Shared habit' : 'New shared habit'}>
        {edit !== undefined && <HabitForm key={edit?.id ?? 'new'} c={c} h={edit} onClose={() => setEdit(undefined)} />}
      </Sheet>
    </Section>
  );
}
