'use client';
import { useEffect, useState } from 'react';
import { DAY_NAMES, HOLIDAYS, PLACES, addDays, fmt, iso, mondayOf, parse, today } from '@/lib/basics';
import { eventsOn, placeOf, toneOf } from '@/lib/planner';
import { usePlanner } from './PlannerContext';
import { AddButton, Header, Icon } from './ui';
import WeekGrid from './WeekGrid';

function Month({ month, onPick }) {
  const { data } = usePlanner();
  const first = `${month}-01`;
  const start = mondayOf(first);
  const lastDay = iso(new Date(parse(first).getFullYear(), parse(first).getMonth() + 1, 0));
  const weeks = Math.round((parse(mondayOf(lastDay)) - parse(start)) / 604800000) + 1;
  return (
    <div>
      <div className="month">
        {[1, 2, 3, 4, 5, 6, 0].map((d) => <div key={d} className="dow">{DAY_NAMES[d]}</div>)}
        {[...Array(weeks * 7)].map((_, i) => {
          const date = addDays(start, i);
          const items = [
            ...data.tasks.filter((t) => t.due === date && !t.done).map((t) => ({ id: t.id, title: t.title, tone: t.kind === 'exam' ? 'exam' : 'deadline' })),
            ...eventsOn(data, date).map((ev) => ({ id: ev.id, title: ev.title, tone: toneOf(data, ev.area) })),
          ];
          return (
            <button key={date} onClick={() => onPick(date)}
              className={`cell ${placeOf(data, date)} ${date.startsWith(month) ? '' : 'outside'} ${date === today() ? 'is-today' : ''}`}
              aria-label={`${fmt(date)}: ${PLACES[placeOf(data, date)]}, ${items.length} items`}>
              <span className="num">{parse(date).getDate()}</span>
              {HOLIDAYS[date] && <span className="chip holiday">{HOLIDAYS[date]}</span>}
              {items.slice(0, 3).map((item) => <span key={item.id} className={`chip ${item.tone}`}>{item.title}</span>)}
              {items.length > 3 && <span className="more">+{items.length - 3} more</span>}
            </button>
          );
        })}
      </div>
      <div className="legend">
        {Object.entries(PLACES).map(([key, label]) => <span key={key}><i className={`swatch ${key}`} />{label} day</span>)}
      </div>
    </div>
  );
}

export default function Calendar() {
  const { editEvent } = usePlanner();
  const [mode, setMode] = useState('week');
  const [weekStart, setWeekStart] = useState(() => mondayOf(today()));
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const weekly = mode === 'week';

  // Opened from a day on the Today page
  useEffect(() => {
    const date = new URLSearchParams(window.location.search).get('week');
    if (/^\d{4}-\d{2}-\d{2}$/.test(date || '')) setWeekStart(mondayOf(date));
  }, []);

  function move(n) {
    if (weekly) setWeekStart(n ? addDays(weekStart, n * 7) : mondayOf(today()));
    else {
      const d = parse(`${month}-01`);
      d.setMonth(d.getMonth() + n);
      setMonth(n ? iso(d).slice(0, 7) : today().slice(0, 7));
    }
  }

  const short = { day: 'numeric', month: 'short' };
  return (
    <>
      <Header title={weekly ? `${fmt(weekStart, short)} – ${fmt(addDays(weekStart, 6), short)}` : fmt(`${month}-01`, { month: 'long', year: 'numeric' })}>
        <div className="toggle" role="group" aria-label="Calendar view">
          {['week', 'month'].map((m) => (
            <button key={m} className={m === mode ? 'on' : ''} aria-pressed={m === mode} onClick={() => setMode(m)}>{m === 'week' ? 'Week' : 'Month'}</button>
          ))}
        </div>
        <div className="stepper">
          <button onClick={() => move(-1)} aria-label="Previous"><Icon name="left" /></button>
          <button onClick={() => move(0)}>Today</button>
          <button onClick={() => move(1)} aria-label="Next"><Icon name="right" /></button>
        </div>
        <AddButton label="Event" onClick={() => editEvent(null)} />
      </Header>
      {weekly
        ? <WeekGrid start={weekStart} />
        : <Month month={month} onPick={(date) => { setWeekStart(mondayOf(date)); setMode('week'); }} />}
    </>
  );
}
