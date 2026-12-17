import { useState } from 'react';
import { BET_OPTIONS, DUELS, type DuelType } from '../../couple/rules';
import type { Bet, Review } from '../../couple/items';
import { useItems } from '../../couple/hooks';
import { addDays, fromISO } from '../../lib/dates';
import { Button, Field, Sheet } from '../../components/ui';
import { toast } from '../../components/Toast';
import { Section } from './common';
import { first, shortDate, type Ctx } from './util';
import { Num, Swap } from '../../components/motion';

const duelName = (t: DuelType) => DUELS.find((x) => x.id === t)?.name ?? 'Points race';

function BetSheet({ c, open, current, onClose }: { c: Ctx; open: boolean; current?: string; onClose: () => void }) {
  const [custom, setCustom] = useState(current && !BET_OPTIONS.includes(current) ? current : '');
  const set = (owes: string) => {
    const bet: Bet = { week: c.d.week, user: c.meId, owes };
    c.put('bets', `${c.d.week}:${c.meId}`, bet);
    toast('Your stake is set');
    onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title="If you lose">
      <p className="tg-note">Pick what you owe {first(c.partnerName)} if you lose this week, or write your own.</p>
      <div className="tg-bets">
        {BET_OPTIONS.map((b) => (
          <button type="button" key={b} className={`tg-bet-opt${current === b ? ' on' : ''}`} aria-pressed={current === b} onClick={() => set(b)}>{b}</button>
        ))}
      </div>
      <form className="tg-inline" onSubmit={(e) => { e.preventDefault(); if (custom.trim()) set(custom.trim()); }}>
        <Field label="Your own"><input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Breakfast on Saturday" maxLength={120} /></Field>
        <Button type="submit" disabled={!custom.trim()}>Set</Button>
      </form>
    </Sheet>
  );
}

function ReviewForm({ c, mine }: { c: Ctx; mine?: Review }) {
  const [win, setWin] = useState(mine?.win ?? '');
  const [fix, setFix] = useState(mine?.fix ?? '');
  const [editing, setEditing] = useState(!mine);
  // the form and the saved review cross-fade into each other
  if (mine && !editing) {
    return (
      <Swap k="view">
      <div className="tg-review" data-testid="review-mine">
        <div className="tg-review-h"><span className="label">You</span><Button variant="text" onClick={() => setEditing(true)}>Edit</Button></div>
        <p><b>Win</b> {mine.win}</p><p><b>Fix</b> {mine.fix}</p>
      </div>
      </Swap>
    );
  }
  return (
    <Swap k="edit">
    <form className="tg-review tg-form" onSubmit={(e) => {
      e.preventDefault(); if (!win.trim() && !fix.trim()) return;
      const r: Review = { week: c.d.week, user: c.meId, win: win.trim(), fix: fix.trim() };
      c.put('reviews', `${c.d.week}:${c.meId}`, r); setEditing(false); toast('Review saved');
    }}>
      <Field label="One win this week"><input value={win} onChange={(e) => setWin(e.target.value)} placeholder="We both hit the gym three times" maxLength={160} /></Field>
      <Field label="One thing to fix"><input value={fix} onChange={(e) => setFix(e.target.value)} placeholder="Phones away at dinner" maxLength={160} /></Field>
      <div className="tg-form-actions"><span />
        <Button type="submit" disabled={!win.trim() && !fix.trim()}>Save review</Button>
      </div>
    </form>
    </Swap>
  );
}

