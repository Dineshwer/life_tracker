import { useRef, useState, type ReactNode } from 'react';
import { QUEST_IDEAS } from '../../couple/rules';
import { COUPLE_XP, type Quest } from '../../couple/items';
import { useItems } from '../../couple/hooks';
import { useStore } from '../../store';
import { Button, Sheet } from '../../components/ui';
import { IconCheck, IconPlus } from '../../components/icons';
import { toast } from '../../components/Toast';
import { Section } from './common';
import { first, newId, type Ctx } from './util';
import type { Row } from './stats';
import { Swap } from '../../components/motion';
import { useFlip, useListPresence } from '../../lib/motion';

/** One list of quests: done ones sink to the bottom with a glide, removed ones fade out, Done cross-fades to the tick. */
function QuestList({ list, action }: { list: Row<Quest>[]; action: (q: Row<Quest>) => ReactNode }) {
  const shown = useListPresence(list.slice(0, 8), (q) => q.id);
  const ref = useRef<HTMLUListElement>(null);
  useFlip(ref, shown.map((x) => x.key + (x.item.data.done ? 'd' : '') + (x.exiting ? '-' : '')).join());
  return (
    <ul className="tg-list" ref={ref}>
      {shown.map(({ item: q, exiting }) => (
        <li key={q.id} data-flip={q.id} className={`tg-quest${q.data.done ? ' done' : ''}${exiting ? ' flip-exit' : ''}`} aria-hidden={exiting || undefined}>
          <span className="tg-quest-t">{q.data.title}</span>
          <Swap as="span" k={q.data.done ? 'done' : 'open'} className="tg-quest-act">{q.data.done ? <span className="tg-ok"><IconCheck size={14} /> Done</span> : action(q)}</Swap>
        </li>
      ))}
    </ul>
  );
}

function SetQuest({ c, open, onClose }: { c: Ctx; open: boolean; onClose: () => void }) {
  const [title, setTitle] = useState('');
  const pn = first(c.partnerName);
  const set = (t: string) => {
    const q: Quest = { title: t, for: c.partnerId, by: c.meId };
    c.put('quests', newId('quest'), q);
    toast(`Quest set for ${pn}`);
    onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title={`A quest for ${pn}`}>
      <p className="tg-note">Something that would make you feel loved. {pn} earns {COUPLE_XP.quest} XP for doing it.</p>
      <div className="tg-ideas">
        {QUEST_IDEAS.map((q) => <button key={q} type="button" className="tg-idea" onClick={() => set(q)}><span>{q}</span></button>)}
      </div>
      <form className="tg-addrow" onSubmit={(e) => { e.preventDefault(); if (title.trim()) set(title.trim()); }}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Or write your own" aria-label="Your own quest" maxLength={120} />
        <Button type="submit" disabled={!title.trim()}>Set</Button>
      </form>
    </Sheet>
  );
}

export default function Quests({ c }: { c: Ctx }) {
  const quests = useItems<Quest>('quests');
  const [open, setOpen] = useState(false);
  const [seq, setSeq] = useState(0); // a fresh form per opening; the key never changes on close, so the sheet slides away
  const pn = first(c.partnerName);
  const forMe = quests.filter((q) => q.data.for === c.meId).sort((a, b) => Number(!!a.data.done) - Number(!!b.data.done));
  const forThem = quests.filter((q) => q.data.for === c.partnerId).sort((a, b) => Number(!!a.data.done) - Number(!!b.data.done));
  const openMine = forMe.filter((q) => !q.data.done).length;

  const complete = (q: Row<Quest>) => {
    c.put('quests', q.id, { ...q.data, done: true, doneAt: new Date().toISOString() });
    useStore.getState().addXP({ date: c.t, stat: 'mind', amount: COUPLE_XP.quest, reason: `Quest: ${q.data.title}`, ref: `quest:${q.id}` });
    toast(`Quest done +${COUPLE_XP.quest} XP`);
  };
  const remove = (q: Row<Quest>) => {
    const keep = q.data; c.del('quests', q.id);
    toast('Quest removed', { undo: () => c.put('quests', q.id, keep) });
  };

  return (
    <Section id="quests" title="Love-language quests" order={50} defaultOpen={false} meta={openMine ? `${openMine} for you` : undefined}>
      <div className="tg-two">
        <div className="card tg-list-card" data-testid="quests-mine">
          <div className="tg-card-h"><span className="label">From {pn}, for you</span></div>
          {forMe.length ? <QuestList list={forMe} action={(q) => <Button variant="ghost" onClick={() => complete(q)}>Done</Button>} />
            : <p className="tg-empty">No quests from {pn} yet.</p>}
        </div>
        <div className="card tg-list-card" data-testid="quests-theirs">
          <div className="tg-card-h"><span className="label">From you, for {pn}</span></div>
          {forThem.length ? <QuestList list={forThem} action={(q) => <Button variant="text" onClick={() => remove(q)} aria-label={`Remove quest ${q.data.title}`}>Remove</Button>} />
            : <p className="tg-empty">Ask for what makes you feel loved.</p>}
          <Button variant="ghost" className="tg-add" onClick={() => { setSeq((n) => n + 1); setOpen(true); }}><IconPlus size={14} /> Set a quest for {pn}</Button>
        </div>
      </div>
      <SetQuest key={seq} c={c} open={open} onClose={() => setOpen(false)} />
    </Section>
  );
}
