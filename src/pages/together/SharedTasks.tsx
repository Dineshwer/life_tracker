import { useRef, useState } from 'react';
import type { SharedTask } from '../../couple/items';
import { useItems } from '../../couple/hooks';
import { Button, Ring } from '../../components/ui';
import { IconClose } from '../../components/icons';
import { toast } from '../../components/Toast';
import { Section } from './common';
import { first, newId, type Ctx } from './util';
import type { Row } from './stats';
import { useFlip, useListPresence } from '../../lib/motion';

export default function SharedTasks({ c }: { c: Ctx }) {
  const tasks = useItems<SharedTask>('tasks');
  const [title, setTitle] = useState('');
  const pn = first(c.partnerName);
  const name = (id?: string) => (id === c.meId ? 'you' : id === c.partnerId ? pn : 'someone');
  const open = tasks.filter((x) => !x.data.done).sort((a, b) => (a.updated_at ?? '').localeCompare(b.updated_at ?? ''));
  const done = tasks.filter((x) => x.data.done).sort((a, b) => (b.data.doneAt ?? '').localeCompare(a.data.doneAt ?? '')).slice(0, 5);
  // one presence list over both lists, so a task that moves from open to done is a move (it glides), not a delete + add;
  // a deleted one fades out where it was, and the rows below glide up into its space
  const shown = useListPresence([...open, ...done], (x) => x.id);
  const openRows = shown.filter((x) => !x.item.data.done);
  const doneRows = shown.filter((x) => x.item.data.done);
  const cardRef = useRef<HTMLDivElement>(null);
  useFlip(cardRef, shown.map((x) => x.key + (x.item.data.done ? 'd' : 'o') + (x.exiting ? '-' : '')).join());

  const add = () => {
    const t = title.trim(); if (!t) return;
    const task: SharedTask = { title: t, done: false, addedBy: c.meId };
    c.put('tasks', newId('task'), task); setTitle('');
  };
  const toggle = (x: Row<SharedTask>) => {
    const next: SharedTask = x.data.done ? { ...x.data, done: false, doneAt: undefined, doneBy: undefined } : { ...x.data, done: true, doneAt: new Date().toISOString(), doneBy: c.meId };
    const prev = x.data;
    c.put('tasks', x.id, next);
    if (next.done) toast(`Done: ${x.data.title}`, { undo: () => c.put('tasks', x.id, prev) });
  };
  const remove = (x: Row<SharedTask>) => {
    const keep = x.data; c.del('tasks', x.id);
    toast(`Deleted: ${keep.title}`, { undo: () => c.put('tasks', x.id, keep) });
  };
  const row = ({ item: x, exiting }: { item: Row<SharedTask>; exiting: boolean }) => (
    <li key={x.id} className={`tg-task${x.data.done ? ' done' : ''}${exiting ? ' flip-exit' : ''}`} data-flip={x.id} data-testid={exiting ? undefined : 'shared-task'} aria-hidden={exiting || undefined}>
      <Ring state={x.data.done ? 'full' : 'none'} onClick={() => toggle(x)} label={`${x.data.title}: ${x.data.done ? 'mark not done' : 'mark done'}`} />
      <div className="tg-task-main">
        <span className="tg-task-title">{x.data.title}</span>
        <span className="tg-task-sub">{x.data.done ? `Done by ${name(x.data.doneBy)}` : `Added by ${name(x.data.addedBy)}`}</span>
      </div>
      <button type="button" className="tg-x" onClick={() => remove(x)} aria-label={`Delete ${x.data.title}`}><IconClose size={14} /></button>
    </li>
  );
  return (
    <Section id="tasks" title="Shared tasks" order={70} defaultOpen={false} meta={open.length ? `${open.length} open` : undefined}>
      <div className="card tg-list-card" ref={cardRef}>
        <form className="tg-addrow" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Book the plumber" aria-label="New shared task" maxLength={120} />
          <Button type="submit" disabled={!title.trim()}>Add</Button>
        </form>
        {openRows.length ? <ul className="tg-list">{openRows.map(row)}</ul> : <p className="tg-empty mo-swap">Nothing open. Anything either of you adds shows up on both phones.</p>}
        {doneRows.length > 0 && <><div className="label tg-sub-h">Recently done</div><ul className="tg-list">{doneRows.map(row)}</ul></>}
      </div>
    </Section>
  );
}
