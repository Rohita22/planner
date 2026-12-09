'use client';
import { useEffect, useRef } from 'react';

// One pop-up form for adding and editing everything
export default function FormDialog({ form, onClose }) {
  const ref = useRef(null);

  useEffect(() => {
    if (form && !ref.current.open) ref.current.showModal();
    if (!form && ref.current.open) ref.current.close();
  }, [form]);

  function submit(e) {
    e.preventDefault();
    const values = Object.fromEntries([...new FormData(e.currentTarget)].map(([k, v]) => [k, String(v).trim()]));
    const error = form.onSave(values);
    if (error) alert(error);
    else onClose();
  }

  return (
    <dialog ref={ref} onClose={onClose}>
      {form && (
        <form key={form.key} onSubmit={submit}>
          <h2>{form.title}</h2>
          {form.fields.map((f) => {
            const common = { name: f.name, required: f.required, defaultValue: form.values[f.name] ?? (f.options ? Object.keys(f.options)[0] : '') };
            return (
              <label key={f.name}>
                {f.label}
                {f.options
                  ? <select {...common}>{Object.entries(f.options).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select>
                  : f.type === 'textarea' ? <textarea {...common} rows={8} /> : <input {...common} type={f.type || 'text'} />}
              </label>
            );
          })}
          <div className="actions">
            {(form.deletes || []).map((d) => (
              <button key={d.label} type="button" className="danger"
                onClick={() => { if (confirm(d.question || 'Delete this?')) { d.run(); onClose(); } }}>{d.label}</button>
            ))}
            <span className="spacer" />
            <button type="button" onClick={onClose}>Cancel</button>
            <button type="submit" className="primary">Save</button>
          </div>
        </form>
      )}
    </dialog>
  );
}