export default function ThisWeek({ c }: { c: Ctx }) {
  const { d } = c;
  const bets = useItems<Bet>('bets');
  const reviews = useItems<Review>('reviews');
  const [betOpen, setBetOpen] = useState(false);
  // a fresh stake form each time the sheet opens (keyed on opening, not on closing, so the sheet can slide away)
  const [betSeq, setBetSeq] = useState(0);
  const pn = first(c.partnerName);
  const myBet = bets.find((b) => b.id === `${d.week}:${c.meId}`)?.data.owes;
  const theirBet = bets.find((b) => b.id === `${d.week}:${c.partnerId}`)?.data.owes;
  const myReview = reviews.find((r) => r.id === `${d.week}:${c.meId}`)?.data;
  const theirReview = reviews.find((r) => r.id === `${d.week}:${c.partnerId}`)?.data;
  const duelInfo = DUELS.find((x) => x.id === d.duelType) ?? DUELS[0];
  const { duel } = d;
  const max = Math.max(1, duel.me, duel.partner);
  const leaderText = duel.leader === 'tie' ? 'Level' : duel.leader === 'me' ? 'You lead' : `${pn} leads`;
  const isSunday = fromISO(c.t).getDay() === 0;

  // last week: who won, and what the loser owes
  const last = d.lastDuel;
  const loserId = last ? (last.leader === 'me' ? c.partnerId : last.leader === 'partner' ? c.meId : null) : null;
  const owed = loserId ? bets.find((b) => b.id === `${d.lastWeek}:${loserId}`)?.data.owes : undefined;

  const choose = (t: DuelType) => { c.put('weeks', d.week, { duel: t }); toast(`This week: ${duelName(t)}`); };

  return (
    <Section id="week" title="This week" order={20} meta={`${shortDate(d.week)} to ${shortDate(addDays(d.week, 6))}`}>
      <div className="card tg-week">
        <div className="tg-week-plan">
          <span className="label">{isSunday ? 'Sunday planning' : 'The duel'}</span>
          <div className="tg-duels" role="radiogroup" aria-label="Duel for this week">
            {DUELS.map((x) => (
              <button key={x.id} type="button" role="radio" aria-checked={d.duelType === x.id} className={`tg-duel${d.duelType === x.id ? ' on' : ''}`} onClick={() => choose(x.id)}>{x.name}</button>
            ))}
          </div>
          <p className="tg-note">{duelInfo.line}</p>
        </div>

        <div className="tg-score" data-testid="duel-score">
          <div className={`tg-side${duel.leader === 'me' ? ' lead' : ''}`}>
            <span className="label">You</span>
            <span className="display tg-score-n"><Num value={duel.me} /></span>
            <span className="tg-score-bar" style={{ ['--s' as string]: Math.max(0.03, duel.me / max) }} />
          </div>
          <div className="tg-vs"><Swap as="span" k={leaderText} className="tg-leader">{leaderText}</Swap><span className="tg-unit">{duel.unit}</span></div>
          <div className={`tg-side right${duel.leader === 'partner' ? ' lead' : ''}`}>
            <span className="label">{pn}</span>
            <span className="display tg-score-n"><Num value={duel.partner} /></span>
            <span className="tg-score-bar" style={{ ['--s' as string]: Math.max(0.03, duel.partner / max) }} />
          </div>
        </div>

        <div className="tg-stakes">
          <div className="tg-stake" data-testid="bet-mine">
            <span className="label">If you lose</span>
            <p>{myBet ?? <span className="tg-muted">No stake yet.</span>}</p>
            <Button variant="ghost" onClick={() => { setBetSeq((n) => n + 1); setBetOpen(true); }}>{myBet ? 'Change stake' : 'Set your stake'}</Button>
          </div>
          <div className="tg-stake" data-testid="bet-partner">
            <span className="label">If {pn} loses</span>
            <p>{theirBet ?? <span className="tg-muted">{pn} has not set one yet.</span>}</p>
          </div>
        </div>

        {last && (
          <div className="tg-last" data-testid="last-week">
            <span className="label">Last week &middot; {duelName(d.lastType)}</span>
            <p>
              {last.leader === 'tie' ? <>A tie, {last.me} to {last.partner} {last.unit}. Nobody owes anything.</>
                : <><b>{last.leader === 'me' ? 'You won' : `${pn} won`}</b>, {Math.max(last.me, last.partner)} to {Math.min(last.me, last.partner)} {last.unit}. {owed ? <>{last.leader === 'me' ? pn : 'You'} {last.leader === 'me' ? 'owes' : 'owe'}: <em>{owed}</em>.</> : 'Nothing was staked.'}</>}
            </p>
          </div>
        )}
      </div>

      <div className="card tg-reviews">
        <div className="tg-card-h"><span className="label">Weekly duo review</span></div>
        <Swap k={myReview ? 'has' : 'none'}><ReviewForm key={myReview ? 'has' : 'none'} c={c} mine={myReview} /></Swap>
        <div className="tg-review tg-review-theirs" data-testid="review-partner">
          <span className="label">{pn}</span>
          {theirReview ? <><p><b>Win</b> {theirReview.win}</p><p><b>Fix</b> {theirReview.fix}</p></> : <p className="tg-muted">{pn} has not written theirs yet.</p>}
        </div>
      </div>
      <BetSheet key={betSeq} c={c} open={betOpen} current={myBet} onClose={() => setBetOpen(false)} />
    </Section>
  );
}
