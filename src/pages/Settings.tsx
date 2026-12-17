import { useEffect, useMemo, useRef, useState } from 'react';
import { DUR, useFlip } from '../lib/motion';
import { useStore } from '../store';
import { supabase } from '../lib/supabase';
import { useSyncInfo } from '../sync/api';
import { Button, Field, Page, Sheet } from '../components/ui';
import { toast } from '../components/Toast';
import { ALWAYS, TAB_LIST, setHiddenTabs, useHiddenTabs } from '../lib/tabs';
import { SECTIONS, setNavOrder, useNavOrder, type SectionId } from '../lib/nav';
import { applyPack, listPacks, type StarterPack } from '../lib/starterPack';
import ThemePicker from '../components/ThemePicker';
import { MoodIcon, setMoodStyle, useMoodStyle, type MoodStyle } from '../components/MoodIcon';
import { setSoundsOn, useSoundsOn } from '../lib/sound';
import { setHapticsOn, useHapticsOn } from '../lib/haptic';
import { DataSyncSections } from '../components/sync/DataSyncSections';
import { liveActions, useOnline } from '../components/sync/actions';
import { Defer } from '../components/motion';
import './settings.css';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export default function Settings() {
  const settings = useStore((s) => s.settings);
  const info = useSyncInfo();
  const online = useOnline();
  const [email, setEmail] = useState<string>();
  useEffect(() => { supabase?.auth.getSession().then(({ data }) => setEmail(data.session?.user.email ?? undefined)).catch(() => {}); }, []);

  const patch = (p: Partial<typeof settings>) => useStore.setState((s) => ({ settings: { ...s.settings, ...p } }));

  return (
    <Page title="Settings" kicker="Preferences">
      <div className="set-stack">
        <section className="card set-card" style={{ ['--d' as string]: '30ms' }}>
          <div className="set-head"><h2 className="display set-h">Theme</h2></div>
          <p className="set-note" style={{ marginTop: 0 }}>Pick a look. It applies everywhere and syncs to your phone. Every theme has a dark and a light version.</p>
          <ThemePicker />
        </section>

        <section className="card set-card" style={{ ['--d' as string]: '60ms' }}>
          <div className="set-head"><h2 className="display set-h">Rhythm</h2></div>
          <div className="set-grid">
            <div className="wide"><Field label="Your name"><input maxLength={200} value={settings.name} onChange={(e) => patch({ name: e.target.value })} /></Field></div>
            <Field label="Wake time, weekdays"><input type="time" value={settings.wakeTime} onChange={(e) => { if (TIME.test(e.target.value)) patch({ wakeTime: e.target.value }); }} /></Field>
            <Field label="Weekends (optional)"><input type="time" value={settings.weekendWake ?? ''} onChange={(e) => patch({ weekendWake: e.target.value || undefined })} /></Field>
          </div>
          <p className="set-note">Tapping "I'm up" within 15 minutes of this time earns full Discipline XP.</p>
        </section>

        {/* below the first screen: built once the page has slid in, so opening Settings does not stall */}
        <Defer after={DUR.slow} minHeight={1200}>
          <BarOrderSection />
          <TabsSection />
          <MoodIconSection />
          <SoundsSection />
          <VibrationSection />
          <StarterPackSection />

          <DataSyncSections info={info} online={online} email={email} actions={liveActions} local={!supabase} />
          {supabase && email && <PasswordCard />}
        </Defer>
      </div>
    </Page>
  );
}

