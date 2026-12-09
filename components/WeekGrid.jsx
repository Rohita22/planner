'use client';
// The week as a timetable: one row per 30 minutes, events placed at their exact times
import { useEffect, useRef, useState } from 'react';
import { HOLIDAYS, KINDS, PLACES, addDays, fmt, pad, parse, today } from '@/lib/basics';
import { eventsOn, extraValues, moveEvent, placeOf, setDay, timeRange, toneOf, warningsFor } from '@/lib/planner';
import MoveDialog from './MoveDialog';
import { usePlanner } from './PlannerContext';

const SLOT = 30; // minutes
const SLOT_PX = 30;
const PX = SLOT_PX / SLOT; // pixels per minute

const minutes = (time) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
const clock = (min) => { const m = Math.min(min, 24 * 60 - 1); return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };

// An event without an end time is drawn as one hour
function span(ev) {
  const from = minutes(ev.start);
  const to = ev.end ? minutes(ev.end) : from + 60;
  return { from, to: Math.max(to, from + 15) };
}

// Events that overlap sit side by side
function layout(events) {
  const items = events.map((ev) => ({ ev, ...span(ev) })).sort((a, b) => a.from - b.from || b.to - a.to);
  let group = [], lanes = [], groupEnd = 0;
  const close = () => { for (const item of group) item.lanes = lanes.length; group = []; lanes = []; };
  for (const item of items) {
    if (item.from >= groupEnd) close();
    let lane = lanes.findIndex((end) => end <= item.from);
    if (lane < 0) lane = lanes.length;
    lanes[lane] = item.to;
    item.lane = lane;
    group.push(item);
    groupEnd = Math.max(groupEnd, item.to);
  }
  close();
  return items;
}

