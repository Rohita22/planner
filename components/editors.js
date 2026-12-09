// The add/edit forms for events, exams and tasks
import { KINDS, PRIORITIES, fmt, today } from '@/lib/basics';
import { areaOptions, typeOptions, uid } from '@/lib/planner';

export function makeEditors(update, openForm, current) {
  const upsert = (list, existing, values) => update((d) => {
    const item = existing && d[list].find((x) => x.id === existing.id);
    if (item) Object.assign(item, values);
    else d[list].push({ id: uid(), ...values });
  });
  const drop = (list, item) => update((d) => { d[list] = d[list].filter((x) => x.id !== item.id); });

  function editEvent(ev, date, defaults) {
    const weekly = ev?.repeat === 'weekly';
    const data = current();
    const custom = data.settings.fields;
    openForm({
      title: ev ? 'Edit event' : 'New event',
      values: {
        ...(ev || { date: date || today(), ...defaults }),
        ...Object.fromEntries(custom.map((f) => [`x:${f.id}`, ev?.extra?.[f.id] || ''])),
      },
      fields: [
        { name: 'title', label: 'Title', required: true },
        { name: 'type', label: 'Type', options: typeOptions(data) },
        { name: 'area', label: 'Area', options: areaOptions(data) },
        { name: 'date', label: weekly ? 'First date of series' : 'Date', type: 'date', required: true },
        { name: 'start', label: 'Starts', type: 'time' },
        { name: 'end', label: 'Ends', type: 'time' },
        { name: 'location', label: 'Room / link' },
        { name: 'repeat', label: 'Repeats', options: { none: 'Does not repeat', weekly: 'Every week' } },
        { name: 'until', label: 'Repeat until (optional)', type: 'date' },
        ...custom.map((f) => ({ name: `x:${f.id}`, label: f.label })),
      ],
      onSave: (v) => {
        if (v.start && v.end && v.end <= v.start) return 'End time must be after start time.';
        if (v.repeat === 'weekly' && v.until && v.until < v.date) return 'Repeat-until date is before the first date.';
        const values = {};
        const extra = {};
        for (const [key, value] of Object.entries(v)) {
          if (!key.startsWith('x:')) values[key] = value;
          else if (value) extra[key.slice(2)] = value;
        }
        upsert('events', ev, { ...values, extra });
      },
      deletes: !ev ? [] : !weekly ? [{ label: 'Delete', run: () => drop('events', ev) }] : [
        {
          label: 'Skip this date',
          question: `Remove only ${fmt(date)}?`,
          run: () => update((d) => {
            const item = d.events.find((x) => x.id === ev.id);
            if (item) item.skip = [...(item.skip || []), date];
          }),
        },
        { label: 'Delete series', question: 'Delete every week of this?', run: () => drop('events', ev) },
      ],
    });
  }

  function editTask(task, defaults = {}) {
    const data = current();
    openForm({
      title: task ? 'Edit item' : 'New item',
      values: task || { priority: 'normal', ...defaults },
      fields: [
        { name: 'title', label: 'Title', required: true },
        { name: 'kind', label: 'Kind', options: KINDS },
        { name: 'area', label: 'Area', options: areaOptions(data) },
        { name: 'due', label: 'Due / exam date', type: 'date' },
        { name: 'priority', label: 'Priority', options: PRIORITIES },
        { name: 'notes', label: 'Notes', type: 'textarea' },
      ],
      onSave: (v) => {
        if (v.kind === 'exam' && !v.due) return 'An exam needs a date.';
        upsert('tasks', task, { ...v, done: task ? task.done : false });
      },
      deletes: task ? [{ label: 'Delete', run: () => drop('tasks', task) }] : [],
    });
  }

  return { editEvent, editTask };
}
