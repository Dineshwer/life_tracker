import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { toast } from '../components/Toast';
import { Num, useThumb } from '../components/motion';
import { DUR, IOS, pop, reduceMotion, useFlip } from '../lib/motion';
import { useStore, uid } from '../store';
import { Bar, Button, Page, SectionHeader } from '../components/ui';
import { today } from '../lib/dates';
import type { Book } from '../types';
import './books/books.css';

/** Run after a row's leave animation; at once when motion is reduced. */
const after = (fn: () => void) => { if (reduceMotion()) fn(); else window.setTimeout(fn, DUR.mid); };

type Kind = 'self' | 'story';
const SHELF: Record<Kind, { name: string; blurb: string; ph: string }> = {
  self: { name: 'Self-growth', blurb: 'Books that change how you work and live', ph: 'Atomic Habits' },
  story: { name: 'Stories', blurb: 'Novels and fiction, just for the pleasure', ph: 'The Alchemist' },
};
const kindOf = (b: Book): Kind => b.kind ?? 'self';

function Shelf({ kind }: { kind: Kind }) {
  const all = useStore((s) => s.books);
  const upsert = useStore((s) => s.upsert);
  const remove = useStore((s) => s.remove);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [pages, setPages] = useState('');
  const books = useMemo(() => all.filter((b) => kindOf(b) === kind), [all, kind]);
  const reading = books.filter((b) => b.status === 'reading');
  const queued = books.filter((b) => b.status === 'queued');
  const done = books.filter((b) => b.status === 'done').sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''));

  function add(e: FormEvent) {
    e.preventDefault();
    const t = title.trim(); if (!t) return;
    const n = parseInt(pages, 10);
    upsert('books', { id: uid(), title: t, status: 'queued', kind, ...(author.trim() ? { author: author.trim() } : {}), ...(n > 0 ? { pages: n } : {}) });
    setTitle(''); setAuthor(''); setPages('');
  }
  const start = (b: Book) => upsert('books', { ...b, status: 'reading', startedAt: today() });
  const finish = (b: Book) => upsert('books', { ...b, status: 'done', finishedAt: today(), page: b.pages ?? b.page });
  const setPage = (b: Book, v: string) => { const n = Math.max(0, parseInt(v, 10) || 0); upsert('books', { ...b, page: b.pages ? Math.min(n, b.pages) : n }); };
  const rate = (b: Book, r: number, el?: Element | null) => { upsert('books', { ...b, rating: b.rating === r ? undefined : r }); pop(el ?? null, 1.3); };
  // a removed book folds away, then the toast offers Undo; books moving between lists glide there (FLIP)
  const [leaving, setLeaving] = useState<string[]>([]);
  const drop = (b: Book) => { setLeaving((l) => [...l, b.id]); after(() => { remove('books', b.id); setLeaving((l) => l.filter((x) => x !== b.id)); toast(`Removed: ${b.title}`, { undo: () => upsert('books', b) }); }); };
  const shelfRef = useRef<HTMLElement>(null);
  useFlip(shelfRef, books.map((b) => `${b.id}:${b.status}`).join());
  const cls = (b: Book, c: string) => `${c}${leaving.includes(b.id) ? ' flip-exit' : ''}`;

  return (
    <section className="bk-shelf card" ref={shelfRef}>
      <header className="bk-head">
        <div><h2 className="display bk-name">{SHELF[kind].name}</h2><p className="bk-blurb">{SHELF[kind].blurb}</p></div>
        <div className="bk-count"><b><Num value={done.length} /></b><span>finished</span></div>
      </header>

      <SectionHeader label="Reading now" right={reading.length || undefined} />
      {reading.length === 0 ? <p className="bk-empty">Nothing in your hands. Start one from Up next.</p> : (
        <ul className="bk-list">
          {reading.map((b) => (
            <li className={cls(b, 'bk-item bk-now')} key={b.id} data-flip={b.id}>
              <div className="bk-main"><div className="bk-title">{b.title}</div>{b.author && <div className="bk-by">{b.author}</div>}</div>
              <div className="bk-prog">
                <label className="bk-pg">Page <input type="number" min={0} max={b.pages || undefined} inputMode="numeric" value={b.page ?? 0} onChange={(e) => setPage(b, e.target.value)} aria-label={`Current page of ${b.title}`} />{b.pages ? <span>of {b.pages}</span> : null}</label>
                {b.pages ? <Bar pct={(b.page ?? 0) / b.pages} height={4} /> : null}
              </div>
              <div className="bk-act"><Button variant="ghost" onClick={() => finish(b)}>Finished</Button><Button variant="text" onClick={() => upsert('books', { ...b, status: 'queued' })}>Pause</Button></div>
            </li>
          ))}
        </ul>
      )}

      <SectionHeader label="Up next" right={queued.length || undefined} />
      <form className="bk-add" onSubmit={add}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={`Add a book, e.g. ${SHELF[kind].ph}`} aria-label="Book title" />
        <input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Author" aria-label="Author" />
        <input value={pages} onChange={(e) => setPages(e.target.value)} placeholder="Pages" inputMode="numeric" aria-label="Pages" className="bk-pages" />
        <Button type="submit">Add</Button>
      </form>
      {queued.length === 0 ? <p className="bk-empty">Your reading list is empty.</p> : (
        <ul className="bk-list">
          {queued.map((b) => (
            <li className={cls(b, 'bk-item')} key={b.id} data-flip={b.id}>
              <div className="bk-main"><div className="bk-title">{b.title}</div><div className="bk-by">{[b.author, b.pages ? `${b.pages} pages` : ''].filter(Boolean).join(' · ')}</div></div>
              <div className="bk-act"><Button variant="ghost" onClick={() => start(b)}>Start reading</Button><Button variant="text" onClick={() => drop(b)} aria-label={`Remove ${b.title}`}>Remove</Button></div>
            </li>
          ))}
        </ul>
      )}

      {done.length > 0 && (<>
        <SectionHeader label="Finished" right={done.length} />
        <ul className="bk-list">
          {done.map((b) => (
            <li className={cls(b, 'bk-item is-done')} key={b.id} data-flip={b.id}>
              <div className="bk-main"><div className="bk-title">{b.title}</div><div className="bk-by">{[b.author, b.finishedAt].filter(Boolean).join(' · ')}</div></div>
              <div className="bk-stars" role="group" aria-label={`Rate ${b.title}`}>{[1, 2, 3, 4, 5].map((r) => <button key={r} className={(b.rating ?? 0) >= r ? 'on' : ''} onClick={(e) => rate(b, r, e.currentTarget)} aria-label={`${r} star${r > 1 ? 's' : ''}`}>★</button>)}</div>
              <div className="bk-act"><Button variant="text" onClick={() => upsert('books', { ...b, status: 'queued', finishedAt: undefined, startedAt: undefined, page: 0 })}>Reread</Button><Button variant="text" onClick={() => drop(b)} aria-label={`Remove ${b.title}`}>Remove</Button></div>
            </li>
          ))}
        </ul>
      </>)}
    </section>
  );
}

