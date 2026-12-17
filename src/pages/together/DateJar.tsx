import { useState } from 'react';
import { Collapse } from '../../components/motion';
import { reduceMotion } from '../../lib/motion';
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
  // 'shake': the jar wobbles for a moment before the idea comes out; 'leave': the reveal plays backwards before it goes
  const [phase, setPhase] = useState<'idle' | 'shake' | 'leave'>('idle');
  const later = (fn: () => void, ms: number) => { if (reduceMotion()) { fn(); return; } window.setTimeout(fn, ms); };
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
    if (!pick || phase !== 'idle') return;
    setPhase('shake');
    later(() => { c.put('jar', pick.id, { ...pick.data, drawnAt: new Date().toISOString() }); setPhase('idle'); }, 380);
  };
  const done = () => {
    if (!current || phase !== 'idle') return;
    const cur = current;
    setPhase('leave');
    later(() => { c.put('jar', cur.id, { ...cur.data, doneAt: new Date().toISOString() }); setPhase('idle'); toast('Date done. Draw the next one when you are ready.'); }, 220);
  };
  const putBack = () => {
    if (!current || phase !== 'idle') return;
    const rest = { ...current.data }; delete rest.drawnAt; const id = current.id;
    setPhase('leave');
    later(() => { c.put('jar', id, rest); setPhase('idle'); }, 220);
  };

  return (
    <Section id="jar" title="Date-idea jar" order={80} defaultOpen={false} meta={plural(inJar.length, 'idea')}>
      <div className="card tg-jar">
        {current ? (
          <div className={`tg-reveal${phase === 'leave' ? ' leaving' : ''}`} data-testid="jar-reveal" aria-live="polite">
            <span className="label">Drawn from the jar</span>
            <p className="display tg-reveal-t">{current.data.text}</p>
            <div className="tg-reveal-actions">
              <Button onClick={done}><IconCheck size={14} /> We did it</Button>
              <Button variant="ghost" onClick={putBack}>Put it back</Button>
            </div>
          </div>
        ) : (
          <div className={`tg-jar-draw${phase === 'shake' ? ' shaking' : ''}`}>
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
        <Collapse open={peek && inJar.length > 0}><ul className="tg-plain">{inJar.map((i) => <li key={i.id}>{i.data.text}</li>)}</ul></Collapse>
        {past.length > 0 && <><div className="label tg-sub-h">Done together</div><ul className="tg-plain done">{past.map((i) => <li key={i.id}>{i.data.text}</li>)}</ul></>}
      </div>
    </Section>
  );
}
