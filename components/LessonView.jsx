'use client';
// A saved lesson: the mind map, and the teaching for whichever part you pick
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { accessTo, trail } from '@/lib/library';
import { lessonProgress } from '@/lib/planner';
import { lessonText, materialsIn, steps } from '@/lib/tutor';
import Markdown from './Markdown';
import MindMap from './MindMap';
import { usePlanner } from './PlannerContext';
import askTutor from './askTutor';
import { Crumbs, editItem } from './files';
import { Header } from './ui';

export default function LessonView({ page }) {
  const { library, openForm, data, update, isOwner } = usePlanner();
  const router = useRouter();
  const content = page.content;
  const [selected, setSelected] = useState('root');
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const latest = useRef(content);
  const chain = useRef(Promise.resolve());
  const reading = useRef(null);
  latest.current = content;
  const access = accessTo(library.items, library.me, page, page.folder_id);
  const canWrite = access !== 'view';
  const useAI = access !== 'owner' || isOwner;
  const [unsaved, setUnsaved] = useState({}); // answers for someone who can only view
  const { done, quiz } = lessonProgress(data, page);
  // Reading progress and quiz answers are yours, even on a shared lesson
  const mark = (part) => update((d) => { d.progress[page.id] = { ...lessonProgress(d, page), ...part }; });

  const list = steps(content.lesson);
  const at = Math.max(0, list.findIndex((s) => s.key === selected));
  const step = list[at];
  const course = trail(library.items.folders, page.folder_id).map((f) => f.name).join(' / ');
  // The same materials the lesson was built from, as far as they still exist
  const materials = () => materialsIn(library.items, page.folder_id).filter((m) => m.mime && content.used?.includes(m.id));

  function save(part, title) {
    latest.current = { ...latest.current, ...part };
    const next = latest.current;
    chain.current = chain.current
      .then(() => library.savePage(page.id, { content: next, ...(title && { title }) }))
      .catch(() => setProblem('Not saved. Check your connection.'));
  }

  // Added to the saved lesson in one step, so two people asking at once keep both
  function share(key, turn) {
    chain.current = chain.current.then(async () => {
      await library.addQuestion(page.id, key, turn);
    }).catch(() => setProblem('Not saved. Check your connection.'));
    return chain.current;
  }

  // Moving on marks the part you were reading as done
  function go(key, scroll) {
    if (key !== step.key && !done.includes(step.key)) mark({ done: [...done, step.key] });
    setSelected(key);
    setQuestion('');
    setProblem('');
    if (scroll) reading.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  async function ask(e) {
    e.preventDefault();
    const q = question.trim();
    if (!q || busy) return;
    const key = step.key;
    setBusy('ask');
    setProblem('');
    try {
      const earlier = [...(latest.current.asked[key] || []), ...(unsaved[key] || [])];
      const { answer } = await askTutor(library, materials(), { topic: content.topic, course, folderId: page.folder_id, question: q, earlier, context: `${step.title}\n${step.lesson}` });
      if (canWrite) await share(key, { q, a: answer });
      else setUnsaved((u) => ({ ...u, [key]: [...(u[key] || []), { q, a: answer }] }));
      setQuestion('');
    } catch (err) {
      setProblem(err.message);
    }
    setBusy('');
  }

  async function rebuild() {
    if (!confirm('Build this lesson again from the materials in this folder now? Your questions and quiz answers here are replaced.')) return;
    setBusy('rebuild');
    setProblem('');
    try {
      const chosen = materialsIn(library.items, page.folder_id).filter((m) => m.mime);
      const { lesson, skipped } = await askTutor(library, chosen, { topic: content.topic, course, folderId: page.folder_id });
      setSelected('root');
      mark({ done: [], quiz: {} });
      save({ lesson, skipped, used: chosen.map((m) => m.id), text: lessonText(lesson), asked: {} }, lesson.title);
    } catch (err) {
      setProblem(err.message);
    }
    setBusy('');
  }

  const back = page.folder_id ? `/notes?folder=${page.folder_id}` : '/notes';
  const options = () => editItem({
    library, openForm, table: 'pages', item: page, what: 'lesson',
    onDelete: () => {
      router.push(back);
      library.deleteItem('pages', page).catch((e) => alert(`Could not delete: ${e.message}`));
    },
  });

  const check = step.check?.options?.length ? step.check : null;
  const chosen = quiz[step.key];

  return (
    <div className="workspace lesson">
      <Crumbs path={trail(library.items.folders, page.folder_id)} current={page.title} />
      <Header title={page.title} subtitle={content.lesson.coverage}>
        {canWrite && useAI && <button onClick={rebuild} disabled={!!busy}>{busy === 'rebuild' ? 'Rebuilding…' : 'Rebuild'}</button>}
        {canWrite && <button onClick={options}>Rename / delete</button>}
      </Header>
      {content.skipped?.length > 0 && <p className="uploading">Left out: {content.skipped.join(', ')}</p>}
      <MindMap steps={list} selected={step.key} done={done} onSelect={(key) => go(key, true)} />

      <article className="sheet teaching" ref={reading}>
        <p className="muted">{step.trail.join(' › ') || 'Start here'}</p>
        <h2>{step.key === 'root' ? 'The big picture' : step.title}</h2>
        {step.source && <span className={`source ${step.source}`}>{step.source === 'materials' ? 'From your materials' : 'General knowledge: check it against your course'}</span>}
        <Markdown>{step.lesson}</Markdown>

        {check && (
          <div className="check">
            <strong>Quick check</strong>
            <Markdown>{check.question}</Markdown>
            {check.options.map((option, i) => (
              <button key={i} className={chosen === undefined ? '' : i === check.answer ? 'right' : i === chosen ? 'wrong' : ''}
                onClick={() => mark({ quiz: { ...quiz, [step.key]: i } })}><Markdown>{option}</Markdown></button>
            ))}
            {chosen !== undefined && <Markdown>{`${chosen === check.answer ? '**Correct.**' : '**Not quite.**'} ${check.why}`}</Markdown>}
          </div>
        )}

        {[...(content.asked[step.key] || []), ...(unsaved[step.key] || [])].map((turn, i) => (
          <div key={i} className="turn">
            <p className="asked">{turn.q}</p>
            <Markdown>{turn.a}</Markdown>
          </div>
        ))}
        {problem && <p className="error" role="alert">{problem}</p>}
        {useAI && <form className="askbox" onSubmit={ask}>
          <input value={question} maxLength={2000} onChange={(e) => setQuestion(e.target.value)} placeholder="Confused? Ask about this part" aria-label="Ask about this part" />
          <button type="submit" disabled={!!busy || !question.trim()}>{busy === 'ask' ? 'Thinking…' : 'Ask'}</button>
        </form>}

        <div className="pager">
          <button onClick={() => go(list[at - 1].key)} disabled={at === 0}>← Back</button>
          <span className="muted">{at + 1} of {list.length}</span>
          <button className="primary" onClick={() => go(list[at + 1].key)} disabled={at === list.length - 1}>Next →</button>
        </div>
      </article>
    </div>
  );
}
