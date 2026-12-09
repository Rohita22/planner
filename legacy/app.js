let data = Store.load();

// A uni day also means working from home
const PLACES = { uni: 'Uni', office: 'Work', off: 'Off' };

// Singapore public holidays, from https://www.mom.gov.sg/employment-practices/public-holidays
// "(in lieu)" is the Monday off for a holiday on a Sunday. Add each new year here when MOM publishes it.
const HOLIDAYS = {
  '2026-01-01': "New Year's Day",
  '2026-02-17': 'Chinese New Year',
  '2026-02-18': 'Chinese New Year',
  '2026-03-21': 'Hari Raya Puasa',
  '2026-04-03': 'Good Friday',
  '2026-05-01': 'Labour Day',
  '2026-05-27': 'Hari Raya Haji',
  '2026-05-31': 'Vesak Day',
  '2026-06-01': 'Vesak Day (in lieu)',
  '2026-08-09': 'National Day',
  '2026-08-10': 'National Day (in lieu)',
  '2026-11-08': 'Deepavali',
  '2026-11-09': 'Deepavali (in lieu)',
  '2026-12-25': 'Christmas Day',
  '2027-01-01': "New Year's Day",
  '2027-02-06': 'Chinese New Year',
  '2027-02-07': 'Chinese New Year',
  '2027-02-08': 'Chinese New Year (in lieu)',
  '2027-03-10': 'Hari Raya Puasa',
  '2027-03-26': 'Good Friday',
  '2027-05-01': 'Labour Day',
  '2027-05-17': 'Hari Raya Haji',
  '2027-05-20': 'Vesak Day',
  '2027-08-09': 'National Day',
  '2027-10-28': 'Deepavali',
  '2027-12-25': 'Christmas Day',
};
const AREAS = { uni: 'Uni', work: 'Work', personal: 'Personal' };
const KINDS = { task: 'Task', assignment: 'Assignment', exam: 'Exam', project: 'Project' };
const EVENT_TYPES = { class: 'Class', meeting: 'Meeting', other: 'Other' };
const PRIORITIES = { high: 'High', normal: 'Normal', low: 'Low' };
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// ---------- Dates (always local time, stored as YYYY-MM-DD) ----------
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const today = () => iso(new Date());
const mondayOf = (s) => addDays(s, -((parse(s).getDay() + 6) % 7));
const daysUntil = (s) => Math.round((parse(s) - parse(today())) / 86400000);
const fmt = (s, opts = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  parse(s).toLocaleDateString(undefined, opts);

// ---------- DOM helper (text is never treated as HTML) ----------
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el) el[key] = value;
    else el.setAttribute(key, value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const commit = () => { Store.save(data); render(); };

// ---------- Queries ----------
// Public holidays are off unless you change that day yourself
const usualPlace = (date) => (HOLIDAYS[date] ? 'off' : data.week[parse(date).getDay()]);
const placeOf = (date) => data.dayOverrides[date] ?? usualPlace(date);

function occursOn(ev, date) {
  if (ev.repeat !== 'weekly') return ev.date === date;
  return date >= ev.date && (!ev.until || date <= ev.until) &&
    parse(date).getDay() === parse(ev.date).getDay() && !(ev.skip || []).includes(date);
}

const eventsOn = (date) => data.events
  .filter((ev) => occursOn(ev, date))
  .sort((a, b) => (a.start || '').localeCompare(b.start || ''));

function warningsFor(ev, date, dayEvents) {
  const out = [];
  const clash = ev.start && ev.end && dayEvents.some((o) =>
    o !== ev && o.start && o.end && ev.start < o.end && o.start < ev.end);
  if (clash) out.push('Time clash');
  if (ev.type === 'class' && placeOf(date) === 'office') out.push('Class on a work day');
  if (HOLIDAYS[date] && ev.area !== 'personal') out.push('Public holiday');
  return out;
}

const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') ||
  Object.keys(PRIORITIES).indexOf(a.priority) - Object.keys(PRIORITIES).indexOf(b.priority);

function dueLabel(due) {
  const n = daysUntil(due);
  if (n < 0) return `${-n}d overdue`;
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  return `in ${n}d · ${fmt(due, { day: 'numeric', month: 'short' })}`;
}

// ---------- Dialog forms ----------
const dialog = document.getElementById('dialog');

function openForm(title, fields, values, onSave, extraButtons = []) {
  const inputs = {};
  const rows = fields.map((f) => {
    let input;
    if (f.type === 'select') {
      input = h('select', {}, Object.entries(f.options).map(([v, label]) => h('option', { value: v }, label)));
    } else if (f.type === 'textarea') {
      input = h('textarea', { rows: 8 });
    } else {
      input = h('input', { type: f.type || 'text' });
    }
    input.required = !!f.required;
    input.value = values[f.name] ?? (f.type === 'select' ? Object.keys(f.options)[0] : '');
    inputs[f.name] = input;
    return h('label', {}, f.label, input);
  });

  const form = h('form', {
    onsubmit: (e) => {
      e.preventDefault();
      const result = {};
      for (const [name, input] of Object.entries(inputs)) result[name] = input.value.trim();
      const error = onSave(result);
      if (error) return alert(error);
      dialog.close();
      commit();
    },
  },
    h('h2', {}, title),
    rows,
    h('div', { className: 'actions' },
      extraButtons,
      h('span', { className: 'spacer' }),
      h('button', { type: 'button', onclick: () => dialog.close() }, 'Cancel'),
      h('button', { type: 'submit', className: 'primary' }, 'Save')));

  dialog.replaceChildren(form);
  dialog.showModal();
}

function deleteButton(label, action, question = 'Delete this?') {
  return h('button', {
    type: 'button',
    className: 'danger',
    onclick: () => { if (confirm(question)) { action(); dialog.close(); commit(); } },
  }, label);
}

const remove = (list, item) => {
  const index = data[list].indexOf(item);
  if (index >= 0) data[list].splice(index, 1);
};

function upsert(list, existing, values) {
  if (existing) Object.assign(existing, values);
  else data[list].push({ id: uid(), ...values });
}

function editEvent(ev, date) {
  const buttons = [];
  if (ev && ev.repeat === 'weekly') {
    buttons.push(
      deleteButton('Skip this date', () => { ev.skip = [...(ev.skip || []), date]; }, `Remove only ${fmt(date)}?`),
      deleteButton('Delete series', () => remove('events', ev), 'Delete every week of this?'));
  } else if (ev) {
    buttons.push(deleteButton('Delete', () => remove('events', ev)));
  }
  openForm(ev ? 'Edit event' : 'New event', [
    { name: 'title', label: 'Title', required: true },
    { name: 'type', label: 'Type', type: 'select', options: EVENT_TYPES },
    { name: 'area', label: 'Area', type: 'select', options: AREAS },
    { name: 'date', label: ev && ev.repeat === 'weekly' ? 'First date of series' : 'Date', type: 'date', required: true },
    { name: 'start', label: 'Starts', type: 'time' },
    { name: 'end', label: 'Ends', type: 'time' },
    { name: 'location', label: 'Room / link' },
    { name: 'repeat', label: 'Repeats', type: 'select', options: { none: 'Does not repeat', weekly: 'Every week' } },
    { name: 'until', label: 'Repeat until (optional)', type: 'date' },
  ], ev || { date: date || today() }, (v) => {
    if (v.start && v.end && v.end <= v.start) return 'End time must be after start time.';
    if (v.repeat === 'weekly' && v.until && v.until < v.date) return 'Repeat-until date is before the first date.';
    upsert('events', ev, v);
  }, buttons);
}

function editTask(task, defaults = {}) {
  openForm(task ? 'Edit item' : 'New item', [
    { name: 'title', label: 'Title', required: true },
    { name: 'kind', label: 'Kind', type: 'select', options: KINDS },
    { name: 'area', label: 'Area', type: 'select', options: AREAS },
    { name: 'due', label: 'Due / exam date', type: 'date' },
    { name: 'priority', label: 'Priority', type: 'select', options: PRIORITIES },
    { name: 'notes', label: 'Notes', type: 'textarea' },
  ], task || { priority: 'normal', ...defaults }, (v) => {
    if (v.kind === 'exam' && !v.due) return 'An exam needs a date.';
    upsert('tasks', task, { ...v, done: task ? task.done : false });
  }, task ? [deleteButton('Delete', () => remove('tasks', task))] : []);
}

function editNote(note) {
  openForm(note ? 'Edit note' : 'New note', [
    { name: 'title', label: 'Title', required: true },
    { name: 'area', label: 'Area', type: 'select', options: AREAS },
    { name: 'body', label: 'Note', type: 'textarea' },
  ], note || {}, (v) => upsert('notes', note, { ...v, updated: today() }),
    note ? [deleteButton('Delete', () => remove('notes', note))] : []);
}

// ---------- Shared pieces ----------
// Fixed line icons (our own markup, never user text)
const ICON_PATHS = {
  today: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="4"/><path d="M8 2.5v4M16 2.5v4M3 10h18"/>',
  tasks: '<circle cx="12" cy="12" r="9.5"/><path d="m8 12.5 2.7 2.7L16.5 9.5"/>',
  notes: '<path d="M6 3h9l5 5v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  settings: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2.5"/><circle cx="8" cy="17" r="2.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  left: '<path d="m15 5-7 7 7 7"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
};

function icon(name) {
  const span = h('span', { className: 'icon', 'aria-hidden': 'true' });
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[name]}</svg>`;
  return span;
}

const empty = (text, label, action) => h('div', { className: 'empty' },
  h('p', {}, text), label && h('button', { className: 'soft', onclick: action }, label));
const tag = (text, cls = '') => h('span', { className: `tag ${cls}` }, text);

function header(title, subtitle, ...controls) {
  return h('header', {},
    h('div', {}, h('h1', {}, title), subtitle && h('p', { className: 'muted' }, subtitle)),
    h('div', { className: 'controls' }, controls));
}

const addButton = (label, action) => h('button', { className: 'primary', onclick: action }, icon('plus'), label);

function card(title, extra, ...body) {
  return h('section', { className: 'card' },
    title && h('div', { className: 'card-head' }, h('h2', {}, title), extra), body);
}

function setDay(date, place) {
  if (place === usualPlace(date)) delete data.dayOverrides[date];
  else data.dayOverrides[date] = place;
}

function placeToggle(current, label, onPick) {
  return h('div', { className: 'toggle', role: 'group', 'aria-label': label },
    Object.entries(PLACES).map(([value, name]) => h('button', {
      type: 'button',
      className: value === current ? `on ${value}` : '',
      'aria-pressed': String(value === current),
      onclick: () => { onPick(value); commit(); },
    }, name)));
}

const dayToggle = (date) => placeToggle(placeOf(date), `Where you are on ${fmt(date)}`, (place) => setDay(date, place));

// Compact version for the week columns
const placeSelect = (date) => h('select', {
  className: `place ${placeOf(date)}`,
  'aria-label': `Where you are on ${fmt(date)}`,
  onchange: (e) => { setDay(date, e.target.value); commit(); },
}, Object.entries(PLACES).map(([v, label]) => h('option', { value: v, selected: v === placeOf(date) }, label)));

const timeRange = (ev) => (ev.start ? `${ev.start}${ev.end ? ' – ' + ev.end : ''}` : 'All day');

function eventItem(ev, date, dayEvents) {
  return h('button', { className: `event ${ev.area}`, onclick: () => editEvent(ev, date) },
    h('span', { className: 'time' }, timeRange(ev)),
    h('strong', {}, ev.title),
    ev.location && h('span', { className: 'where' }, ev.location),
    warningsFor(ev, date, dayEvents).map((w) => tag(w, 'warn')));
}

function taskRow(task) {
  const days = task.due ? daysUntil(task.due) : null;
  const urgency = task.done || days === null ? '' : days < 0 ? 'late' : days <= 2 ? 'soon' : '';
  return h('div', { className: `row ${task.done ? 'done' : ''}` },
    h('input', {
      type: 'checkbox',
      checked: task.done,
      'aria-label': `Mark ${task.title} done`,
      onchange: (e) => { task.done = e.target.checked; commit(); },
    }),
    h('button', { className: 'link', onclick: () => editTask(task) },
      h('span', { className: 'title' }, task.title),
      h('span', { className: 'meta' },
        h('i', { className: `dot ${task.area}` }), AREAS[task.area],
        task.kind !== 'task' && ` · ${KINDS[task.kind]}`,
        task.priority === 'high' && !task.done && ' · High priority')),
    task.due && h('span', { className: `due ${urgency}` },
      task.done ? fmt(task.due, { day: 'numeric', month: 'short' }) : dueLabel(task.due)));
}

// ---------- Views ----------
let weekStart = mondayOf(today());
let month = today().slice(0, 7);
let calendarMode = 'week';
let taskFilter = 'all';

const weekDays = (start) => [...Array(7)].map((_, i) => addDays(start, i));

function openWeek(date) {
  weekStart = mondayOf(date);
  calendarMode = 'week';
  if (location.hash === '#calendar') render();
  else location.hash = 'calendar';
}

function weekStrip(date) {
  return h('div', { className: 'strip' }, weekDays(mondayOf(date)).map((d) => {
    const count = eventsOn(d).length;
    return h('button', {
      className: `${placeOf(d)} ${d === date ? 'is-today' : ''}`,
      onclick: () => openWeek(d),
      'aria-label': `${fmt(d)}: ${HOLIDAYS[d] || PLACES[placeOf(d)]}, ${count} events`,
    },
      h('span', { className: 'dow' }, fmt(d, { weekday: 'short' })),
      h('strong', {}, parse(d).getDate()),
      h('span', { className: 'what' }, HOLIDAYS[d] ? 'Holiday' : PLACES[placeOf(d)]),
      h('span', { className: 'dots' }, [...Array(Math.min(count, 4))].map(() => h('i', {}))));
  }));
}

function weekGrid() {
  return h('div', { className: 'week' }, weekDays(weekStart).map((date) => {
    const events = eventsOn(date);
    return h('section', { className: `day ${placeOf(date)} ${date === today() ? 'is-today' : ''}` },
      h('div', { className: 'day-head' },
        h('span', { className: 'dow' }, fmt(date, { weekday: 'short' })),
        h('strong', {}, parse(date).getDate())),
      placeSelect(date),
      HOLIDAYS[date] && h('span', { className: 'holiday' }, HOLIDAYS[date]),
      events.map((ev) => eventItem(ev, date, events)),
      data.tasks.filter((t) => t.due === date && !t.done).map((t) =>
        h('button', { className: 'deadline', onclick: () => editTask(t) },
          h('span', { className: 'time' }, `${KINDS[t.kind]} due`), h('strong', {}, t.title))),
      h('button', { className: 'add', onclick: () => editEvent(null, date), 'aria-label': `Add event on ${fmt(date)}` }, icon('plus')));
  }));
}

function monthGrid() {
  const start = mondayOf(`${month}-01`);
  const lastDay = iso(new Date(parse(`${month}-01`).getFullYear(), parse(`${month}-01`).getMonth() + 1, 0));
  const weeks = Math.round((parse(mondayOf(lastDay)) - parse(start)) / 604800000) + 1;
  const cells = [...Array(weeks * 7)].map((_, i) => addDays(start, i));
  return h('div', { className: 'month-wrap' },
    h('div', { className: 'month' },
      [1, 2, 3, 4, 5, 6, 0].map((d) => h('div', { className: 'dow' }, DAY_NAMES[d])),
      cells.map((date) => {
        const items = [
          ...data.tasks.filter((t) => t.due === date && !t.done).map((t) => ({ title: t.title, cls: t.kind === 'exam' ? 'exam' : 'deadline' })),
          ...eventsOn(date).map((ev) => ({ title: ev.title, cls: ev.area })),
        ];
        return h('button', {
          className: `cell ${placeOf(date)} ${date.startsWith(month) ? '' : 'outside'} ${date === today() ? 'is-today' : ''}`,
          'aria-label': `${fmt(date)}: ${PLACES[placeOf(date)]}, ${items.length} items`,
          onclick: () => openWeek(date),
        },
          h('span', { className: 'num' }, parse(date).getDate()),
          HOLIDAYS[date] && h('span', { className: 'chip holiday' }, HOLIDAYS[date]),
          items.slice(0, 3).map((item) => h('span', { className: `chip ${item.cls}` }, item.title)),
          items.length > 3 && h('span', { className: 'more' }, `+${items.length - 3} more`));
      })),
    h('div', { className: 'legend' }, Object.entries(PLACES).map(([key, label]) =>
      h('span', {}, h('i', { className: `swatch ${key}` }), `${label} day`))));
}

const views = {
  today: {
    label: 'Today',
    render() {
      const date = today();
      const events = eventsOn(date);
      const open = data.tasks.filter((t) => !t.done);
      const due = open.filter((t) => t.kind !== 'exam' && t.due && daysUntil(t.due) <= 7).sort(byDue);
      const exams = open.filter((t) => t.kind === 'exam' && daysUntil(t.due) >= 0).sort(byDue).slice(0, 5);
      const hour = new Date().getHours();
      const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
      const holiday = Object.keys(HOLIDAYS).sort().find((d) => d > date);
      const countdown = (cls, label, target, name) => h('div', { className: `tile ${cls}` },
        h('span', { className: 'label' }, label),
        h('strong', { className: 'number' }, daysUntil(target), h('small', {}, daysUntil(target) === 1 ? 'day' : 'days')),
        h('span', { className: 'name' }, name),
        h('span', { className: 'when' }, fmt(target)));

      return [
        h('div', { className: 'bento' },
          h('div', { className: `tile hero ${placeOf(date)}` },
            h('span', { className: 'label' }, greeting),
            h('h1', {}, fmt(date, { weekday: 'long' }), h('br'), fmt(date, { day: 'numeric', month: 'long' })),
            h('span', { className: 'name' }, HOLIDAYS[date] ||
              { uni: 'Uni day, working from home', office: 'Office day', off: 'Day off' }[placeOf(date)]),
            dayToggle(date)),
          exams.length
            ? countdown('pink', 'Next exam', exams[0].due, exams[0].title)
            : h('div', { className: 'tile pink' },
              h('span', { className: 'label' }, 'Next exam'),
              h('span', { className: 'name' }, 'Nothing scheduled'),
              h('button', { className: 'soft', onclick: () => editTask(null, { kind: 'exam', area: 'uni' }) }, 'Add an exam')),
          holiday && countdown('yellow', 'Next holiday', holiday, HOLIDAYS[holiday])),
        weekStrip(date),
        h('div', { className: 'columns' },
          card('Schedule', h('button', { className: 'soft', onclick: () => editEvent(null, date) }, 'Add event'),
            events.length
              ? h('div', { className: 'timeline' }, events.map((ev) => eventItem(ev, date, events)))
              : empty('Nothing on today. Enjoy the space.')),
          h('div', {},
            card('Due this week', h('button', { className: 'soft', onclick: () => editTask(null, { due: date }) }, 'Add task'),
              due.length ? due.map(taskRow) : empty('You are all caught up.')),
            exams.length > 0 && card('Exams', null, exams.map(taskRow)))),
      ];
    },
  },

  calendar: {
    label: 'Calendar',
    render() {
      const weekly = calendarMode === 'week';
      const move = (n) => () => {
        if (weekly) weekStart = n ? addDays(weekStart, n * 7) : mondayOf(today());
        else {
          const d = parse(`${month}-01`);
          d.setMonth(d.getMonth() + n);
          month = n ? iso(d).slice(0, 7) : today().slice(0, 7);
        }
        render();
      };
      const short = { day: 'numeric', month: 'short' };
      return [
        header(
          weekly ? `${fmt(weekStart, short)} – ${fmt(addDays(weekStart, 6), short)}` : fmt(`${month}-01`, { month: 'long', year: 'numeric' }),
          null,
          h('div', { className: 'toggle', role: 'group', 'aria-label': 'Calendar view' },
            ['week', 'month'].map((mode) => h('button', {
              className: mode === calendarMode ? 'on' : '',
              'aria-pressed': String(mode === calendarMode),
              onclick: () => { calendarMode = mode; render(); },
            }, mode === 'week' ? 'Week' : 'Month'))),
          h('div', { className: 'stepper' },
            h('button', { onclick: move(-1), 'aria-label': 'Previous' }, icon('left')),
            h('button', { onclick: move(0) }, 'Today'),
            h('button', { onclick: move(1), 'aria-label': 'Next' }, icon('right'))),
          addButton('Event', () => editEvent(null))),
        weekly ? weekGrid() : monthGrid(),
      ];
    },
  },

  tasks: {
    label: 'Tasks',
    render() {
      const list = data.tasks.filter((t) => taskFilter === 'all' || t.area === taskFilter).sort(byDue);
      const open = list.filter((t) => !t.done);
      const done = list.filter((t) => t.done);
      const big = open.filter((t) => t.kind !== 'task');
      const small = open.filter((t) => t.kind === 'task');
      const area = taskFilter === 'all' ? 'uni' : taskFilter;
      return [
        header('Tasks', `${open.length} open`,
          h('button', { onclick: () => editTask(null, { kind: 'assignment', area }) }, 'Assignment'),
          h('button', { onclick: () => editTask(null, { kind: 'exam', area }) }, 'Exam'),
          addButton('Task', () => editTask(null, { area }))),
        h('div', { className: 'filters' }, Object.entries({ all: 'All', ...AREAS }).map(([key, label]) =>
          h('button', { className: key === taskFilter ? 'on' : '', onclick: () => { taskFilter = key; render(); } }, label))),
        h('div', { className: 'columns even' },
          card('To do', null, small.length ? small.map(taskRow) : empty('All clear.')),
          card('Exams & deadlines', null, big.length ? big.map(taskRow) : empty('Nothing coming up.'))),
        done.length > 0 && card(`Done · ${done.length}`, null, done.map(taskRow)),
      ];
    },
  },

  notes: {
    label: 'Notes',
    render() {
      return [
        header('Notes', 'Lectures, meetings, ideas', addButton('Note', () => editNote(null))),
        data.notes.length
          ? h('div', { className: 'notes' }, [...data.notes].reverse().map((note) =>
            h('button', { className: `note ${note.area}`, onclick: () => editNote(note) },
              h('strong', {}, note.title),
              h('span', { className: 'body' }, note.body),
              h('span', { className: 'meta' }, AREAS[note.area], note.updated && ` · ${fmt(note.updated, { day: 'numeric', month: 'short' })}`))))
          : card(null, null, empty('No notes yet.', 'Write your first note', () => editNote(null))),
      ];
    },
  },

  settings: {
    label: 'Settings',
    render() {
      return [
        header('Settings'),
        h('div', { className: 'columns even' },
          card('Your usual week', null,
            h('p', { className: 'muted' }, 'Uni days include working from home. Singapore public holidays are set to Off automatically.'),
            [1, 2, 3, 4, 5, 6, 0].map((i) => h('div', { className: 'weekrow' },
              h('span', {}, DAY_NAMES[i]),
              placeToggle(data.week[i], `Usual ${DAY_NAMES[i]}`, (place) => { data.week[i] = place; })))),
          card('Backup', null,
            h('p', { className: 'muted' }, 'Your data is saved only in this browser. Export a backup now and then, or to move to another device.'),
            h('div', { className: 'controls' },
              h('button', { onclick: exportData }, 'Export backup'),
              h('label', { className: 'filebtn' }, 'Import backup',
                h('input', { type: 'file', accept: '.json,application/json', onchange: importData }))))),
      ];
    },
  },
};

function exportData() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  h('a', { href: url, download: `planner-backup-${today()}.json` }).click();
  URL.revokeObjectURL(url);
}

async function importData(e) {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const next = Store.parseBackup(await file.text());
    if (confirm('Replace everything in this browser with the backup?')) {
      data = next;
      commit();
    }
  } catch {
    alert('That file is not a planner backup.');
  }
  e.target.value = '';
}

// ---------- Routing ----------
function render() {
  const key = views[location.hash.slice(1)] ? location.hash.slice(1) : 'today';
  document.getElementById('nav').replaceChildren(...Object.entries(views).map(([id, v]) =>
    h('a', { href: `#${id}`, className: id === key ? 'active' : '', title: v.label }, icon(id), h('span', {}, v.label))));
  const view = document.getElementById('view');
  view.replaceChildren(...views[key].render().filter(Boolean));
  Assistant.render();
}

window.addEventListener('hashchange', render);
// Stay up to date if the planner is open in two tabs
window.addEventListener('storage', (e) => { if (e.key === Store.KEY) { data = Store.load(); dialog.close(); render(); } });
// Refresh "today" when you come back to a tab left open overnight
document.addEventListener('visibilitychange', () => { if (!document.hidden && !dialog.open) render(); });
render();
