'use client';
import { useRouter } from 'next/navigation';
import { HOLIDAYS, PLACES, addDays, daysUntil, fmt, mondayOf, parse, today } from '@/lib/basics';
import { byDue, eventsOn, placeOf } from '@/lib/planner';
import { usePlanner } from './PlannerContext';
import { Card, DayToggle, Empty, EventItem, TaskRow } from './ui';

const DAY_LINE = { uni: 'Uni day, working from home', office: 'Office day', off: 'Day off' };

const Countdown = ({ tone, label, target, name }) => (
  <div className={`tile ${tone}`}>
    <span className="label">{label}</span>
    <strong className="number">{daysUntil(target)}<small>{daysUntil(target) === 1 ? 'day' : 'days'}</small></strong>
    <span className="name">{name}</span>
    <span className="when">{fmt(target)}</span>
  </div>
);

function WeekStrip({ date }) {
  const { data } = usePlanner();
  const router = useRouter();
  const start = mondayOf(date);
  return (
    <div className="strip">
      {[...Array(7)].map((_, i) => {
        const d = addDays(start, i);
        const count = eventsOn(data, d).length;
        return (
          <button key={d} className={`${placeOf(data, d)} ${d === date ? 'is-today' : ''}`}
            onClick={() => router.push(`/calendar?week=${d}`)}
            aria-label={`${fmt(d)}: ${HOLIDAYS[d] || PLACES[placeOf(data, d)]}, ${count} events`}>
            <span className="dow">{fmt(d, { weekday: 'short' })}</span>
            <strong>{parse(d).getDate()}</strong>
            <span className="what">{HOLIDAYS[d] ? 'Holiday' : PLACES[placeOf(data, d)]}</span>
            <span className="dots">{[...Array(Math.min(count, 4))].map((__, n) => <i key={n} />)}</span>
          </button>
        );
      })}
    </div>
  );
}

export default function Today() {
  const { data, editEvent, editTask } = usePlanner();
  const date = today();
  const events = eventsOn(data, date);
  const open = data.tasks.filter((t) => !t.done);
  const due = open.filter((t) => t.kind !== 'exam' && t.due && daysUntil(t.due) <= 7).sort(byDue);
  const exams = open.filter((t) => t.kind === 'exam' && daysUntil(t.due) >= 0).sort(byDue).slice(0, 5);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const holiday = Object.keys(HOLIDAYS).sort().find((d) => d > date);

  return (
    <>
      <div className="bento">
        <div className={`tile hero ${placeOf(data, date)}`}>
          <span className="label">{greeting}</span>
          <h1>{fmt(date, { weekday: 'long' })}<br />{fmt(date, { day: 'numeric', month: 'long' })}</h1>
          <span className="name">{HOLIDAYS[date] || DAY_LINE[placeOf(data, date)]}</span>
          <DayToggle date={date} />
        </div>
        {exams.length
          ? <Countdown tone="pink" label="Next exam" target={exams[0].due} name={exams[0].title} />
          : (
            <div className="tile pink">
              <span className="label">Next exam</span>
              <span className="name">Nothing scheduled</span>
              <button className="soft" onClick={() => editTask(null, { kind: 'exam', area: 'uni' })}>Add an exam</button>
            </div>
          )}
        {holiday && <Countdown tone="yellow" label="Next holiday" target={holiday} name={HOLIDAYS[holiday]} />}
      </div>
      <WeekStrip date={date} />
      <div className="columns">
        <Card title="Schedule" action={<button className="soft" onClick={() => editEvent(null, date)}>Add event</button>}>
          {events.length
            ? <div className="timeline">{events.map((ev) => <EventItem key={ev.id} event={ev} date={date} dayEvents={events} />)}</div>
            : <Empty text="Nothing on today. Enjoy the space." />}
        </Card>
        <div>
          <Card title="Due this week" action={<button className="soft" onClick={() => editTask(null, { due: date })}>Add task</button>}>
            {due.length ? due.map((t) => <TaskRow key={t.id} task={t} />) : <Empty text="You are all caught up." />}
          </Card>
          {exams.length > 0 && <Card title="Exams">{exams.map((t) => <TaskRow key={t.id} task={t} />)}</Card>}
        </div>
      </div>
    </>
  );
}
