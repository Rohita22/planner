'use client';
// "Teach me this" inside a course folder
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { trail } from '@/lib/library';
import { lessonText, materialsIn } from '@/lib/tutor';
import { usePlanner } from './PlannerContext';
import askTutor from './askTutor';
import { sizeText } from './files';

export default function Tutor({ folder }) {
  const { library } = usePlanner();
  const router = useRouter();
  const [topic, setTopic] = useState('');
  const [left, setLeft] = useState(() => new Set()); // materials you unticked
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const materials = materialsIn(library.items, folder.id);
  const chosen = materials.filter((m) => m.mime && !left.has(m.id));
  const total = chosen.reduce((sum, m) => sum + m.size, 0);
  const toggle = (id) => setLeft((old) => {
    const next = new Set(old);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  async function teach(e) {
    e.preventDefault();
    if (busy || !topic.trim()) return;
    setBusy(true);
    setProblem('');
    try {
      const course = trail(library.items.folders, folder.id).map((f) => f.name).join(' / ');
      const { lesson, skipped, model } = await askTutor(library, chosen, { topic, course, folderId: folder.id });
      const page = await library.addPage(folder.id, {
        title: lesson.title || topic,
        content: {
          kind: 'lesson', topic: topic.trim(), lesson, model, text: lessonText(lesson), files: [], skipped,
          used: chosen.map((m) => m.id), asked: {},
        },
      });
      // Don't pull you back if you have moved on while waiting
      if (window.location.search.includes(folder.id)) router.push(`/notes?page=${page.id}`);
    } catch (err) {
      setProblem(err.message);
    }
    setBusy(false);
  }

  return (
    <section className="tutor">
      <h2>✦ Learn something from this course</h2>
      <form onSubmit={teach}>
        <input value={topic} maxLength={300} onChange={(e) => setTopic(e.target.value)} placeholder="Topic, e.g. Backpropagation" aria-label="Topic to learn" />
        <button type="submit" className="primary" disabled={busy || !topic.trim()}>{busy ? 'Building…' : 'Teach me'}</button>
      </form>
      {busy && <p role="status">Reading {chosen.length ? `${chosen.length} material${chosen.length === 1 ? '' : 's'}` : 'the topic'} and drawing your mind map. This can take a minute or two.</p>}
      {problem && <p className="error" role="alert">{problem}</p>}
      {materials.length ? (
        <details>
          <summary>Using {chosen.length} of {materials.length} materials in this folder{total > 40 * 1048576 && ' (over 40 MB: some will be left out)'}</summary>
          <ul>
            {materials.map((m) => (
              <li key={m.id}>
                <label>
                  <input type="checkbox" disabled={!m.mime} checked={!!m.mime && !left.has(m.id)} onChange={() => toggle(m.id)} />
                  <span>{m.name}</span>
                  <small>{m.mime ? sizeText(m.size) : 'cannot be read'}</small>
                </label>
              </li>
            ))}
          </ul>
        </details>
      ) : <p>No materials here yet, so it will teach from the topic name. Upload slides or notes to match your course.</p>}
    </section>
  );
}
