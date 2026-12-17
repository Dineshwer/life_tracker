import { useRef, useState } from 'react';
import { CHALLENGE_IDEAS } from '../../couple/rules';
import { COUPLE_XP, type Challenge, type ChallengeCheck } from '../../couple/items';
import { useItems } from '../../couple/hooks';
import { useStore } from '../../store';
import { Bar, Button, Field, Sheet } from '../../components/ui';
import { IconCheck, IconPlus } from '../../components/icons';
import { toast } from '../../components/Toast';
import { Section } from './common';
import { first, newId, shortDate, type Ctx } from './util';
import { challengeProgress, type Row } from './stats';
import { Swap } from '../../components/motion';
import { useFlip, useListPresence } from '../../lib/motion';

function StartSheet({ c, open, onClose }: { c: Ctx; open: boolean; onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [days, setDays] = useState<7 | 30>(7);
  const start = (t: string, n: number) => {
    const ch: Challenge = { title: t, days: n, start: c.t, createdBy: c.meId };
    c.put('challenges', newId('ch'), ch);
    toast(`Challenge on: ${t}, ${n} days`);
    onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title="New challenge">
      <span className="label">Pick one</span>
      <div className="tg-ideas">
        {CHALLENGE_IDEAS.map((x) => <button key={x.title} type="button" className="tg-idea" onClick={() => start(x.title, x.days)}><span>{x.title}</span><small>{x.days} days</small></button>)}
      </div>
      <form className="tg-form" onSubmit={(e) => { e.preventDefault(); if (title.trim()) start(title.trim(), days); }}>
        <Field label="Or your own"><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="No sugar after 8 pm" maxLength={80} /></Field>
        <div className="field"><span className="label">Length</span>
          <div className="seg tg-seg" role="radiogroup" aria-label="Length">
            {([7, 30] as const).map((n) => <button key={n} type="button" role="radio" aria-checked={days === n} className={days === n ? 'on' : ''} onClick={() => setDays(n)}>{n} days</button>)}
          </div>
        </div>
        <div className="tg-form-actions"><span /><Button type="submit" disabled={!title.trim()}>Start</Button></div>
      </form>
    </Sheet>
  );
}

export default function Challenges({ c }: { c: Ctx }) {
  const list = useItems<Challenge>('challenges').filter((x) => !x.data.archived);
  const checks = useItems<ChallengeCheck>('checks').map((k) => k.data);
  const [open, setOpen] = useState(false);
  const [seq, setSeq] = useState(0); // a fresh form per opening; the key never changes on close, so the sheet slides away
  const pn = first(c.partnerName);
  const rows = list.map((ch) => ({ ch, p: challengeProgress(ch.data, ch.id, checks, c.meId, c.partnerId, c.t) }))
    .sort((a, b) => Number(a.p.finished) - Number(b.p.finished) || b.ch.data.start.localeCompare(a.ch.data.start));
  const active = rows.filter((r) => !r.p.finished).length;
  // finished challenges sink with a glide; a removed one fades out first
  const shown = useListPresence(rows, (r) => r.ch.id);
  const listRef = useRef<HTMLUListElement>(null);
  useFlip(listRef, shown.map((x) => x.key + (x.item.p.finished ? 'f' : '') + (x.exiting ? '-' : '')).join());

  const checkIn = (ch: Row<Challenge>) => {
    const id = `${ch.id}:${c.t}:${c.meId}`;
    const k: ChallengeCheck = { challengeId: ch.id, date: c.t, user: c.meId };
    c.put('checks', id, k);
    useStore.getState().addXP({ date: c.t, stat: 'discipline', amount: COUPLE_XP.check, reason: `Challenge: ${ch.data.title}`, ref: `check:${ch.id}:${c.t}` });
    toast(`Checked in: ${ch.data.title} +${COUPLE_XP.check} XP`);
  };
  const remove = (ch: Row<Challenge>) => {
    const keep = ch.data; c.del('challenges', ch.id);
    toast(`Removed: ${keep.title}`, { undo: () => c.put('challenges', ch.id, keep) });
  };

  return (
    <Section id="challenges" title="Couple challenges" order={60} defaultOpen={false} meta={active ? `${active} on` : rows.length ? 'Done' : undefined}>
      <div className="card tg-list-card">
        {rows.length ? (
          <ul className="tg-list" ref={listRef}>
            {shown.map(({ item: { ch, p }, exiting }) => (
              <li key={ch.id} data-flip={ch.id} className={`tg-ch${p.finished ? ' done' : ''}${exiting ? ' flip-exit' : ''}`} data-testid={exiting ? undefined : 'challenge'} aria-hidden={exiting || undefined}>
                <div className="tg-ch-h">
                  <span className="tg-ch-title">{ch.data.title}</span>
                  <span className="tg-ch-when">{p.finished ? `Finished ${shortDate(p.end)}` : `Day ${p.dayIndex} of ${ch.data.days}`}</span>
                </div>
                <div className="tg-ch-bars">
                  <div><span>You</span><Bar pct={p.mine / ch.data.days} height={3} /><span className="tg-mono">{p.mine}/{ch.data.days}</span></div>
                  <div><span>{pn}</span><Bar pct={p.theirs / ch.data.days} color="var(--accent-2)" height={3} /><span className="tg-mono">{p.theirs}/{ch.data.days}</span></div>
                </div>
                <div className="tg-ch-foot">
                  <Swap as="span" k={p.finished ? 'f' : p.checkedToday.me ? 'in' : 'todo'} className="tg-ch-act">{p.finished ? <span className="tg-muted">{p.mine >= ch.data.days && p.theirs >= ch.data.days ? 'Both of you went the distance.' : 'Over. Every day you showed up counted.'}</span>
                    : p.checkedToday.me ? <span className="tg-ok"><IconCheck size={14} /> You checked in today{p.checkedToday.partner ? `, so did ${pn}` : ''}</span>
                    : <Button onClick={() => checkIn(ch)}>Check in today</Button>}</Swap>
                  <Button variant="text" onClick={() => remove(ch)} aria-label={`Remove challenge ${ch.data.title}`}>Remove</Button>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="tg-empty">Pick something to do together for a week or a month. Each of you checks in daily, {`+${COUPLE_XP.check}`} XP a check-in.</p>}
        <Button variant="ghost" className="tg-add" onClick={() => { setSeq((n) => n + 1); setOpen(true); }}><IconPlus size={14} /> Start a challenge</Button>
      </div>
      <StartSheet key={seq} c={c} open={open} onClose={() => setOpen(false)} />
    </Section>
  );
}
