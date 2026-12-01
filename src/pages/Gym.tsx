import { useEffect, useState } from 'react';
import { Page } from '../components/ui';
import LogTab from './gym/LogTab';
import PlanTab from './gym/PlanTab';
import ProgressTab from './gym/ProgressTab';
import BodyTab from './gym/BodyTab';
import MobilityTab from './gym/MobilityTab';
import SkillsTab from './gym/SkillsTab';
import { DemoSheet } from './gym/demos';
import { loadPlan, savePlan, type Plan } from './gym/lib';
import { ensureStart, useGymMode } from './gym/useGymState';
import './gym/gym.css';

const TABS = ['Log', 'Plan', 'Mobility', 'Skills', 'Progress', 'Body'] as const;
type Tab = (typeof TABS)[number];

export default function Gym() {
  const [tab, setTab] = useState<Tab>('Log');
  const [mode, setMode] = useGymMode();
  const [plans, setPlans] = useState<{ A: Plan; B: Plan }>(() => ({ A: loadPlan('A'), B: loadPlan('B') }));
  const [demo, setDemo] = useState<string | null>(null);
  const plan = plans[mode];
  const otherIds = new Set(plans[mode === 'A' ? 'B' : 'A'].sessions.map((x) => x.id));
  const setPlan = (p: Plan) => setPlans((cur) => ({ ...cur, [mode]: p }));

  useEffect(() => { savePlan(plans.A, 'A'); }, [plans.A]);
  useEffect(() => { savePlan(plans.B, 'B'); }, [plans.B]);
  useEffect(() => { ensureStart(mode); }, [mode]);

  return (
    <Page title="Gym" kicker={`Body · strength · Plan ${mode}`}>
      <nav className="gym-tabs" role="tablist" style={{ ['--i' as string]: TABS.indexOf(tab), ['--n' as string]: TABS.length }}>
        <span className="gym-tabs-thumb" aria-hidden="true" />
        {TABS.map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}
      </nav>
      <div className="gym-body" key={tab}>
        {tab === 'Log' && <LogTab plan={plan} setPlan={setPlan} mode={mode} otherIds={otherIds} onDemo={setDemo} onGoPlan={() => setTab('Plan')} />}
        {tab === 'Plan' && <PlanTab plan={plan} setPlan={setPlan} mode={mode} setMode={setMode} onDemo={setDemo} onOpenLog={() => setTab('Log')} />}
        {tab === 'Mobility' && <MobilityTab onDemo={setDemo} />}
        {tab === 'Skills' && <SkillsTab onDemo={setDemo} />}
        {tab === 'Progress' && <ProgressTab />}
        {tab === 'Body' && <BodyTab />}
      </div>
      <DemoSheet k={demo} onClose={() => setDemo(null)} />
    </Page>
  );
}
