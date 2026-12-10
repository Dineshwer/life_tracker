import { useState } from 'react';
import type { DateIdea } from '../../couple/items';
import { useItems } from '../../couple/hooks';
import { Button } from '../../components/ui';
import { IconCheck } from '../../components/icons';
import { toast } from '../../components/Toast';
import { Section } from './common';
import { newId, plural, type Ctx } from './util';
import { drawIdea } from './stats';

export default function DateJar({ c }: { c: Ctx }) {
  const ideas = useItems<DateIdea>('jar');
  const [text, setText] = useState('');
  const [peek, setPeek] = useState(false);
  const inJar = ideas.filter((i) => !i.data.drawnAt);
  const drawn = ideas.filter((i) => i.data.drawnAt).sort((a, b) => (b.data.drawnAt ?? '').localeCompare(a.data.drawnAt ?? ''));
  const current = drawn.find((i) => !i.data.doneAt);
  const past = drawn.filter((i) => i.data.doneAt).slice(0, 5);

  const add = () => {
    const t = text.trim(); if (!t) return;
    const idea: DateIdea = { text: t, addedBy: c.meId };
    c.put('jar', newId('idea'), idea); setText(''); toast('Into the jar');
  };
  const draw = () => {
    const pick = drawIdea(inJar);
    if (!pick) return;
    c.put('jar', pick.id, { ...pick.data, drawnAt: new Date().toISOString() });
  };
  const done = () => {
    if (!current) return;
    c.put('jar', current.id, { ...current.data, doneAt: new Date().toISOString() });
    toast('Date done. Draw the next one when you are ready.');
  };
  const putBack = () => {
    if (!current) return;
    const rest = { ...current.data }; delete rest.drawnAt;
    c.put('jar', current.id, rest);
  };

  return (
    <Section id="jar" title="Date-idea jar" order={80} defaultOpen={false} meta={plural(inJar.length, 'idea')}>
      <div className="card tg-jar">
        {current ? (
          <div className="tg-reveal" data-testid="jar-reveal" aria-live="polite">
            <span className="label">Drawn from the jar</span>
            <p className="display tg-reveal-t">{current.data.text}</p>
            <div className="tg-reveal-actions">
              <Button onClick={done}><IconCheck size={14} /> We did it</Button>
              <Button variant="ghost" onClick={putBack}>Put it back</Button>
            </div>
          </div>
        ) : (
          <div className="tg-jar-draw">
            {inJar.length ? <>
              <p className="tg-jar-count"><span className="display tg-num">{inJar.length}</span> {inJar.length === 1 ? 'idea' : 'ideas'} in the jar</p>
              <Button onClick={draw}>Draw one</Button>
            </> : <p className="tg-empty">The jar is empty. Drop in date ideas, then draw one when you cannot decide.</p>}
          </div>
        )}
        <form className="tg-addrow" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Sunrise at the lake" aria-label="New date idea" maxLength={140} />
          <Button type="submit" disabled={!text.trim()}>Add</Button>
        </form>
        {inJar.length > 0 && (
          <Button variant="text" className="tg-peek" aria-expanded={peek} onClick={() => setPeek(!peek)}>{peek ? 'Hide the jar' : 'Peek inside'}</Button>
        )}
        {peek && <ul className="tg-plain">{inJar.map((i) => <li key={i.id}>{i.data.text}</li>)}</ul>}
        {past.length > 0 && <><div className="label tg-sub-h">Done together</div><ul className="tg-plain done">{past.map((i) => <li key={i.id}>{i.data.text}</li>)}</ul></>}
      </div>
    </Section>
  );
}
