import { useMemo } from 'react';
import { Page } from '../components/ui';
import { useCouple } from '../couple/store';
import { useDuo } from '../couple/hooks';
import { today } from '../lib/dates';
import { writers, type Ctx } from './together/util';
import Hero from './together/Hero';
import Rescue from './together/Rescue';
import RewardsLadder from './together/RewardsLadder';
import ThisWeek from './together/ThisWeek';
import SharedHabits from './together/SharedHabits';
import Gratitude from './together/Gratitude';
import Quests from './together/Quests';
import Challenges from './together/Challenges';
import SharedTasks from './together/SharedTasks';
import DateJar from './together/DateJar';
import { Badges, YearInReview } from './together/LookBack';
import Archive from './together/Archive';
import './together/together.css';
import { PartnerSection } from '../components/couple/PartnerSection';
import { Swap } from '../components/motion';

function NotLinked() {
  return (
    <section className="card tg-hero tg-hero-quiet tg-unlinked" data-testid="not-linked">
      <span className="label">Couple mode</span>
      <p className="display tg-lede">Keep each other going.</p>
      <ul className="tg-points">
        <li>A duo streak that grows on days you are both good, with a freeze each a week and a rescue a month.</li>
        <li>A shared rewards ladder, a weekly duel with a small stake, and a Sunday review.</li>
        <li>Shared habits, tasks, a date-idea jar, love-language quests and gratitude notes.</li>
      </ul>
      <p className="tg-note">You each keep your own data; your partner sees only your habits, streak, XP, mood, gym, wake time and rejections. Linking is set up for you directly, with no code to enter.</p>
    </section>
  );
}

export default function Together() {
  const status = useCouple((s) => s.status);
  const owner = useCouple((s) => s.owner);
  const d = useDuo();
  const t = today();
  const c: Ctx | null = useMemo(() => (d && status?.partner_id ? { meId: owner ?? d.me.id, partnerId: status.partner_id, partnerName: d.partner.name, t, d, ...writers() } : null), [d, status, owner, t]);

  // linking, unlinking or archiving swaps the whole page: cross-fade it instead of cutting
  if (status?.archive) {
    return <Page title="Together" kicker="Shared history"><Swap k="archive"><Archive status={status} owner={owner} /></Swap></Page>;
  }
  if (!c) {
    return <Page title="Together" kicker="Couple mode"><Swap k="unlinked"><NotLinked /></Swap></Page>;
  }
  return (
    <Page title="Together" kicker={`Linked since ${new Date(`${c.d.since}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}`}>
      <Swap k="linked" className="tg">
        <Hero c={c} />
        <div className="tg-cols">
          <div className="tg-main">
            <Rescue c={c} />
            <RewardsLadder c={c} />
            <ThisWeek c={c} />
            <SharedHabits c={c} />
            <Challenges c={c} />
            <SharedTasks c={c} />
          </div>
          <div className="tg-rail">
            <Gratitude c={c} />
            <Quests c={c} />
            <DateJar c={c} />
            <Badges c={c} />
            <YearInReview c={c} />
            <PartnerSection />
          </div>
        </div>
      </Swap>
    </Page>
  );
}
