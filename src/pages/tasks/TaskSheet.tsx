import { useEffect, useRef, useState } from 'react';
import { useThumb } from '../../components/motion';
import { DUR, useFlip, useListPresence } from '../../lib/motion';
import type { Stat, Task, TaskContext } from '../../types';
import { Button, Field, Sheet } from '../../components/ui';
import { toast } from '../../components/Toast';
import { useStore, uid } from '../../store';
import { STATS, STAT_LABEL, TASK_XP } from '../../lib/xp';
import { today } from '../../lib/dates';

export const CONTEXTS: TaskContext[] = ['job', 'agency', 'personal', 'learning'];

interface Sub { id: string; title: string; done: boolean }

function Form({ task, onClose, defaults }: { task: Task | null; onClose: () => void; defaults: Partial<Task> }) {
  const all = useStore((s) => s.tasks);
  const upsert = useStore((s) => s.upsert);
  const remove = useStore((s) => s.remove);
  const existingSubs = task ? all.filter((t) => t.parentId === task.id) : [];

  const [title, setTitle] = useState(task?.title ?? '');
  const [date, setDate] = useState(task?.date ?? defaults.date ?? '');
  const [context, setContext] = useState<TaskContext>(task?.context ?? defaults.context ?? 'personal');
  const [tags, setTags] = useState((task?.tags ?? []).join(', '));
  const [effort, setEffort] = useState<1 | 2 | 3>(task?.effort ?? 2);
  const [stat, setStat] = useState<Stat>(task?.stat ?? 'discipline');
  const [rec, setRec] = useState<'none' | 'day' | 'week' | 'month'>(task?.recurrence?.every ?? 'none');
  const [interval, setIntervalN] = useState(task?.recurrence?.interval ?? 1);
  const [horizon, setHorizon] = useState<'none' | 'short' | 'long'>((() => { const h = task ? task.horizon : defaults.horizon; return h === 'short' || h === 'long' ? h : 'none'; })());
  const [subs, setSubs] = useState<Sub[]>(existingSubs.map((s) => ({ id: s.id, title: s.title, done: s.done })));
  const [subDraft, setSubDraft] = useState('');

  const addSub = () => {
    const v = subDraft.trim();
    if (!v) return;
    setSubs([...subs, { id: uid(), title: v, done: false }]);
    setSubDraft('');
  };

  const save = () => {
    const t = title.trim();
    if (!t) return;
    const id = task?.id ?? uid();
    const next: Task = {
      ...(task ?? { done: false }),
      id, title: t, context, effort, stat,
      date: date || undefined,
      tags: tags.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean),
      recurrence: rec === 'none' ? undefined : { every: rec, interval: Math.max(1, interval) },
      horizon: horizon === 'none' ? (task?.horizon === 'today' ? 'today' : undefined) : horizon,
    };
    upsert('tasks', next);
    const keep = new Set(subs.map((s) => s.id));
    existingSubs.forEach((s) => { if (!keep.has(s.id)) remove('tasks', s.id); });
    subs.forEach((s) => {
      const prev = existingSubs.find((x) => x.id === s.id);
      upsert('tasks', prev ? { ...prev, title: s.title } : {
        id: s.id, title: s.title, done: false, parentId: id, context, tags: [], effort: 1, stat, date: date || undefined,
      });
    });
    onClose();
  };

  // a new task focuses its title once the sheet has slid up (the keyboard opening mid-slide makes the page jump)
  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (task) return;
    const t = window.setTimeout(() => { const a = document.activeElement; if (!a || a === document.body || !a.closest('form')) titleRef.current?.focus({ preventScroll: true }); }, DUR.slow);
    return () => window.clearTimeout(t);
  }, [task]);
  const effortRef = useRef<HTMLDivElement>(null);
  useThumb(effortRef, effort - 1);
  const subsRef = useRef<HTMLDivElement>(null);
  const subItems = useListPresence(subs, (x) => x.id);
  useFlip(subsRef, subItems.map((x) => x.key).join());

  const del = () => {
    if (!task) return;
    const gone = [task, ...existingSubs];
    existingSubs.forEach((s) => remove('tasks', s.id));
    remove('tasks', task.id);
    onClose();
    toast(`Deleted: ${task.title}${existingSubs.length ? ` and ${existingSubs.length} subtask${existingSubs.length === 1 ? '' : 's'}` : ''}`, {
      undo: () => { const up = useStore.getState().upsert; gone.forEach((t) => up('tasks', t)); }, ms: 7000,
    });
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); save(); }}>
      <Field label="Title"><input ref={titleRef} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <div className="tk-form-row">
        <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Context">
          <select value={context} onChange={(e) => setContext(e.target.value as TaskContext)}>
            {CONTEXTS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Tags"><input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="comma, separated" /></Field>

      <div className="field">
        <span className="label">Effort</span>
        <div className="tk-opts" role="group" aria-label="Effort" ref={effortRef}>
          <span className="mo-thumb tk-opts-thumb" aria-hidden />
          {([1, 2, 3] as const).map((n) => (
            <button type="button" key={n} data-thumb className={effort === n ? 'on' : ''} onClick={() => setEffort(n)}>{n} · {TASK_XP[n]} XP</button>
          ))}
        </div>
      </div>
      <p className="tk-hint">Light 10 XP, solid 20 XP, heavy 40 XP. Awarded to the stat below when completed.</p>

      <div className="tk-form-row">
        <Field label="Stat">
          <select value={stat} onChange={(e) => setStat(e.target.value as Stat)}>
            {STATS.map((s) => <option key={s} value={s}>{STAT_LABEL[s]}</option>)}
          </select>
        </Field>
        <Field label="Horizon">
          <select value={horizon} onChange={(e) => setHorizon(e.target.value as 'none' | 'short' | 'long')}>
            <option value="none">None</option><option value="short">Short-term goal</option><option value="long">Long-term goal</option>
          </select>
        </Field>
      </div>

      <div className="tk-form-row">
        <Field label="Repeat">
          <select value={rec} onChange={(e) => setRec(e.target.value as typeof rec)}>
            <option value="none">Never</option><option value="day">Every N days</option><option value="week">Every N weeks</option><option value="month">Every N months</option>
          </select>
        </Field>
        <Field label="N">
          <input type="number" min={1} value={interval} disabled={rec === 'none'} onChange={(e) => setIntervalN(Number(e.target.value) || 1)} />
        </Field>
      </div>

      <div className="field">
        <span className="label">Subtasks</span>
        <div ref={subsRef}>
        {subItems.map(({ item: s, key, exiting }) => (
          <div className={`mo-row${exiting ? ' flip-exit' : ''}`} key={key} data-flip={key} aria-hidden={exiting || undefined}>
            <div className="tk-sub-edit">
              <span>{s.title}</span>
              <Button type="button" variant="text" onClick={() => setSubs(subs.filter((x) => x.id !== s.id))}>Remove</Button>
            </div>
          </div>
        ))}
        </div>
        <div className="tk-sub-add">
          <input value={subDraft} placeholder="Add a step" onChange={(e) => setSubDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSub(); } }} />
          <Button type="button" variant="ghost" onClick={addSub}>Add</Button>
        </div>
      </div>

      <div className="tk-form-actions">
        {task ? <Button type="button" variant="text" className="tk-danger-text" onClick={del}>Delete</Button> : <span />}
        <Button type="submit" disabled={!title.trim()}>Save</Button>
      </div>
    </form>
  );
}

export default function TaskSheet({ open, task, onClose, defaults }: { open: boolean; task: Task | null; onClose: () => void; defaults?: Partial<Task> }) {
  return (
    <Sheet open={open} onClose={onClose} title={task ? 'Edit task' : 'New task'}>
      <Form key={task?.id ?? 'new'} task={task} onClose={onClose} defaults={defaults ?? { date: today() }} />
    </Sheet>
  );
}
