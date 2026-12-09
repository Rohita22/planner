// Questions about the planner data. No React and no storage in here.
import { AREAS, EVENT_TYPES, HOLIDAYS, PRIORITIES, addDays, daysUntil, fmt, parse } from './basics';

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const emptyData = () => ({
  week: ['off', 'uni', 'uni', 'office', 'office', 'office', 'off'], // 0 = Sunday
  dayOverrides: {},
  events: [],
  tasks: [],
  notes: [],
  habits: [], // unused now; kept so older data is not thrown away
  settings: { types: [], areas: [], fields: [] }, // your additions to the event form
  progress: {}, // how far you are through each lesson
});

// Fill in anything missing so old or partial backups still load
export function normalise(raw) {
  const base = emptyData();
  if (!raw || typeof raw !== 'object') return base;
  for (const key of Object.keys(base)) {
    const value = raw[key];
    if (Array.isArray(base[key])) {
      if (Array.isArray(value)) base[key] = value.filter((v) => v !== null && v !== undefined);
    } else if (value && typeof value === 'object') {
      base[key] = value;
    }
  }
  const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x?.id === 'string' && typeof x?.label === 'string') : []);
  base.settings = { types: list(base.settings.types), areas: list(base.settings.areas), fields: list(base.settings.fields) };
  if (base.week.length !== 7) base.week = emptyData().week;
  // Earlier versions also had 'remote' (now part of a uni day) and blank (now 'off')
  const place = (p) => ({ uni: 'uni', remote: 'uni', office: 'office' }[p] || 'off');
  base.week = base.week.map(place);
  base.dayOverrides = Object.fromEntries(Object.entries(base.dayOverrides).map(([d, p]) => [d, place(p)]));
  return base;
}

export function parseBackup(text) {
  const raw = JSON.parse(text);
  if (!raw || !Array.isArray(raw.events) || !Array.isArray(raw.tasks)) throw new Error('Not a planner backup');
  return normalise(raw);
}

// The built-in choices plus your own, as { id: label }
const withCustom = (builtIn, custom) => ({ ...builtIn, ...Object.fromEntries(custom.map((c) => [c.id, c.label])) });
export const typeOptions = (data) => withCustom(EVENT_TYPES, data.settings.types);
export const areaOptions = (data) => withCustom(AREAS, data.settings.areas);

// The colour of an area: the built-in ones have their own, yours take turns
export const TONES = ['plum', 'teal', 'amber', 'slate'];
export function toneOf(data, area) {
  if (Object.hasOwn(AREAS, area)) return area;
  const color = data.settings.areas.find((a) => a.id === area)?.color;
  return TONES.includes(color) ? color : 'personal';
}

// What was typed into your extra fields for one event
export const extraValues = (data, ev) => data.settings.fields.map((f) => ev.extra?.[f.id]).filter(Boolean);

// Public holidays are off unless you change that day yourself
export const usualPlace = (data, date) => (HOLIDAYS[date] ? 'off' : data.week[parse(date).getDay()]);
export const placeOf = (data, date) => data.dayOverrides[date] ?? usualPlace(data, date);

export function setDay(data, date, place) {
  if (place === usualPlace(data, date)) delete data.dayOverrides[date];
  else data.dayOverrides[date] = place;
}

export function occursOn(ev, date) {
  if (ev.repeat !== 'weekly') return ev.date === date;
  return date >= ev.date && (!ev.until || date <= ev.until) &&
    parse(date).getDay() === parse(ev.date).getDay() && !(ev.skip || []).includes(date);
}

// Move what happens on `fromDate` to another day or time. For a weekly event,
// scope 'one' changes only that date and 'all' changes the whole series.
export function moveEvent(data, id, fromDate, { toDate, start, end }, scope) {
  const ev = data.events.find((e) => e.id === id);
  if (!ev) return;
  if (ev.repeat !== 'weekly') {
    Object.assign(ev, { date: toDate, start, end });
  } else if (scope === 'all') {
    const shift = Math.round((parse(toDate) - parse(fromDate)) / 86400000);
    Object.assign(ev, { date: addDays(ev.date, shift), start, end });
    if (ev.until) ev.until = addDays(ev.until, shift);
    if (ev.skip) ev.skip = ev.skip.map((d) => addDays(d, shift));
  } else {
    ev.skip = [...(ev.skip || []), fromDate];
    const { skip, ...rest } = ev;
    data.events.push({ ...rest, id: uid(), date: toDate, start, end, repeat: 'none', until: '' });
  }
}

export const eventsOn = (data, date) => data.events
  .filter((ev) => occursOn(ev, date))
  .sort((a, b) => (a.start || '').localeCompare(b.start || ''));

export function warningsFor(data, ev, date, dayEvents) {
  const out = [];
  const clash = ev.start && ev.end && dayEvents.some((o) =>
    o.id !== ev.id && o.start && o.end && ev.start < o.end && o.start < ev.end);
  if (clash) out.push('Time clash');
  if (ev.type === 'class' && placeOf(data, date) === 'office') out.push('Class on a work day');
  if (HOLIDAYS[date] && (ev.area === 'uni' || ev.area === 'work')) out.push('Public holiday');
  return out;
}

export const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') ||
  Object.keys(PRIORITIES).indexOf(a.priority) - Object.keys(PRIORITIES).indexOf(b.priority);

export function dueLabel(due) {
  const n = daysUntil(due);
  if (n < 0) return `${-n}d overdue`;
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  return `in ${n}d · ${fmt(due, { day: 'numeric', month: 'short' })}`;
}

export const timeRange = (ev) => (ev.start ? `${ev.start}${ev.end ? ' – ' + ev.end : ''}` : 'All day');

// Your own place in a lesson (a shared lesson is read by each person separately)
export const lessonProgress = (data, page) => data.progress[page.id] || { done: page.content.done || [], quiz: page.content.quiz || {} };
