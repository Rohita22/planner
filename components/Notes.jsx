'use client';
// The notes workspace: folders inside folders, note pages and uploaded files
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { fmt, iso } from '@/lib/basics';
import { collaborators, folderAccess, shortName, trail } from '@/lib/library';
import { lessonProgress } from '@/lib/planner';
import { isLesson, steps } from '@/lib/tutor';
import LessonView from './LessonView';
import NoteEditor from './NoteEditor';
import { usePlanner } from './PlannerContext';
import ShareDialog from './ShareDialog';
import Tutor from './Tutor';
import { Crumbs, FileCard, UploadButton, Viewer, editItem, useUploads } from './files';
import { AddButton, Card, Empty, Header, Icon } from './ui';

export default function Notes() {
  const { library, openForm } = usePlanner();
  const params = useSearchParams();
  const [problem, setProblem] = useState('');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    const refresh = () => library.load()
      .then(() => { if (alive) { setReady(true); setProblem(''); } })
      .catch((e) => { if (alive) setProblem(e.message); });
    refresh();
    // Pick up what was added on another device
    const wake = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', wake);
    // ...and what collaborators change while you are looking
    const timer = setInterval(wake, 15000);
    return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', wake); };
  }, [library.load]);

  if (problem && !ready) return <Card><Empty text={`Could not open your notes: ${problem}`} /></Card>;
  if (!ready) return <p className="splash">Opening your notes…</p>;

  const pageId = params.get('page');
  const page = pageId && library.items.pages.find((p) => p.id === pageId);
  if (page) return isLesson(page) ? <LessonView key={page.id} page={page} /> : <NoteEditor key={page.id} page={page} />;

  const folderId = params.get('folder');
  const folder = library.items.folders.find((f) => f.id === folderId);
  return <FolderView key={folder?.id || 'top'} folder={folder} openForm={openForm} />;
}

