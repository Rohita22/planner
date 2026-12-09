'use client';
import { useEffect, useRef, useState } from 'react';
import { SYSTEM, applyActions, context, deletionNames, retrySeconds } from '@/lib/assistant';
import { supabase } from '@/lib/supabase';
import { usePlanner } from './PlannerContext';

const MAX_IMAGES = 3;
const SUGGESTIONS = ['What does my week look like?', 'I have a team meeting tomorrow at 10', 'What is due soon?'];

async function ask(body) {
  const send = async () => {
    const token = supabase && (await supabase.auth.getSession()).data.session?.access_token;
    return fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body,
    });
  };
  let res = await send();
  let json = await res.json().catch(() => ({}));
  // Groq's free tier has a per-minute limit: wait as long as it asks, then try once more
  if (res.status === 429 && retrySeconds(json.error) <= 30) {
    await new Promise((resolve) => setTimeout(resolve, (retrySeconds(json.error) + 1) * 1000));
    res = await send();
    json = await res.json().catch(() => ({}));
  }
  if (res.status === 429) throw new Error("Groq's free limit is used up for the moment. Wait a minute and press Send again.");
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
  return json.content;
}

// Screenshots are shrunk before sending
async function shrink(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // transparent areas would turn black in JPEG
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.8);
}

