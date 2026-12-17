import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useStore } from '../store';
import { Button, Field, Page, SectionHeader } from '../components/ui';
import type { Video } from '../types';
import HackerTubeTab from './entertainment/HackerTubeTab';
import CoursesTab from '../entertainment/courses/CoursesTab';
import ChannelsTab from '../entertainment/channels/ChannelsTab';
import { PlayerProvider, usePlayer } from '../entertainment/ui/player';
import { Thumb } from '../entertainment/ui/Thumb';
import { parseYouTubeId } from './entertainment/parse';
import { toast } from '../components/Toast';
import { useThumb } from '../components/motion';
import { DUR, IOS, reduceMotion, useFlip, useListPresence } from '../lib/motion';
import '../entertainment/ui/ui.css';
import './entertainment/entertainment.css';

export { parseYouTubeId };

const TABS = [{ id: 'hackertube', label: 'HackerTube' }, { id: 'courses', label: 'Courses' }, { id: 'channels', label: 'Channels' }, { id: 'saved', label: 'Saved' }] as const;
type TabId = (typeof TABS)[number]['id'];
const SKEY = 'ledger-ent-tab';
const initialTab = (): TabId => {
  try { const h = location.hash.slice(1); const v = TABS.find((t) => t.id === h) ?? TABS.find((t) => t.id === sessionStorage.getItem(SKEY)); if (v) return v.id; } catch { /* */ }
  return 'courses';
};

