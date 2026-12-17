import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useStore, uid } from '../../store';
import { useCouple } from '../../couple/store';
import { usePartner } from '../../couple/hooks';
import { today, weekDays } from '../../lib/dates';
import { haptic } from '../../lib/haptic';
import { sectionOf, useMePages, useSections, type Section, type SectionId } from '../../lib/nav';
import { IconCharacter, IconGym, IconJournal, IconSettings, IconTasks, IconToday, IconTogether } from '../icons';
import { Button, Field, Sheet } from '../ui';
import { useThumb } from '../motion';
import { toast } from '../Toast';
import { CheerSheet } from '../../pages/today/Partner';
import type { Cheer } from '../../couple/items';
import './nav.css';

/* Phone navigation: the bottom bar (five sections in your order, badges, long-press quick actions, hides while you scroll down),
   the row of page tabs at the top of a section with your initial and the gear, and the quick-action sheets. Desktop: the rail. */

type IconC = ComponentType<{ size?: number }>;
export const SECTION_ICON: Record<SectionId, IconC> = { today: IconToday, gym: IconGym, us: IconTogether, mind: IconJournal, tasks: IconTasks };
const QUICK: Record<SectionId, string> = { today: 'Log your mood', gym: "Start today's session", us: 'Send a cheer', mind: 'Write in the journal', tasks: 'Add a task' };

/* ---------------- badges ---------------- */
function useBadges(): Partial<Record<SectionId, number | 'dot'>> {
  const tasks = useStore((s) => s.tasks); const habits = useStore((s) => s.habits); const logs = useStore((s) => s.habitLogs);
  const items = useCouple((s) => s.items); const owner = useCouple((s) => s.owner); const linked = !!usePartner();
  return useMemo(() => {
    const t = today();
    const left = tasks.filter((x) => !x.parentId && !x.done && x.horizon !== 'short' && x.horizon !== 'long' && ((x.date && x.date <= t) || x.horizon === 'today')).length;
    const unread = linked && Object.values(items).some((i) => i.collection === 'cheers' && !i.deleted && (i.data as unknown as Cheer).to === owner && !(i.data as unknown as Cheer).seenAt);
    const gym = habits.find((h) => h.id === 'gym' && !h.archived);
    let gymDue = false;
    if (gym && !logs.some((l) => l.habitId === 'gym' && l.date === t)) {
      const per = gym.cadence.type === 'weekly' ? gym.cadence.perWeek : 7;
      const done = weekDays(t).filter((d) => logs.some((l) => l.habitId === 'gym' && l.date === d)).length;
      gymDue = done < per;
    }
    return { tasks: left || undefined, us: unread ? 'dot' : undefined, gym: gymDue ? 'dot' : undefined };
  }, [tasks, habits, logs, items, owner, linked]);
}

/* ---------------- quick actions (long-press a bar icon) ---------------- */
type Quick = 'cheer' | 'task' | null;
export function useQuickAction() {
  const nav = useNavigate();
  const [open, setOpen] = useState<Quick>(null);
  const run = (id: SectionId) => {
    haptic('tap');
    if (id === 'today') nav('/today?checkin=1');
    else if (id === 'gym') nav('/gym');
    else if (id === 'mind') { nav('/journal'); window.setTimeout(() => (document.querySelector('textarea[aria-label="Journal entry"]') as HTMLTextAreaElement | null)?.focus(), 350); }
    else if (id === 'us') setOpen('cheer');
    else setOpen('task');
  };
  return { run, open, close: () => setOpen(null) };
}

