'use client';
// One note page: formatted writing, checklists, pictures, handwriting and attachments.
// Everyone who can open it types into the same document.
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { accessTo, shortName, trail } from '@/lib/library';
import { openSession } from '@/lib/session';
import { usePlanner } from './PlannerContext';
import { Crumbs, FileCard, UploadButton, Viewer, editItem, isImage, useUploads } from './files';
import { noteExtensions, noteSchema } from './noteExtensions';
import { NoteContext } from './noteNodes';

const COLOURS = ['#5443e8', '#d9531e', '#0b8a63', '#0a78b5', '#a21caf', '#c9215f'];
const colourFor = (name) => COLOURS[[...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % COLOURS.length];

function Toolbar({ editor, onPictures, onSketch }) {
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      h1: e.isActive('heading', { level: 1 }), h2: e.isActive('heading', { level: 2 }),
      bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), highlight: e.isActive('highlight'),
      bulletList: e.isActive('bulletList'), orderedList: e.isActive('orderedList'), taskList: e.isActive('taskList'),
    }),
  });
  const run = (action) => action(editor.chain().focus()).run();
  const button = (key, label, action, title) => (
    <button type="button" className={active[key] ? 'on' : ''} aria-pressed={!!active[key]} title={title} aria-label={title}
      onMouseDown={(e) => e.preventDefault()} onClick={() => run(action)}>{label}</button>
  );

  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting">
      {button('h1', 'H1', (c) => c.toggleHeading({ level: 1 }), 'Heading')}
      {button('h2', 'H2', (c) => c.toggleHeading({ level: 2 }), 'Subheading')}
      <i />
      {button('bold', <b>B</b>, (c) => c.toggleBold(), 'Bold')}
      {button('italic', <em>I</em>, (c) => c.toggleItalic(), 'Italic')}
      {button('underline', <u>U</u>, (c) => c.toggleUnderline(), 'Underline')}
      {button('highlight', <mark>A</mark>, (c) => c.toggleHighlight(), 'Highlight')}
      <i />
      {button('bulletList', '• List', (c) => c.toggleBulletList(), 'Bulleted list')}
      {button('orderedList', '1. List', (c) => c.toggleOrderedList(), 'Numbered list')}
      {button('taskList', '☑ Checklist', (c) => c.toggleTaskList(), 'Checklist')}
      <i />
      <label className="filebtn">Picture
        <input type="file" accept="image/*" multiple onChange={(e) => { onPictures([...e.target.files]); e.target.value = ''; }} />
      </label>
      <button type="button" className="write" onClick={onSketch}>✎ Handwriting</button>
    </div>
  );
}

// Opens the shared document, then shows the editor
export default function NoteEditor({ page }) {
  const { library, user } = usePlanner();
  const [session, setSession] = useState(null);
  const [state, setState] = useState('Saved');
  const [problem, setProblem] = useState('');
  const canWrite = accessTo(library.items, library.me, page, page.folder_id) !== 'view';

  useEffect(() => {
    let open = null;
    let left = false;
    setSession(null);
    // Waiting a tick means a screen that is left at once never joins the channel
    const start = setTimeout(() => {
      openSession({ pageId: page.id, library, schema: noteSchema(), canWrite, onStatus: setState })
        .then((s) => { if (left) s.close(); else { open = s; setSession(s); } })
        .catch((e) => { if (!left) setProblem(e.message); });
    }, 0);
    return () => { left = true; clearTimeout(start); open?.close(); };
  }, [page.id, canWrite]);

  // Changes saved elsewhere (the assistant, another device) are merged in
  useEffect(() => { session?.merge(page.content?.ydoc); }, [session, page.content?.ydoc]);

  if (problem) return <p className="splash">{problem}</p>;
  if (!session) return <p className="splash">Opening note…</p>;
  const name = shortName(user?.email) || 'You';
  return <Editor page={page} session={session} canWrite={canWrite} state={state} me={{ name, color: colourFor(name) }} />;
}

// A value held in the shared document
function useShared(map, read) {
  const [value, setValue] = useState(() => read(map));
  useEffect(() => {
    const update = () => setValue(read(map));
    update();
    map.observe(update);
    return () => map.unobserve(update);
  }, [map]);
  return value;
}

