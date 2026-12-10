import { useMemo } from 'react';
import { badges as allBadges, type DuelType } from '../../couple/rules';
import type { Challenge, ChallengeCheck, Cheer, GratitudeNote, Quest, RewardItem, WeekPlan } from '../../couple/items';
import { useItems } from '../../couple/hooks';
import { IconTrophy } from '../../components/icons';
import { Section } from './common';
import { first, shortDate, type Ctx } from './util';
import { badgeCounts, yearInReview, type CoupleData } from './stats';

function useCoupleData(): CoupleData & { typeOf: (w: string) => DuelType } {
  const rewards = useItems<RewardItem>('rewards'); const cheers = useItems<Cheer>('cheers'); const gratitude = useItems<GratitudeNote>('gratitude');
  const challenges = useItems<Challenge>('challenges'); const checks = useItems<ChallengeCheck>('checks'); const quests = useItems<Quest>('quests');
  const weeks = useItems<WeekPlan>('weeks');
  return useMemo(() => {
    const map = new Map(weeks.map((w) => [w.id, w.data.duel]));
    return { rewards, cheers, gratitude, challenges, checks, quests, typeOf: (w: string) => map.get(w) ?? 'points' };
  }, [rewards, cheers, gratitude, challenges, checks, quests, weeks]);
}

export function Badges({ c }: { c: Ctx }) {
  const data = useCoupleData();
  const list = useMemo(() => allBadges(badgeCounts(data, c.d.duo, c.d.me, c.d.partner, c.d.since, c.t, data.typeOf)), [data, c]);
  const earned = list.filter((b) => b.earned).length;
  return (
    <Section id="badges" title="Badges" order={90} defaultOpen={false} meta={`${earned} of ${list.length}`}>
      <ul className="card tg-badges">
        {list.map((b) => (
          <li key={b.id} className={`tg-badge${b.earned ? ' on' : ''}`} data-testid="badge" data-earned={b.earned}>
            <span className="tg-medal" aria-hidden><IconTrophy size={16} /></span>
            <span className="tg-badge-n">{b.name}</span>
            <span className="tg-badge-l">{b.earned ? b.line : `Locked: ${b.line}`}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function YearInReview({ c }: { c: Ctx }) {
  const data = useCoupleData();
  const y = useMemo(() => yearInReview(data, c.d.duo, c.d.me, c.d.partner, c.d.since, c.t, data.typeOf), [data, c]);
  const pn = first(c.partnerName);
  const cells: [string, string | number][] = [
    ['Days linked', y.daysLinked], ['Best streak', y.best], ['Good days together', y.goodTogether], ['Both amazing', y.amazingTogether],
    ['Rewards claimed', y.rewardsClaimed], ['Challenges done', y.challengesDone], ['Cheers sent', y.cheers], ['Notes written', y.notes],
  ];
  return (
    <Section id="year" title={`${y.year} in review`} order={100} defaultOpen={false}>
      <div className="card tg-year" data-testid="year">
        <p className="tg-note">Since {c.d.since.slice(0, 4) === y.year ? shortDate(c.d.since) : `1 January`}, together.</p>
        <dl className="tg-year-grid">
          {cells.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="display">{v}</dd></div>)}
        </dl>
        <div className="tg-year-duels"><span className="label">Duels won</span><span>You <b className="display">{y.duels.me}</b></span><span>{pn} <b className="display">{y.duels.partner}</b></span></div>
      </div>
    </Section>
  );
}
