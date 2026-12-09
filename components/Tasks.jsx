'use client';
import { useState } from 'react';
import { areaOptions, byDue } from '@/lib/planner';
import { usePlanner } from './PlannerContext';
import { AddButton, Card, Empty, Header, TaskRow } from './ui';

export default function Tasks() {
  const { data, editTask } = usePlanner();
  const [filter, setFilter] = useState('all');
  const list = data.tasks.filter((t) => filter === 'all' || t.area === filter).sort(byDue);
  const open = list.filter((t) => !t.done);
  const done = list.filter((t) => t.done);
  const area = filter === 'all' ? 'uni' : filter;
  const rows = (items, none) => (items.length ? items.map((t) => <TaskRow key={t.id} task={t} />) : <Empty text={none} />);

  return (
    <>
      <Header title="Tasks" subtitle={`${open.length} open`}>
        <button onClick={() => editTask(null, { kind: 'assignment', area })}>Assignment</button>
        <button onClick={() => editTask(null, { kind: 'exam', area })}>Exam</button>
        <AddButton label="Task" onClick={() => editTask(null, { area })} />
      </Header>
      <div className="filters">
        {Object.entries({ all: 'All', ...areaOptions(data) }).map(([key, label]) => (
          <button key={key} className={key === filter ? 'on' : ''} onClick={() => setFilter(key)}>{label}</button>
        ))}
      </div>
      <div className="columns even">
        <Card title="To do">{rows(open.filter((t) => t.kind === 'task'), 'All clear.')}</Card>
        <Card title="Exams & deadlines">{rows(open.filter((t) => t.kind !== 'task'), 'Nothing coming up.')}</Card>
      </div>
      {done.length > 0 && <Card title={`Done · ${done.length}`}>{rows(done, '')}</Card>}
    </>
  );
}