/** Show or hide each tab. Today and Settings always stay. */
function TabsSection() {
  const hidden = useHiddenTabs();
  const flip = (to: string) => setHiddenTabs(hidden.includes(to) ? hidden.filter((x) => x !== to) : [...hidden, to]);
  return (
    <section className="card set-card" aria-labelledby="set-tabs-h" style={{ ['--d' as string]: '90ms' }}>
      <div className="set-head"><h2 className="display set-h" id="set-tabs-h">Pages</h2><span className="set-count">{TAB_LIST.length - hidden.length} shown</span></div>
      <p className="set-note" style={{ marginTop: 0 }}>Hide the parts of Ledger you do not use. Nothing is deleted; turn a tab back on any time.</p>
      <ul className="set-tabs">
        {TAB_LIST.map((t) => {
          const fixed = ALWAYS.includes(t.to); const on = fixed || !hidden.includes(t.to);
          return (
            <li key={t.to}>
              <button type="button" role="switch" aria-checked={on} disabled={fixed} className="set-switch-row" onClick={() => flip(t.to)} data-tab={t.to}>
                <span className="set-switch-l">{t.label}{fixed && <span className="set-fixed">Always shown</span>}</span>
                <span className={`set-switch${on ? ' on' : ''}`} aria-hidden="true"><i /></span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Ready-made setups. Hidden when there are none. */
function StarterPackSection() {
  const packs = useMemo(() => listPacks(), []);
  const [pick, setPick] = useState<StarterPack | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!packs.length) return null;
  const apply = () => {
    if (!pick) return;
    try { const summary = applyPack(pick.id); setPick(null); toast(summary, { ms: 6000 }); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <section className="card set-card" aria-labelledby="set-pack-h" style={{ ['--d' as string]: '120ms' }} data-testid="starter-packs">
      <div className="set-head"><h2 className="display set-h" id="set-pack-h">Starter pack</h2></div>
      <p className="set-note" style={{ marginTop: 0 }}>A ready-made setup to start from: habits, wake time, gym program and tabs.</p>
      <ul className="set-packs">
        {packs.map((p) => (
          <li key={p.id}>
            <div className="set-pack-t">
              <div className="set-pack-name">{p.name}{p.draft && <span className="set-tag">Draft</span>}</div>
              <div className="set-pack-line">{p.line}</div>
            </div>
            <Button variant="ghost" onClick={() => { setErr(null); setPick(p); }} aria-label={`Apply ${p.name}`}>Apply</Button>
          </li>
        ))}
      </ul>
      <Sheet open={!!pick} onClose={() => setPick(null)} title={pick ? `Apply ${pick.name}?` : 'Apply'}>
        <div className="set-pack-sheet">
          <p>This replaces your habits (the old ones are archived), sets the wake time, the gym program and the tabs.</p>
          {err && <p className="set-err" role="alert">{err}</p>}
          <div className="set-actions"><Button onClick={apply}>Apply {pick?.name}</Button><Button variant="ghost" onClick={() => setPick(null)}>Cancel</Button></div>
        </div>
      </Sheet>
    </section>
  );
}

/** Change the account password (signed in, cloud only). */
function PasswordCard() {
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const ok = pw.length >= 8 && pw === pw2;
  const save = async () => {
    if (!supabase || !ok) return;
    setBusy(true); setErr(null);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    setPw(''); setPw2(''); toast('Password changed');
  };
  return (
    <section className="card set-card" aria-labelledby="set-pw-h" data-testid="password-card">
      <div className="set-head"><h2 className="display set-h" id="set-pw-h">Password</h2></div>
      <form className="set-pw" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field label="New password (at least 8 characters)"><input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        <Field label="Repeat it"><input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></Field>
        {pw2 && pw !== pw2 && <p className="set-note">The two passwords are different.</p>}
        {err && <p className="set-note" role="alert">{err}</p>}
        <div className="set-actions"><Button type="submit" disabled={!ok || busy}>{busy ? 'Saving…' : 'Change password'}</Button></div>
      </form>
    </section>
  );
}

/** Faces or weather for the mood check-in (per person, synced). */
function MoodIconSection() {
  const cur = useMoodStyle();
  const opts: { id: MoodStyle; label: string }[] = [{ id: 'faces', label: 'Faces' }, { id: 'weather', label: 'Weather' }];
  return (
    <section className="card set-card" aria-labelledby="set-mood-h" data-testid="mood-icons">
      <div className="set-head"><h2 className="display set-h" id="set-mood-h">Mood icons</h2></div>
      <p className="set-note" style={{ marginTop: 0 }}>How the mood check-in looks, from low to great.</p>
      <div className="set-mood" role="radiogroup" aria-label="Mood icons">
        {opts.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={cur === o.id} className={`set-mood-opt${cur === o.id ? ' on' : ''}`} onClick={() => setMoodStyle(o.id)}>
            <span className="set-mood-row" aria-hidden="true">{[1, 2, 3, 4, 5].map((l) => <MoodIcon key={l} level={l} size={24} style={o.id} />)}</span>
            <span className="set-mood-l">{o.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Soft sounds for taps, wins and celebrations. Off by default; per person, synced. */
function SoundsSection() {
  const on = useSoundsOn();
  return (
    <section className="card set-card" aria-labelledby="set-sound-h" data-testid="sounds">
      <div className="set-head"><h2 className="display set-h" id="set-sound-h">Sounds</h2></div>
      <p className="set-note" style={{ marginTop: 0 }}>Soft sounds when you log something or hit a milestone.</p>
      <button type="button" role="switch" aria-checked={on} className="set-switch-row" onClick={() => setSoundsOn(!on)} data-testid="sounds-switch">
        <span className="set-switch-l">Play sounds</span>
        <span className={`set-switch${on ? ' on' : ''}`} aria-hidden="true"><i /></span>
      </button>
    </section>
  );
}

/** The bottom bar's order (also the order you swipe through). Per person, synced. */
function BarOrderSection() {
  const order = useNavOrder();
  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= order.length) return; const n = [...order]; [n[i], n[j]] = [n[j], n[i]]; setNavOrder(n); };
  const pages = (id: SectionId) => SECTIONS[id].pages.map((p) => p.label).join(', ');
  const listRef = useRef<HTMLOListElement>(null);
  useFlip(listRef, order.join()); // a moved section glides to its new place
  return (
    <section className="card set-card" aria-labelledby="set-bar-h" data-testid="bar-order">
      <div className="set-head"><h2 className="display set-h" id="set-bar-h">Bottom bar</h2></div>
      <p className="set-note" style={{ marginTop: 0 }}>The order of the five sections on the bar. Swiping sideways follows the same order. Hold a section on the bar for its quick action.</p>
      <ol className="set-order" ref={listRef}>
        {order.map((id, i) => (
          <li key={id} data-flip={id}>
            <span className="set-order-n">{i + 1}</span>
            <span className="set-order-l"><b>{SECTIONS[id].label}</b><small>{pages(id)}</small></span>
            <button type="button" className="set-order-b" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${SECTIONS[id].label} up`}>↑</button>
            <button type="button" className="set-order-b" onClick={() => move(i, 1)} disabled={i === order.length - 1} aria-label={`Move ${SECTIONS[id].label} down`}>↓</button>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Vibration for key moments only (habit or task done, long-press, your own big wins). On by default; per person, synced. */
function VibrationSection() {
  const on = useHapticsOn();
  return (
    <section className="card set-card" aria-labelledby="set-vib-h" data-testid="vibration">
      <div className="set-head"><h2 className="display set-h" id="set-vib-h">Vibration</h2></div>
      <p className="set-note" style={{ marginTop: 0 }}>A light tap when you finish a habit or task, hold a button, or hit a big win. Android only: iPhones do not let web apps vibrate.</p>
      <button type="button" role="switch" aria-checked={on} className="set-switch-row" onClick={() => setHapticsOn(!on)} data-testid="vibration-switch">
        <span className="set-switch-l">Vibrate</span>
        <span className={`set-switch${on ? ' on' : ''}`} aria-hidden="true"><i /></span>
      </button>
    </section>
  );
}