function SavedTab() {
  const { play } = usePlayer();
  const videos = useStore((s) => s.videos);
  const addVideo = useStore((s) => s.addVideo);
  const setWatched = useStore((s) => s.setVideoWatched);
  const removeVideo = useStore((s) => s.removeVideo);
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [tag, setTag] = useState<Video['tag']>('learn');
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState<'all' | 'learn' | 'fun'>('all');

  const queue = useMemo(() => videos.filter((v) => !v.watchedAt && (filter === 'all' || v.tag === filter)).sort((a, b) => a.addedAt.localeCompare(b.addedAt)), [videos, filter]);
  const done = useMemo(() => videos.filter((v) => v.watchedAt).sort((a, b) => (b.watchedAt ?? '').localeCompare(a.watchedAt ?? '')), [videos]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const id = parseYouTubeId(url);
    if (!id) { setErr('That does not look like a YouTube link.'); return; }
    if (videos.some((v) => v.ytId === id)) { setErr('Already in your list.'); return; }
    let name = title.trim();
    if (!name) {
      // YouTube's oEmbed returns the title; if offline or blocked we fall back to a generic name you can see in the player.
      try {
        const r = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}&format=json`);
        if (r.ok) name = (await r.json()).title ?? '';
      } catch { /* offline */ }
    }
    addVideo(id, name, tag);
    setUrl(''); setTitle(''); setErr('');
  }

  // removing asks nothing: the row folds away and the toast offers Undo
  const remove = (v: Video) => {
    removeVideo(v.id);
    toast(`Removed: ${v.title || 'video'}`, { undo: () => { const st = useStore.getState(); st.addVideo(v.ytId, v.title, v.tag); if (v.watchedAt) { const n = useStore.getState().videos.find((x) => x.ytId === v.ytId); if (n) st.setVideoWatched(n.id, true); } } });
  };
  const qList = useListPresence(queue, (v) => v.id);
  const dList = useListPresence(done.slice(0, 20), (v) => v.id);
  const qRef = useRef<HTMLUListElement>(null); const dRef = useRef<HTMLUListElement>(null);
  useFlip(qRef, qList.map((x) => x.key).join());
  useFlip(dRef, dList.map((x) => x.key).join());

  // a plain function (not a component defined in render) so rows are not remounted on every render
  const Row = ({ v, exiting }: { v: Video; exiting?: boolean }) => (
    <li key={v.id} className={`en-item mo-row-solo ${v.watchedAt ? 'is-done' : ''}${exiting ? ' flip-exit' : ''}`} data-flip={v.id}>
      <Thumb ytId={v.ytId} title={v.title} onPlay={() => play({ ytId: v.ytId, title: v.title })} />
      <div className="en-body">
        <div className="en-title">{v.title}</div>
        <div className="en-meta"><span className={`en-tag ${v.tag}`}>{v.tag === 'learn' ? 'Learn' : 'Fun'}</span></div>
      </div>
      <div className="en-actions">
        <Button variant="text" onClick={() => setWatched(v.id, !v.watchedAt)}>{v.watchedAt ? 'Undo' : 'Watched'}</Button>
        <Button variant="text" className="en-del" onClick={() => remove(v)} aria-label={`Remove ${v.title}`}>Remove</Button>
      </div>
    </li>
  );

  return (
    <>
      <form className="card en-add" onSubmit={submit}>
        <div className="en-add-grid">
          <Field label="YouTube link"><input value={url} onChange={(e) => { setUrl(e.target.value); setErr(''); }} placeholder="https://www.youtube.com/watch?v=…" inputMode="url" required /></Field>
          <Field label="Title (optional)"><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Filled in for you if left blank" /></Field>
        </div>
        <div className="en-add-foot">
          <div className="en-seg" role="group" aria-label="Type">
            <button type="button" className={tag === 'learn' ? 'on' : ''} onClick={() => setTag('learn')}>Learn</button>
            <button type="button" className={tag === 'fun' ? 'on' : ''} onClick={() => setTag('fun')}>Fun</button>
          </div>
          {err && <span className="en-err" role="alert">{err}</span>}
          <span className="en-sp" />
          <Button type="submit">Add to queue</Button>
        </div>
      </form>

      <SectionHeader label="Saved for later" right={
        <span className="en-filter">{(['all', 'learn', 'fun'] as const).map((f) => <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f}</button>)}</span>
      } />
      {qList.length ? <ul className="en-list" ref={qRef}>{qList.map((x) => Row({ v: x.item, exiting: x.exiting }))}</ul>
        : <p className="en-empty">{videos.length ? 'Nothing queued in this filter.' : 'Your queue is empty. Add a link above and it appears here.'}</p>}

      {done.length > 0 && (<>
        <SectionHeader label="Watched" right={`${done.length}`} />
        <ul className="en-list" ref={dRef}>{dList.map((x) => Row({ v: x.item, exiting: x.exiting }))}</ul>
      </>)}
    </>
  );
}

export default function Entertainment() {
  const videos = useStore((s) => s.videos);
  const [tab, setTab] = useState<TabId>(initialTab);
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  useEffect(() => { try { sessionStorage.setItem(SKEY, tab); } catch { /* */ } }, [tab]);
  // tabs stay mounted once opened (no reload and no "Loading…" when you come back); the new one slides in from its side
  const [seen, setSeen] = useState<TabId[]>([tab]);
  const tabsRef = useRef<HTMLDivElement>(null);
  const idx = TABS.findIndex((t) => t.id === tab);
  useThumb(tabsRef, idx);
  const prevIdx = useRef(idx);
  const panels = useRef<Record<string, HTMLDivElement | null>>({});
  useLayoutEffect(() => {
    if (!seen.includes(tab)) setSeen((s) => [...s, tab]);
    const from = prevIdx.current; prevIdx.current = idx;
    const el = panels.current[tab];
    if (from === idx || !el || reduceMotion()) return;
    const d = idx > from ? 1 : -1;
    el.animate([{ opacity: 0, transform: `translate3d(${d * 28}px,0,0)` }, { opacity: 1, transform: 'none' }], { duration: DUR.slow, easing: IOS });
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  const queued = videos.filter((v) => !v.watchedAt).length;
  const weekAgo = Date.now() - 7 * 86400000;
  const weekCount = videos.filter((v) => v.watchedAt && new Date(v.watchedAt).getTime() >= weekAgo).length;

  const onKey = (e: KeyboardEvent) => {
    const i = TABS.findIndex((t) => t.id === tab);
    let n = -1;
    if (e.key === 'ArrowRight') n = (i + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') n = (i + TABS.length - 1) % TABS.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = TABS.length - 1;
    if (n < 0) return;
    e.preventDefault(); setTab(TABS[n].id); refs.current[TABS[n].id]?.focus();
  };

  return (
    <Page title="Entertainment" kicker={`${queued} saved · ${weekCount} watched this week`}>
      <PlayerProvider>
        <div className="en-tabs" role="tablist" aria-label="Entertainment" onKeyDown={onKey} ref={tabsRef}>
          <span className="mo-thumb" aria-hidden />
          {TABS.map((t) => (
            <button key={t.id} data-thumb ref={(el) => { refs.current[t.id] = el; }} type="button" role="tab" id={`en-tab-${t.id}`} aria-selected={tab === t.id} aria-controls={`en-panel-${t.id}`} tabIndex={tab === t.id ? 0 : -1} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </div>
        {TABS.filter((t) => t.id === tab || seen.includes(t.id)).map((t) => (
          <div key={t.id} id={`en-panel-${t.id}`} role="tabpanel" aria-labelledby={`en-tab-${t.id}`} className="en-panel" hidden={t.id !== tab} ref={(el) => { panels.current[t.id] = el; }}>
            {t.id === 'hackertube' && <HackerTubeTab />}
            {t.id === 'courses' && <CoursesTab />}
            {t.id === 'channels' && <ChannelsTab />}
            {t.id === 'saved' && <SavedTab />}
          </div>
        ))}
      </PlayerProvider>
    </Page>
  );
}
