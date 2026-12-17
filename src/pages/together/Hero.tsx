import { useEffect, useRef, type RefObject } from 'react';
import { dayResult, type DayKind, type DuoDay } from '../../couple/rules';
import { Bar } from '../../components/ui';
import { first, fmtPts, plural, shortDate, type Ctx } from './util';
import { Num, Swap } from '../../components/motion';
import { pop } from '../../lib/motion';

/** Pops `ref` when `value` goes up (the streak, the level). */
function usePopOnRise(ref: RefObject<HTMLElement>, value: number) {
  const was = useRef(value);
  useEffect(() => { if (value > was.current) pop(ref.current, 1.1); was.current = value; }, [value, ref]);
}

const WORD: Record<DayKind, string> = { amazing: 'Amazing', good: 'Good', none: 'Not yet' };

function PersonToday({ name, you, kind, saved, pct, must, freezes }: { name: string; you?: boolean; kind: DayKind; saved?: 'freeze' | 'rescue'; pct: number; must: string; freezes: number }) {
  const state = saved ? (saved === 'freeze' ? 'Saved by a freeze' : 'Carried by a rescue') : WORD[kind];
  return (
    <div className={`tg-p tg-p-${saved ? 'saved' : kind}`} data-testid={you ? 'today-me' : 'today-partner'}>
      <div className="tg-p-top">
        <span className="tg-p-name">{you ? 'You' : name}</span>
        <Swap as="span" k={state} className="tg-p-state"><i aria-hidden />{state}</Swap>
      </div>
      <Bar pct={pct} color={kind === 'amazing' ? 'var(--accent-2)' : 'var(--accent)'} height={3} />
      <div className="tg-p-sub"><span><Num value={Math.round(pct * 100)} />% of today</span><span>{must}</span><span>{freezes ? '1 freeze left' : 'Freeze used'}</span></div>
    </div>
  );
}

function dayLabel(x: DuoDay, partner: string) {
  if (x.state === 'pending') return `${shortDate(x.date)}: today, still open`;
  if (x.state === 'broken') return `${shortDate(x.date)}: streak broke`;
  if (x.state === 'saved') return `${shortDate(x.date)}: saved (${[x.meSaved && `you, ${x.meSaved}`, x.partnerSaved && `${partner}, ${x.partnerSaved}`].filter(Boolean).join('; ')})`;
  return `${shortDate(x.date)}: ${x.points === 1.5 ? 'both amazing' : 'both good'}`;
}

export default function Hero({ c }: { c: Ctx }) {
  const { d, t } = c;
  const { duo, level } = d;
  const mr = dayResult(d.me.habits, d.me.habitLogs, t), pr = dayResult(d.partner.habits, d.partner.habitLogs, t);
  const today = duo.today;
  const strip = duo.days.slice(-14);
  const pn = first(c.partnerName);
  const mustText = (r: typeof mr) => (r.mustTotal ? `${r.mustDone}/${r.mustTotal} must-dos` : 'No must-dos');
  const lede = !today ? 'Your first day together starts now.'
    : today.state === 'both' ? (today.points === 1.5 ? 'Both amazing today. Counts 1.5x.' : 'You both made it today.')
    : today.me !== 'none' ? `Your day is in. Waiting on ${pn}.`
    : today.partner !== 'none' ? `${pn} is in. Your turn.`
    : 'Today is still open for both of you.';
  const streakRef = useRef<HTMLDivElement>(null); const levelRef = useRef<HTMLSpanElement>(null); const stripRef = useRef<HTMLDivElement>(null);
  usePopOnRise(streakRef, duo.streak);
  usePopOnRise(levelRef, level.level);
  // today's cell pops when it changes state (both in, saved…)
  const todayState = strip[strip.length - 1]?.state;
  const wasToday = useRef(todayState);
  useEffect(() => { if (wasToday.current !== todayState) pop(stripRef.current?.lastElementChild ?? null, 1.25); wasToday.current = todayState; }, [todayState]);
  return (
    <section className="card tg-hero enter" style={{ ['--i' as string]: 0 }} aria-label="Duo streak">
      <div className="tg-hero-top">
        <div className="tg-hero-names">
          <div className="label">You and {c.partnerName}</div>
          <p className="display tg-lede"><Swap as="span" k={lede}>{lede}</Swap></p>
        </div>
        <div className="tg-streak" data-testid="duo-streak">
          <div className="display tg-streak-n" ref={streakRef}><Num value={duo.streak} /></div>
          <div className="tg-streak-u"><span className="label">day duo streak</span><span>Best {plural(duo.best, 'day')} &middot; {fmtPts(duo.points)} pts</span></div>
        </div>
      </div>

      <div className="tg-strip" ref={stripRef} role="list" aria-label="Last 14 days together">
        {strip.map((x) => (
          <span role="listitem" key={x.date} className={`tg-cell tg-cell-${x.state}${x.points === 1.5 ? ' amz' : ''}`} title={dayLabel(x, pn)} aria-label={dayLabel(x, pn)} />
        ))}
      </div>

      <div className="tg-people">
        <PersonToday name="You" you kind={today?.me ?? mr.kind} saved={today?.meSaved} pct={mr.pct} must={mustText(mr)} freezes={duo.freezesLeft.me} />
        <PersonToday name={pn} kind={today?.partner ?? pr.kind} saved={today?.partnerSaved} pct={pr.pct} must={mustText(pr)} freezes={duo.freezesLeft.partner} />
      </div>

      <div className="tg-level" data-testid="couple-level">
        <div className="tg-level-n"><span className="label">Couple level</span><span className="display" ref={levelRef}><Num value={level.level} /></span></div>
        <div className="tg-level-bar">
          <Bar pct={level.pct} color="var(--accent-2)" height={4} />
          <span className="tg-level-xp"><Num value={Math.round(level.into)} format={(n) => n.toLocaleString()} /> / {level.need.toLocaleString()} XP to level {level.level + 1}</span>
        </div>
      </div>
      <p className="tg-rule">Good day = all must-dos. Amazing = must-dos + 80%, counts 1.5x.</p>
    </section>
  );
}