export default function Assistant() {
  const { latest, replace, library } = usePlanner();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [attached, setAttached] = useState([]);
  const [busy, setBusy] = useState(false);
  const pending = useRef([]); // screenshots kept while the model asks a follow-up
  const log = useRef(null);
  const input = useRef(null);

  async function addFiles(files) {
    const images = [...files].filter((f) => f.type.startsWith('image/'));
    if (attached.length + images.length > MAX_IMAGES) alert(`Up to ${MAX_IMAGES} screenshots at a time.`);
    for (const file of images.slice(0, MAX_IMAGES - attached.length)) {
      try {
        const url = await shrink(file);
        setAttached((a) => [...a, url].slice(0, MAX_IMAGES));
      } catch {
        alert(`Could not read ${file.name}. Try a PNG or JPG screenshot.`);
      }
    }
  }

  useEffect(() => {
    document.body.classList.toggle('with-panel', open);
    if (!open) return undefined;
    input.current.focus();
    const dialogOpen = () => document.querySelector('dialog[open]');
    const paste = (e) => {
      if (!dialogOpen() && e.clipboardData?.files.length) { e.preventDefault(); addFiles(e.clipboardData.files); }
    };
    const escape = (e) => { if (e.key === 'Escape' && !dialogOpen()) setOpen(false); };
    document.addEventListener('paste', paste);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('paste', paste);
      document.removeEventListener('keydown', escape);
    };
  }, [open, attached.length]);

  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [messages, busy, open]);

  // The planner and the notes workspace as one thing
  const combined = () => ({ ...latest.current, ...library.view() });

  async function send(text = draft) {
    const message = text.trim();
    if (busy || (!message && !attached.length)) return;
    const sentImages = attached;
    const images = sentImages.length ? sentImages : pending.current;
    const history = messages.filter((m) => !m.failed).slice(-6).map((m) => ({
      role: m.role,
      content: m.role === 'assistant' ? JSON.stringify({ reply: m.text, done: m.changes }) : m.text || '(screenshot)',
    }));
    const question = message || 'Add what is in the screenshot to my planner.';
    const mine = { id: crypto.randomUUID(), role: 'user', text: message, images: sentImages };
    setMessages((m) => [...m, mine]);
    setDraft('');
    setAttached([]);
    setBusy(true);

    try {
      await library.load();
      const content = await ask(JSON.stringify({
        messages: [
          { role: 'system', content: `${SYSTEM}\n\n${context(combined())}` },
          ...history,
          {
            role: 'user',
            content: images.length
              ? [{ type: 'text', text: question }, ...images.map((url) => ({ type: 'image_url', image_url: { url } }))]
              : question,
          },
        ],
      }));
      const result = JSON.parse(content);
      const actions = Array.isArray(result.actions) ? result.actions : [];
      pending.current = actions.length ? [] : images;

      const before = combined();
      const names = deletionNames(before, actions);
      const allowed = !names.length || confirm(`The assistant wants to delete:\n\n${names.join('\n')}\n\nAllow it?`);
      const planner = latest.current;
      const folderIds = library.folderIds();
      const outcome = applyActions(before, actions, allowed);
      let undoState = null;
      if (outcome.changed) {
        const { notes, folders, newFolders, ...rest } = outcome.data;
        replace({ ...rest, notes: planner.notes });
        await library.applyNotes(before.notes, notes, newFolders);
        undoState = { planner, folderIds, notes: before.notes, after: JSON.stringify(combined()) };
      }
      setMessages((m) => [...m, {
        id: crypto.randomUUID(),
        role: 'assistant',
        text: String(result.reply || 'Done.'),
        changes: outcome.changes,
        undo: undoState,
      }]);
    } catch (e) {
      // Put the message back so it can be retried
      setDraft((d) => d || message);
      setAttached((a) => (a.length ? a : sentImages));
      setMessages((m) => [
        ...m.map((x) => (x.id === mine.id ? { ...x, failed: true } : x)),
        { id: crypto.randomUUID(), role: 'assistant', failed: true, text: e instanceof SyntaxError ? 'The reply was garbled. Please try again.' : e.message },
      ]);
    }
    setBusy(false);
  }

  async function undo(message) {
    // Only safe if nothing else has been edited since
    if (JSON.stringify(combined()) !== message.undo.after) {
      alert('Your planner has changed since then, so this can no longer be undone.');
      return;
    }
    setMessages((all) => all.map((m) => (m.id === message.id ? { ...m, undo: null, changes: [...m.changes, 'Undone'] } : m)));
    const notes = library.view().notes;
    replace(message.undo.planner);
    try {
      await library.applyNotes(notes, message.undo.notes);
      await library.removeNewFolders(message.undo.folderIds);
    } catch (e) {
      alert(`Could not undo the note changes: ${e.message}`);
    }
  }

  if (!open) {
    return <button className="fab primary" onClick={() => setOpen(true)}><span aria-hidden="true">✦</span> Ask AI</button>;
  }

  return (
    <aside className="panel" aria-label="Assistant">
      <div className="panel-head">
        <strong>Assistant</strong>
        <button onClick={() => setOpen(false)} aria-label="Close assistant">✕</button>
      </div>
      <div className="chat" ref={log}>
        {messages.length === 0 && (
          <>
            <div className="bubble">Paste a screenshot of your timetable or an email, or tell me what to change.</div>
            <div className="suggestions">{SUGGESTIONS.map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}</div>
          </>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`bubble ${m.role} ${m.role === 'assistant' && m.failed ? 'failed' : ''}`}>
            {m.images?.map((src, i) => <img key={i} src={src} alt="Attached screenshot" />)}
            {m.text && <div>{m.text}</div>}
            {m.changes?.length > 0 && <ul>{m.changes.map((c, i) => <li key={i}>{c}</li>)}</ul>}
            {m.undo && <button className="soft" onClick={() => undo(m)}>Undo</button>}
          </div>
        ))}
        {busy && <div className="bubble muted">Thinking…</div>}
      </div>
      <div className="composer" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files); }}>
        {attached.length > 0 && (
          <div className="thumbs">
            {attached.map((src, i) => (
              <button key={i} aria-label="Remove screenshot" onClick={() => setAttached(attached.filter((_, j) => j !== i))}>
                <img src={src} alt="" />✕
              </button>
            ))}
          </div>
        )}
        <textarea ref={input} rows={2} value={draft} placeholder="Message, or paste a screenshot (⌘V)" aria-label="Message the assistant"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
        <div className="controls">
          <label className="filebtn">Add screenshot
            <input type="file" accept="image/*" multiple onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
          </label>
          <span className="spacer" />
          <button className="primary" disabled={busy} onClick={() => send()}>Send</button>
        </div>
      </div>
    </aside>
  );
}