function FolderView({ folder, openForm }) {
  const { library, data, isOwner } = usePlanner();
  const router = useRouter();
  const [sharing, setSharing] = useState(false);
  const [copying, setCopying] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [over, setOver] = useState(false);
  const { folders, pages, files } = library.items;
  const here = folder?.id || null;
  const access = folder ? folderAccess(library.items, library.me, folder) : 'owner';
  const canWrite = access !== 'view';
  const people = folder ? collaborators(library.items, here) : [];
  // At the top level: your own folders, and the ones other people shared with you
  const visible = new Set(folders.map((f) => f.id));
  const atTop = (f) => !f.parent_id || !visible.has(f.parent_id);
  const mineOnly = (f) => !library.me || f.user_id === library.me;
  const { upload, status } = useUploads((file) => library.addFile(file, here));

  const mine = pages.filter((p) => p.folder_id === here).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const lessons = mine.filter(isLesson);
  const inside = {
    folders: folders.filter((f) => (here ? f.parent_id === here : atTop(f) && mineOnly(f))).sort((a, b) => a.name.localeCompare(b.name)),
    pages: mine.filter((p) => !isLesson(p)),
    files: files.filter((f) => f.folder_id === here).sort((a, b) => a.name.localeCompare(b.name)),
  };
  const shared = here ? [] : folders.filter((f) => atTop(f) && !mineOnly(f));
  const empty = !shared.length && !lessons.length && !inside.folders.length && !inside.pages.length && !inside.files.length;
  const count = (id) => folders.filter((f) => f.parent_id === id).length + pages.filter((p) => p.folder_id === id).length + files.filter((f) => f.folder_id === id).length;

  const newFolder = () => openForm({
    title: 'New folder',
    values: {},
    fields: [{ name: 'name', label: 'Folder name', required: true }],
    onSave: ({ name }) => {
      if (!name || name.includes('/')) return 'Give the folder a name without "/".';
      library.addFolder(name, here).catch((e) => alert(`Could not create the folder: ${e.message}`));
      return undefined;
    },
  });

  async function copy() {
    setCopying(true);
    try {
      const made = await library.copyFolder(here);
      router.push(`/notes?folder=${made.id}`);
    } catch (e) {
      alert(`Could not copy the folder: ${e.message}`);
    }
    setCopying(false);
  }

  // Who else is on a folder, shown under its name
  const sharedWith = (f) => {
    const list = collaborators(library.items, f.id);
    if (!list.length) return null;
    if (mineOnly(f)) return `Shared with ${list.map((m) => shortName(m.email)).join(', ')}`;
    const others = list.filter((m) => m.user_id !== library.me).map((m) => shortName(m.email));
    return `From ${shortName(list[0].owner_email)}${others.length ? `, with ${others.join(', ')}` : ''} · ${folderAccess(library.items, library.me, f) === 'edit' ? 'you can edit' : 'view only'}`;
  };

  const folderCard = (f) => (
    <div key={f.id} className="item folder">
      <button className="open" onClick={() => router.push(`/notes?folder=${f.id}`)}>
        <Icon name="folder" />
        <span>
          <strong>{f.name}</strong>
          <small>{count(f.id)} item{count(f.id) === 1 ? '' : 's'}</small>
          {sharedWith(f) && <small className="with">{sharedWith(f)}</small>}
        </span>
      </button>
      {/* a folder shared with you directly is renamed or deleted only by its owner */}
      {folderAccess(library.items, library.me, f) !== 'view' && !(!mineOnly(f) && atTop(f)) && <button className="more" aria-label={`Options for ${f.name}`} onClick={() => edit('folders', f)}>⋯</button>}
    </div>
  );

  async function newNote() {
    try {
      const page = await library.addPage(here);
      router.push(`/notes?page=${page.id}`);
    } catch (e) {
      alert(`Could not create the note: ${e.message}`);
    }
  }

  const edit = (table, item) => editItem({ library, openForm, table, item });

  // Deleting the folder you are in takes you up a level first
  const editCurrent = () => editItem({
    library, openForm, table: 'folders', item: folder,
    onDelete: () => {
      router.push(folder.parent_id ? `/notes?folder=${folder.parent_id}` : '/notes');
      library.deleteFolder(folder.id).catch((e) => alert(`Could not delete: ${e.message}`));
    },
  });

  return (
    <div className={`workspace ${over ? 'over' : ''}`}
      onDragOver={(e) => { if (canWrite && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (canWrite) upload(e.dataTransfer.files); }}>
      <Crumbs path={trail(folders, here)} />
      <Header title={folder ? folder.name : 'Notes'} subtitle={folder ? '' : 'A folder for each course. Open one to learn from its materials.'}>
        {folder && library.items.sharing && <button onClick={() => setSharing(true)}>{access === 'owner' ? 'Share' : 'People'}</button>}
        {folder && <button onClick={copy} disabled={copying}>{copying ? 'Copying…' : 'Make a copy'}</button>}
        {folder && access === 'owner' && <button onClick={editCurrent}>Rename / move</button>}
        {canWrite && <button onClick={newFolder}>New folder</button>}
        {canWrite && <UploadButton onFiles={upload} />}
        {canWrite && <AddButton label="Note" onClick={newNote} />}
      </Header>
      {people.length > 0 && (
        <button className="collaborators" onClick={() => setSharing(true)}>
          <span className="people">{people.slice(0, 5).map((m) => <i key={m.user_id} title={m.email}>{m.email[0].toUpperCase()}</i>)}</span>
          {sharedWith(folder)}
        </button>
      )}
      {status && <p className="uploading" role="status">{status}</p>}

      {folder && (access !== 'owner' ? access === 'edit' : isOwner) && <Tutor folder={folder} />}

      {lessons.length > 0 && (
        <section>
          <h2>Lessons</h2>
          <div className="notes">
            {lessons.map((p) => {
              const total = steps(p.content.lesson).length;
              const { done } = lessonProgress(data, p);
              return (
                <div key={p.id} className="item">
                  <button className="note lesson-card" onClick={() => router.push(`/notes?page=${p.id}`)}>
                    <strong>✦ {p.title}</strong>
                    <span className="body">{p.content.text}</span>
                    <span className="meter"><i style={{ width: `${(done.length / total) * 100}%` }} /></span>
                    <span className="meta">{done.length} of {total} parts read</span>
                  </button>
                  {canWrite && <button className="more" aria-label={`Options for ${p.title}`} onClick={() => editItem({ library, openForm, table: 'pages', item: p, what: 'lesson' })}>⋯</button>}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {empty && <Card><Empty text="Nothing here yet. Create a folder or a note, or drop your course files onto this page." /></Card>}

      {inside.folders.length > 0 && (
        <section>
          <h2>Folders</h2>
          <div className="folders">
            {inside.folders.map(folderCard)}
          </div>
        </section>
      )}

      {shared.length > 0 && (
        <section>
          <h2>Shared with you</h2>
          <div className="folders">{shared.map(folderCard)}</div>
        </section>
      )}

      {inside.pages.length > 0 && (
        <section>
          <h2>Notes</h2>
          <div className="notes">
            {inside.pages.map((p) => (
              <div key={p.id} className="item">
                <button className="note uni" onClick={() => router.push(`/notes?page=${p.id}`)}>
                  <strong>{p.title || 'Untitled'}</strong>
                  <span className="body">{p.content?.text}</span>
                  <span className="meta">
                    {fmt(iso(new Date(p.updated_at)), { day: 'numeric', month: 'short' })}
                    {p.content?.files?.length > 0 && ` · ${p.content.files.length} attached`}
                  </span>
                </button>
                {canWrite && <button className="more" aria-label={`Options for ${p.title}`} onClick={() => edit('pages', p)}>⋯</button>}
              </div>
            ))}
          </div>
        </section>
      )}

      {inside.files.length > 0 && (
        <section>
          <h2>Files</h2>
          <div className="files">
            {inside.files.map((f) => <FileCard key={f.id} file={f} onOpen={() => setViewing(f.id)} onMore={canWrite ? () => edit('files', f) : null} />)}
          </div>
        </section>
      )}

      <Viewer file={files.find((f) => f.id === viewing) || null} onClose={() => setViewing(null)}
        onAnnotate={canWrite ? (annotations) => library.change('files', viewing, { annotations }) : null} />
      {sharing && folder && (
        <ShareDialog folder={folder} onClose={() => setSharing(false)}
          onLeft={() => { setSharing(false); router.push('/notes'); }} />
      )}
    </div>
  );
}