function Editor({ page, session, canWrite, state, me }) {
  const { library, openForm } = usePlanner();
  const router = useRouter();
  const meta = session.ydoc.getMap('meta');
  const shared = session.ydoc.getMap('files');
  const title = useShared(meta, (m) => m.get('title') || 'Untitled');
  const files = useShared(shared, (m) => [...m.values()]);
  const [viewing, setViewing] = useState(null);
  const [over, setOver] = useState(false);
  const [others, setOthers] = useState([]);
  const insert = useRef(null);
  const fresh = useRef(new Set()); // sketches you just added open ready to write

  const editor = useEditor({
    immediatelyRender: false,
    editable: canWrite,
    extensions: [
      ...noteExtensions({ live: true }),
      Collaboration.configure({ document: session.ydoc }),
      ...(session.live && canWrite ? [CollaborationCaret.configure({ provider: { awareness: session.awareness }, user: me })] : []),
    ],
    editorProps: {
      attributes: { 'aria-label': 'Note text' },
      handlePaste: (_view, e) => canWrite && !!e.clipboardData?.files.length && (insert.current([...e.clipboardData.files]), true),
      handleDrop: (_view, e) => canWrite && !!e.dataTransfer?.files.length && (e.preventDefault(), e.stopPropagation(), setOver(false), insert.current([...e.dataTransfer.files]), true),
    },
  });

  // Who else has this note open
  useEffect(() => {
    const read = () => setOthers([...session.awareness.getStates()].filter(([id, s]) => id !== session.ydoc.clientID && s.user).map(([id, s]) => ({ id, ...s.user })));
    read();
    session.awareness.on('change', read);
    return () => session.awareness.off('change', read);
  }, [session]);

  useEffect(() => {
    const warn = (e) => { if (session.dirty()) e.preventDefault(); };
    const hide = () => { if (document.hidden) session.save(); };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [session]);

  // The file is saved to the note straight away, so others are allowed to open it
  const store = async (file, inline) => {
    const stored = { ...await library.store(file), ...(inline && { inline: true }) };
    shared.set(stored.id, stored);
    await session.save();
    return stored;
  };

  // Upload button: files are listed under the note
  const { upload, status } = useUploads((file) => store(file, false));
  // Picture button, paste and drop: pictures go into the text, anything else is listed under it
  const { upload: place, status: placing } = useUploads(async (file) => {
    const inline = isImage({ mime: file.type });
    const stored = await store(file, inline);
    if (inline) editor.chain().focus().insertContent([{ type: 'attachedImage', attrs: { fileId: stored.id } }, { type: 'paragraph' }]).run();
  });
  insert.current = place;

  const addSketch = () => {
    const id = crypto.randomUUID().slice(0, 8);
    fresh.current.add(id);
    editor.chain().focus().insertContent({ type: 'sketch', attrs: { id } }).run();
  };

  async function remove(file) {
    if (!confirm(`Remove ${file.name} from this note? This cannot be undone.`)) return;
    try {
      await library.erase([file.path]); // while the note still lists it
      shared.delete(file.id);
    } catch (e) {
      alert(`Could not remove it: ${e.message}`);
    }
  }

  const annotate = async (annotations) => {
    const file = shared.get(viewing);
    if (!file) return;
    shared.set(viewing, { ...file, annotations });
    await session.save();
    if (session.dirty()) throw new Error('not saved');
  };

  const back = page.folder_id ? `/notes?folder=${page.folder_id}` : '/notes';
  const options = () => editItem({
    library, openForm, table: 'pages', item: page, titled: false,
    onDelete: async () => {
      await session.discard();
      router.push(back);
      library.deleteItem('pages', { ...page, content: { files } }).catch((e) => alert(`Could not delete: ${e.message}`));
    },
  });

  const attachments = files.filter((f) => !f.inline);
  const filesDrag = (e) => canWrite && e.dataTransfer.types.includes('Files');

  return (
    <div className={`workspace editor ${over ? 'over' : ''}`}
      onDragOver={(e) => { if (filesDrag(e)) { e.preventDefault(); setOver(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }}
      onDrop={(e) => { if (canWrite && e.dataTransfer.files.length) { e.preventDefault(); place(e.dataTransfer.files); } setOver(false); }}>
      <div className="editor-bar">
        <Crumbs path={trail(library.items.folders, page.folder_id)} current={title} />
        <span className="spacer" />
        {others.length > 0 && (
          <span className="people" aria-label="Also here">
            {others.map((p) => <i key={p.id} style={{ background: p.color }} title={`${p.name} is here`}>{p.name[0]?.toUpperCase()}</i>)}
          </span>
        )}
        <span className="muted save-state" role="status">{canWrite ? state : 'View only'}</span>
        {canWrite && <button onClick={options}>Move / delete</button>}
        {canWrite && <UploadButton onFiles={upload} />}
      </div>
      {(status || placing) && <p className="uploading" role="status">{status || placing}</p>}
      {editor && canWrite && <Toolbar editor={editor} onPictures={place} onSketch={addSketch} />}
      <article className="sheet">
        <input className="title" value={title === 'Untitled' ? '' : title} placeholder="Untitled" aria-label="Note title" readOnly={!canWrite}
          onChange={(e) => meta.set('title', e.target.value || 'Untitled')} />
        <NoteContext.Provider value={{ ydoc: session.ydoc, canWrite, fresh: fresh.current, files, annotate: (file) => setViewing(file.id) }}>
          <EditorContent editor={editor} className="prose" />
        </NoteContext.Provider>
        {attachments.length > 0 && (
          <>
            <h2>Attachments</h2>
            <div className="files">
              {attachments.map((f) => <FileCard key={f.id} file={f} moreLabel="✕" onOpen={() => setViewing(f.id)} onMore={canWrite ? () => remove(f) : null} />)}
            </div>
          </>
        )}
      </article>
      <Viewer file={files.find((f) => f.id === viewing) || null} onAnnotate={canWrite ? annotate : null} onClose={() => setViewing(null)} />
    </div>
  );
}
