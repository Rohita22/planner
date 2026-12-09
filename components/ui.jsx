'use client';
import { KINDS, PLACES, daysUntil, fmt } from '@/lib/basics';
import { areaOptions, dueLabel, extraValues, placeOf, setDay, timeRange, toneOf, warningsFor } from '@/lib/planner';
import { usePlanner } from './PlannerContext';

const PATHS = {
  today: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  calendar: <><rect x="3" y="4.5" width="18" height="16.5" rx="4" /><path d="M8 2.5v4M16 2.5v4M3 10h18" /></>,
  tasks: <><circle cx="12" cy="12" r="9.5" /><path d="m8 12.5 2.7 2.7L16.5 9.5" /></>,
  notes: <><path d="M6 3h9l5 5v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z" /><path d="M14 3v6h6M8 13h8M8 17h5" /></>,
  settings: <><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2.5" /><circle cx="8" cy="17" r="2.5" /></>,
  bell: <><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z" /><path d="M10 20a2 2 0 0 0 4 0" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  folder: <path d="M3 7a2 2 0 0 1 2-2h4l2.5 2.5H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  upload: <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />,
  left: <path d="m15 5-7 7 7 7" />,
  right: <path d="m9 5 7 7-7 7" />,
};

export const Icon = ({ name }) => (
  <span className="icon" aria-hidden="true">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{PATHS[name]}</svg>
  </span>
);

export const Header = ({ title, subtitle, children }) => (
  <header>
    <div><h1>{title}</h1>{subtitle && <p className="muted">{subtitle}</p>}</div>
    <div className="controls">{children}</div>
  </header>
);

export const AddButton = ({ label, onClick }) => (
  <button className="primary" onClick={onClick}><Icon name="plus" />{label}</button>
);

export const Card = ({ title, action, children }) => (
  <section className="card">
    {title && <div className="card-head"><h2>{title}</h2>{action}</div>}
    {children}
  </section>
);

export const Empty = ({ text, label, onClick }) => (
  <div className="empty"><p>{text}</p>{label && <button className="soft" onClick={onClick}>{label}</button>}</div>
);

export const PlaceToggle = ({ current, label, onPick }) => (
  <div className="toggle" role="group" aria-label={label}>
    {Object.entries(PLACES).map(([value, name]) => (
      <button key={value} type="button" className={value === current ? `on ${value}` : ''}
        aria-pressed={value === current} onClick={() => onPick(value)}>{name}</button>
    ))}
  </div>
);

export function DayToggle({ date }) {
  const { data, update } = usePlanner();
  return <PlaceToggle current={placeOf(data, date)} label={`Where you are on ${fmt(date)}`}
    onPick={(place) => update((d) => setDay(d, date, place))} />;
}

export function EventItem({ event, date, dayEvents }) {
  const { data, editEvent } = usePlanner();
  return (
    <button className={`event ${toneOf(data, event.area)}`} onClick={() => editEvent(event, date)}>
      <span className="time">{timeRange(event)}</span>
      <strong>{event.title}</strong>
      {[event.location, ...extraValues(data, event)].filter(Boolean).map((text, i) => <span key={i} className="where">{text}</span>)}
      {warningsFor(data, event, date, dayEvents).map((w) => <span key={w} className="tag">{w}</span>)}
    </button>
  );
}

export function TaskRow({ task }) {
  const { data, update, editTask } = usePlanner();
  const days = task.due ? daysUntil(task.due) : null;
  const urgency = task.done || days === null ? '' : days < 0 ? 'late' : days <= 2 ? 'soon' : '';
  return (
    <div className={`row ${task.done ? 'done' : ''}`}>
      <input type="checkbox" checked={!!task.done} aria-label={`Mark ${task.title} done`}
        onChange={(e) => {
          const done = e.target.checked;
          update((d) => { const t = d.tasks.find((x) => x.id === task.id); if (t) t.done = done; });
        }} />
      <button className="link" onClick={() => editTask(task)}>
        <span className="title">{task.title}</span>
        <span className="meta">
          <i className={`dot ${toneOf(data, task.area)}`} />{areaOptions(data)[task.area]}
          {task.kind !== 'task' && ` · ${KINDS[task.kind]}`}
          {task.priority === 'high' && !task.done && ' · High priority'}
        </span>
      </button>
      {task.due && <span className={`due ${urgency}`}>{task.done ? fmt(task.due, { day: 'numeric', month: 'short' }) : dueLabel(task.due)}</span>}
    </div>
  );
}