export default function WeekGrid({ start }) {
  const { data, update, editEvent, editTask } = usePlanner();
  const [drag, setDrag] = useState(null); // { date, first, last } in slots
  const [now, setNow] = useState(() => new Date());
  const [moving, setMoving] = useState(null); // preview of an event being dragged
  const [asking, setAsking] = useState(null); // dropped weekly event waiting for a choice
  const scroller = useRef(null);
  const grab = useRef(null);
  const dragged = useRef(false);
  const pointer = useRef('mouse');

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  // On narrow screens, bring today's column into view
  useEffect(() => {
    const box = scroller.current;
    const head = box.querySelector('.tt-head.is-today');
    box.scrollLeft = head ? head.offsetLeft - box.querySelector('.tt-corner').offsetWidth : 0;
  }, [start]);

  const days = [...Array(7)].map((_, i) => {
    const date = addDays(start, i);
    const events = eventsOn(data, date);
    return { date, events, timed: layout(events.filter((e) => e.start)), allDay: events.filter((e) => !e.start) };
  });

  // 08:00 to 22:00, stretched when something falls outside that
  const all = days.flatMap((d) => d.timed);
  const from = Math.floor(Math.min(8 * 60, ...all.map((t) => t.from)) / 60) * 60;
  const to = Math.ceil(Math.max(22 * 60, ...all.map((t) => t.to)) / 60) * 60;
  const slots = (to - from) / SLOT;
  const nowMin = now.getHours() * 60 + now.getMinutes();

  const slotAt = (e) => {
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    return Math.max(0, Math.min(slots - 1, Math.floor(y / SLOT_PX)));
  };

  function create(date, first, last) {
    const begin = from + Math.min(first, last) * SLOT;
    // A single click makes a one-hour event; dragging picks the exact length
    const end = first === last ? begin + 60 : from + (Math.max(first, last) + 1) * SLOT;
    const work = placeOf(data, date) === 'office';
    editEvent(null, date, { start: clock(begin), end: clock(end), type: work ? 'meeting' : 'class', area: work ? 'work' : 'uni' });
  }

  const apply = (move, scope) => update((d) => moveEvent(d, move.ev.id, move.fromDate, move, scope));

  // Dragging an event to another time or day (mouse and trackpad)
  const blockHandlers = (ev, date) => ({
    onPointerDown: (e) => {
      dragged.current = false;
      if (e.pointerType === 'touch' || e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      grab.current = { x: e.clientX, y: e.clientY, offset: e.clientY - e.currentTarget.getBoundingClientRect().top };
    },
    onPointerMove: (e) => {
      const g = grab.current;
      if (!g) return;
      if (!dragged.current && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return;
      dragged.current = true;
      const box = scroller.current;
      const edge = box.getBoundingClientRect();
      if (e.clientY > edge.bottom - 30) box.scrollTop += 12;
      if (e.clientY < edge.top + box.querySelector('.tt-head').offsetHeight + 20) box.scrollTop -= 12;

      const columns = [...box.querySelectorAll('.tt-day')];
      let index = columns.findIndex((c) => e.clientX < c.getBoundingClientRect().right);
      if (index < 0) index = 6;
      const original = span(ev);
      const length = original.to - original.from;
      const top = e.clientY - g.offset - columns[index].getBoundingClientRect().top;
      // Move in 30-minute steps, so a 10:15 start stays on the quarter hour
      const step = Math.round((top - (original.from - from) * PX) / SLOT_PX) * SLOT;
      const begin = Math.max(0, Math.min(24 * 60 - length, original.from + step));
      setMoving({ ev, fromDate: date, toDate: days[index].date, start: clock(begin), end: ev.end ? clock(begin + length) : '' });
    },
    onPointerUp: () => {
      grab.current = null;
      if (!moving) return;
      setMoving(null);
      if (moving.toDate === moving.fromDate && moving.start === ev.start) return;
      if (ev.repeat === 'weekly') setAsking(moving);
      else apply(moving);
    },
    onPointerCancel: () => { grab.current = null; setMoving(null); },
    onClick: () => { if (!dragged.current) editEvent(ev, date); },
  });

  const handlers = (date) => ({
    onPointerDown: (e) => {
      pointer.current = e.pointerType;
      if (e.pointerType === 'touch' || e.button !== 0 || e.target.closest('.block')) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const slot = slotAt(e);
      setDrag({ date, first: slot, last: slot });
    },
    onPointerMove: (e) => {
      if (drag?.date !== date) return;
      const slot = slotAt(e);
      if (slot !== drag.last) setDrag({ ...drag, last: slot });
    },
    onPointerUp: (e) => {
      if (drag?.date !== date) return;
      setDrag(null);
      create(date, drag.first, slotAt(e));
    },
    onPointerCancel: () => setDrag(null),
    // Touch screens tap instead of dragging, so swiping still scrolls
    onClick: (e) => {
      if (pointer.current !== 'touch' || e.target.closest('.block')) return;
      const slot = slotAt(e);
      create(date, slot, slot);
    },
  });

  return (
    <>
      <div className="timetable" ref={scroller}>
        <div className="tt-corner" />
        {days.map(({ date, allDay }) => (
          <div key={date} className={`tt-head ${date === today() ? 'is-today' : ''}`}>
            <span className="dow">{fmt(date, { weekday: 'short' })}</span>
            <strong>{parse(date).getDate()}</strong>
            <select className={`place ${placeOf(data, date)}`} value={placeOf(data, date)} aria-label={`Where you are on ${fmt(date)}`}
              onChange={(e) => { const place = e.target.value; update((d) => setDay(d, date, place)); }}>
              {Object.entries(PLACES).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
            {HOLIDAYS[date] && <span className="chip holiday" title={HOLIDAYS[date]}>{HOLIDAYS[date]}</span>}
            {allDay.map((ev) => (
              <button key={ev.id} className={`chip allday ${toneOf(data, ev.area)}`} title={ev.title} onClick={() => editEvent(ev, date)}>{ev.title}</button>
            ))}
            {data.tasks.filter((t) => t.due === date && !t.done).map((t) => (
              <button key={t.id} className={`chip allday ${t.kind === 'exam' ? 'exam' : 'deadline'}`} title={`${KINDS[t.kind]} due: ${t.title}`} onClick={() => editTask(t)}>{t.title}</button>
            ))}
          </div>
        ))}

        <div className="tt-times" style={{ height: slots * SLOT_PX }}>
          {[...Array(slots)].map((_, i) => (
            <span key={i} className={i % 2 ? 'half' : ''} style={{ top: i * SLOT_PX }}>{clock(from + i * SLOT)}</span>
          ))}
        </div>
        {days.map(({ date, events, timed }) => (
          <div key={date} className={`tt-day ${date === today() ? 'is-today' : ''}`} style={{ height: slots * SLOT_PX }} {...handlers(date)}>
            {timed.map(({ ev, from: a, to: b, lane, lanes }) => {
              const warnings = warningsFor(data, ev, date, events);
              const height = (b - a) * PX - 2;
              return (
                <button key={ev.id} className={`event block ${toneOf(data, ev.area)} ${height < 44 ? 'short' : ''} ${warnings.length ? 'warn' : ''} ${lanes > 1 ? 'narrow' : ''} ${moving?.ev.id === ev.id && moving.fromDate === date ? 'lifted' : ''}`}
                  style={{ top: (a - from) * PX + 1, height, left: `calc(${(lane / lanes) * 100}% + 2px)`, width: `calc(${100 / lanes}% - 4px)` }}
                  title={[ev.title, timeRange(ev), ev.location, ...extraValues(data, ev), ...warnings].filter(Boolean).join(' · ')}
                  {...blockHandlers(ev, date)}>
                  <strong>{ev.title}</strong>
                  <span className="time">{timeRange(ev)}</span>
                  {[ev.location, ...extraValues(data, ev)].filter(Boolean).map((text, i) => <span key={i} className="where">{text}</span>)}
                  {warnings.map((w) => <span key={w} className="tag">{w}</span>)}
                </button>
              );
            })}
            {drag?.date === date && (
              <div className="selection" style={{ top: Math.min(drag.first, drag.last) * SLOT_PX, height: (Math.abs(drag.last - drag.first) + 1) * SLOT_PX }}>
                {clock(from + Math.min(drag.first, drag.last) * SLOT)} – {clock(from + (Math.max(drag.first, drag.last) + 1) * SLOT)}
              </div>
            )}
            {moving?.toDate === date && (
              <div className="selection" style={{ top: (minutes(moving.start) - from) * PX, height: (span(moving).to - span(moving).from) * PX }}>
                {moving.ev.title}<br />{timeRange(moving)}
              </div>
            )}
            {date === today() && nowMin >= from && nowMin <= to && <i className="now" style={{ top: (nowMin - from) * PX }} />}
          </div>
        ))}
      </div>
      <p className="muted hint">Click or drag down on empty time to add something. Drag an event to move it.</p>
      {asking && <MoveDialog move={asking} onChoose={(scope) => { if (scope) apply(asking, scope); setAsking(null); }} />}
    </>
  );
}
