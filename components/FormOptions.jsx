'use client';
// Settings for the Add event form: your own types, areas and extra fields
import { AREAS, EVENT_TYPES } from '@/lib/basics';
import { TONES, toneOf, uid } from '@/lib/planner';
import { usePlanner } from './PlannerContext';
import { Card } from './ui';

function List({ title, builtIn, items, placeholder, dot, onAdd, onRemove }) {
  function submit(e) {
    e.preventDefault();
    const input = e.currentTarget.elements.label;
    const label = input.value.trim();
    const taken = [...Object.values(builtIn), ...items.map((i) => i.label)].some((l) => l.toLowerCase() === label.toLowerCase());
    if (!label) return;
    if (taken) { alert(`"${label}" is already there.`); return; }
    onAdd(label);
    input.value = '';
  }
  return (
    <div className="options">
      <h3>{title}</h3>
      <div className="tags">
        {Object.entries(builtIn).map(([id, label]) => <span key={id} className="option fixed">{dot && <i className={`dot ${dot(id)}`} />}{label}</span>)}
        {items.map((item) => (
          <span key={item.id} className="option">
            {dot && <i className={`dot ${dot(item.id)}`} />}{item.label}
            <button type="button" aria-label={`Remove ${item.label}`} onClick={() => onRemove(item)}>✕</button>
          </span>
        ))}
      </div>
      <form onSubmit={submit}>
        <input name="label" maxLength={30} placeholder={placeholder} aria-label={`New ${title.toLowerCase()} entry`} />
        <button type="submit" className="soft">Add</button>
      </form>
    </div>
  );
}

export default function FormOptions() {
  const { data, update } = usePlanner();
  const { types, areas, fields } = data.settings;

  const add = (key, item) => update((d) => { d.settings[key].push({ id: `c-${uid()}`, ...item }); });
  const drop = (d, key, id) => { d.settings[key] = d.settings[key].filter((x) => x.id !== id); };

  function removeType(item) {
    const used = data.events.filter((e) => e.type === item.id).length;
    if (used && !confirm(`${used} event(s) use "${item.label}". They will become "Other". Remove it?`)) return;
    update((d) => {
      d.events.forEach((e) => { if (e.type === item.id) e.type = 'other'; });
      drop(d, 'types', item.id);
    });
  }

  function removeArea(item) {
    const everything = [...data.events, ...data.tasks, ...data.notes];
    const used = everything.filter((x) => x.area === item.id).length;
    if (used && !confirm(`${used} item(s) are in "${item.label}". They will move to "Personal". Remove it?`)) return;
    update((d) => {
      [...d.events, ...d.tasks, ...d.notes].forEach((x) => { if (x.area === item.id) x.area = 'personal'; });
      drop(d, 'areas', item.id);
    });
  }

  function removeField(item) {
    const used = data.events.filter((e) => e.extra?.[item.id]).length;
    if (used && !confirm(`"${item.label}" is filled in on ${used} event(s). Removing the field deletes what you typed. Remove it?`)) return;
    update((d) => {
      d.events.forEach((e) => { if (e.extra) delete e.extra[item.id]; });
      drop(d, 'fields', item.id);
    });
  }

  return (
    <Card title="Add event form">
      <p className="muted">Make the form fit your life. Areas are also used for tasks.</p>
      <List title="Types" builtIn={EVENT_TYPES} items={types} placeholder="e.g. Tutorial"
        onAdd={(label) => add('types', { label })} onRemove={removeType} />
      <List title="Areas" builtIn={AREAS} items={areas} placeholder="e.g. CCA" dot={(id) => toneOf(data, id)}
        onAdd={(label) => add('areas', { label, color: TONES[areas.length % TONES.length] })} onRemove={removeArea} />
      <List title="Extra fields" builtIn={{}} items={fields} placeholder="e.g. Professor"
        onAdd={(label) => add('fields', { label })} onRemove={removeField} />
    </Card>
  );
}
