import { useState } from 'react';
import { COUPLE_XP, type GratitudeNote } from '../../couple/items';
import { useItems } from '../../couple/hooks';
import { useStore } from '../../store';
import { Button } from '../../components/ui';
import { toast } from '../../components/Toast';
import { Section } from './common';
import { first, relDay, type Ctx } from './util';
import { Swap } from '../../components/motion';

export default function Gratitude({ c }: { c: Ctx }) {
  const notes = useItems<GratitudeNote>('gratitude');
  const pn = first(c.partnerName);
  const mine = notes.find((n) => n.id === `${c.t}:${c.meId}`)?.data;
  const fromThem = notes.filter((n) => n.data.from === c.partnerId && n.data.date < c.t).sort((a, b) => b.data.date.localeCompare(a.data.date));
  const [text, setText] = useState(mine?.text ?? '');
  const [editing, setEditing] = useState(!mine);

  const save = () => {
    const t = text.trim(); if (!t) return;
    const note: GratitudeNote = { from: c.meId, to: c.partnerId, date: c.t, text: t };
    c.put('gratitude', `${c.t}:${c.meId}`, note);
    const had = useStore.getState().xp.some((e) => e.ref === `gratitude:${c.t}`);
    useStore.getState().addXP({ date: c.t, stat: 'mind', amount: COUPLE_XP.gratitude, reason: `Gratitude note to ${pn}`, ref: `gratitude:${c.t}` });
    toast(had ? 'Note updated' : `Note saved. ${pn} reads it tomorrow. +${COUPLE_XP.gratitude} XP`);
    setEditing(false);
  };

  return (
    <Section id="gratitude" title="Gratitude" order={40} meta={mine ? 'Written today' : 'Not written yet'}>
      <div className="tg-two">
        <div className="card tg-grat">
          <span className="label">Today, to {pn}</span>
          <Swap k={editing ? 'edit' : 'view'}>
          {editing ? (
            <form className="tg-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
              <textarea className="tg-textarea" value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={400} aria-label={`Gratitude note to ${pn}`} placeholder={`One thing you are grateful to ${pn} for today`} />
              <div className="tg-form-actions"><span className="tg-note">{pn} sees it tomorrow morning.</span><Button type="submit" disabled={!text.trim()}>Save note</Button></div>
            </form>
          ) : (
            <div className="tg-grat-mine" data-testid="gratitude-mine">
              <p className="display tg-quote">{mine?.text}</p>
              <Button variant="text" onClick={() => setEditing(true)}>Edit</Button>
            </div>
          )}
          </Swap>
        </div>
        <div className="card tg-grat tg-grat-in" data-testid="gratitude-partner">
          <span className="label">From {pn}</span>
          {fromThem.length ? (
            <ul className="tg-notes">
              {fromThem.slice(0, 3).map((n) => (
                <li key={n.id}><p className="display tg-quote">{n.data.text}</p><span className="tg-note">Written {relDay(n.data.date, c.t)}</span></li>
              ))}
            </ul>
          ) : <p className="tg-empty">Notes from {pn} arrive the morning after they are written.</p>}
        </div>
      </div>
    </Section>
  );
}