export function QuickSheets({ open, close }: { open: Quick; close: () => void }) {
  const partner = usePartner(); const owner = useCouple((s) => s.owner); const put = useCouple((s) => s.put);
  const upsert = useStore((s) => s.upsert);
  const [title, setTitle] = useState('');
  useEffect(() => { if (open === 'cheer' && !partner) { close(); toast('Cheers need a linked partner'); } }, [open, partner, close]);
  const addTask = () => {
    const t = title.trim(); if (!t) return;
    upsert('tasks', { id: uid(), title: t, done: false, context: 'personal', tags: [], effort: 2, stat: 'discipline', date: today() });
    setTitle(''); close(); toast(`Added for today: ${t}`);
  };
  return (
    <>
      {partner && <CheerSheet open={open === 'cheer'} onClose={close} name={partner.name} onSend={(text) => {
        const t = text.trim(); if (!t) return;
        put('cheers', `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, { from: owner ?? 'me', to: partner.id, text: t.slice(0, 140), at: new Date().toISOString() });
        close(); toast('Cheer sent');
      }} />}
      <Sheet open={open === 'task'} onClose={() => { setTitle(''); close(); }} title="Add a task">
        <form className="qa-task" onSubmit={(e) => { e.preventDefault(); addTask(); }}>
          <Field label="What needs doing today?"><input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus enterKeyHint="done" /></Field>
          <Button type="submit" disabled={!title.trim()}>Add for today</Button>
        </form>
      </Sheet>
    </>
  );
}

/* ---------------- bottom bar ---------------- */
export function BottomBar({ hidden, onQuick }: { hidden: boolean; onQuick: (id: SectionId) => void }) {
  const sections = useSections(); const loc = useLocation(); const cur = sectionOf(loc.pathname);
  const badges = useBadges();
  const curIdx = sections.findIndex((s) => s.id === cur);
  const timer = useRef<number>(); const fired = useRef(false);
  const start = (id: SectionId) => { fired.current = false; window.clearTimeout(timer.current); timer.current = window.setTimeout(() => { fired.current = true; onQuick(id); }, 480); };
  const stop = () => window.clearTimeout(timer.current);
  return (
    <nav className={`tabbar${hidden ? ' hide' : ''}`} style={{ ['--n' as string]: sections.length }} aria-label="Sections">
      <span className={`tab-pill${curIdx < 0 ? ' off' : ''}`} style={{ ['--i' as string]: Math.max(0, curIdx) }} aria-hidden />
      {sections.map((s) => {
        const Icon = SECTION_ICON[s.id]; const b = badges[s.id];
        return (
          <NavLink key={s.id} to={s.pages[0].to} className={() => `tab${cur === s.id ? ' on' : ''}`} aria-label={`${s.label}. Hold: ${QUICK[s.id]}`}
            onPointerDown={() => start(s.id)} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onContextMenu={(e) => e.preventDefault()}
            onClick={(e) => { if (fired.current) { e.preventDefault(); fired.current = false; return; } }}>
            <span className="tab-ic"><Icon size={21} />{b === 'dot' ? <i className="tab-dot" aria-label="new" /> : b ? <i className="tab-n" key={b}>{b > 99 ? '99+' : b}</i> : null}</span>
            <span>{s.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );
}

/* ---------------- top: page tabs of this section, your initial, settings ---------------- */
export function TopBar() {
  const loc = useLocation(); const sections = useSections(); const me = useMePages();
  const name = useStore((s) => s.settings.name);
  const cur = sectionOf(loc.pathname);
  const pages: { to: string; label: string }[] = cur === 'me' ? me : (sections.find((s) => s.id === cur)?.pages ?? []);
  const tabsRef = useRef<HTMLDivElement>(null);
  const active = pages.findIndex((p) => p.to === loc.pathname);
  useThumb(tabsRef, active);
  // keep the chosen page tab in view when the row scrolls sideways
  useEffect(() => { tabsRef.current?.querySelector<HTMLElement>('.topbar-tab.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' }); }, [loc.pathname]);
  return (
    <div className="topbar">
      {pages.length > 1 ? (
        <div className="topbar-tabs mo-swap" key={cur ?? 'none'} ref={tabsRef} role="tablist" aria-label="Pages in this section" data-noswipe>
          <span className="mo-thumb" aria-hidden />
          {pages.map((p) => <NavLink key={p.to} to={p.to} role="tab" data-thumb className={({ isActive }) => `topbar-tab${isActive ? ' on' : ''}`}>{p.label}</NavLink>)}
        </div>
      ) : <span />}
      <div className="topbar-ic">
        {me.length > 0 && <NavLink to={me[0].to} className={() => `topbar-me${cur === 'me' ? ' on' : ''}`} aria-label="You: character, rewards and the 1,000">{(name || 'Me').trim().charAt(0).toUpperCase()}</NavLink>}
        <NavLink to="/settings" className={({ isActive }) => `topbar-gear${isActive ? ' on' : ''}`} aria-label="Settings"><IconSettings size={18} /></NavLink>
      </div>
    </div>
  );
}

/* ---------------- desktop rail: the same sections, every page listed ---------------- */
export function RailNav({ warm }: { warm: (to: string) => void }) {
  const sections = useSections(); const me = useMePages();
  const group = (key: string, label: string, Icon: IconC, pages: { to: string; label: string }[]) => (
    <div className="rail-group" key={key}>
      <div className="rail-h"><Icon size={14} />{label}</div>
      {pages.map((p) => <NavLink key={p.to} to={p.to} onPointerEnter={() => warm(p.to)} onFocus={() => warm(p.to)} className={({ isActive }) => `rail-link${isActive ? ' on' : ''}`}>{p.label}</NavLink>)}
    </div>
  );
  return (
    <nav>
      {sections.map((s: Section) => group(s.id, s.label, SECTION_ICON[s.id], s.pages))}
      {me.length > 0 && group('me', 'You', IconCharacter, me)}
      {group('settings', 'App', IconSettings, [{ to: '/settings', label: 'Settings' }])}
    </nav>
  );
}