export default function Books() {
  const books = useStore((s) => s.books);
  const [tab, setTab] = useState<Kind>('self');
  const total = books.filter((b) => b.status === 'done').length;
  const now = books.filter((b) => b.status === 'reading').length;
  // phone: the shelves slide sideways and a pill glides under the chosen one
  const tabsRef = useRef<HTMLDivElement>(null);
  useThumb(tabsRef, tab === 'self' ? 0 : 1);
  const cols = useRef<Record<Kind, HTMLDivElement | null>>({ self: null, story: null });
  const firstTab = useRef(true);
  useEffect(() => {
    if (firstTab.current) { firstTab.current = false; return; }
    const el = cols.current[tab]; if (!el || reduceMotion()) return;
    const d = tab === 'story' ? 1 : -1;
    el.animate([{ opacity: 0, transform: `translate3d(${d * 32}px,0,0)` }, { opacity: 1, transform: 'none' }], { duration: DUR.slow, easing: IOS });
  }, [tab]);
  return (
    <Page title="Books" kicker={`${now} reading · ${total} finished`}>
      <div className="bk-tabs" role="tablist" aria-label="Shelf" ref={tabsRef}>
        <span className="mo-thumb" aria-hidden />
        {(['self', 'story'] as Kind[]).map((k) => <button key={k} data-thumb role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{SHELF[k].name}</button>)}
      </div>
      <div className="bk-grid">
        <div className={`bk-col enter ${tab === 'self' ? 'show' : ''}`} style={{ ['--i' as string]: 1 }} ref={(el) => { cols.current.self = el; }}><Shelf kind="self" /></div>
        <div className={`bk-col enter ${tab === 'story' ? 'show' : ''}`} style={{ ['--i' as string]: 2 }} ref={(el) => { cols.current.story = el; }}><Shelf kind="story" /></div>
      </div>
    </Page>
  );
}
