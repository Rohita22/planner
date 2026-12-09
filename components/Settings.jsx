'use client';
import { DAY_NAMES, today } from '@/lib/basics';
import { parseBackup } from '@/lib/planner';
import { supabase } from '@/lib/supabase';
import FormOptions from './FormOptions';
import { usePlanner } from './PlannerContext';
import { Card, Header, PlaceToggle } from './ui';

export default function Settings() {
  const { data, update, replace, user } = usePlanner();

  function exportData() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: `planner-backup-${today()}.json` }).click();
    URL.revokeObjectURL(url);
  }

  async function importData(e) {
    const input = e.target;
    const file = input.files[0];
    if (!file) return;
    try {
      const next = parseBackup(await file.text());
      if (confirm('Replace your whole planner with this backup?')) replace(next);
    } catch {
      alert('That file is not a planner backup.');
    }
    input.value = '';
  }

  return (
    <>
      <Header title="Settings" />
      <div className="columns even">
        <Card title="Your usual week">
          <p className="muted">Uni days include working from home. Singapore public holidays are set to Off automatically.</p>
          {[1, 2, 3, 4, 5, 6, 0].map((i) => (
            <div key={i} className="weekrow">
              <span>{DAY_NAMES[i]}</span>
              <PlaceToggle current={data.week[i]} label={`Usual ${DAY_NAMES[i]}`} onPick={(place) => update((d) => { d.week[i] = place; })} />
            </div>
          ))}
        </Card>
        <div>
          <FormOptions />
          <Card title="Your data">
            <p className="muted">
              {user ? `Synced to your account (${user.email}).` : 'Saved only in this browser until Supabase is set up.'}
            </p>
            <p className="muted">A backup holds your calendar, tasks and settings, not your notes or uploaded files.</p>
            <div className="controls">
              <button onClick={exportData}>Export backup</button>
              <label className="filebtn">Import backup
                <input type="file" accept=".json,application/json" onChange={importData} />
              </label>
              {user && <button onClick={() => supabase.auth.signOut()}>Sign out</button>}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
