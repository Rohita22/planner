'use client';
// Shared pieces of the notes workspace: uploading, file cards, preview, rename/move/delete
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { accessTo, pathName, treeIds } from '@/lib/library';
import Annotator from './Annotator';
import { usePlanner } from './PlannerContext';
import { Icon } from './ui';

export const sizeText = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
export const isImage = (file) => file.mime.startsWith('image/') && !/hei[cf]/.test(file.mime);

// Uploads one file at a time and reports progress
export function useUploads(one) {
  const [status, setStatus] = useState('');
  async function upload(list) {
    const files = [...list];
    const failed = [];
    for (const [i, file] of files.entries()) {
      setStatus(`Uploading ${file.name} (${i + 1} of ${files.length})…`);
      try { await one(file); } catch (e) { failed.push(`${file.name}: ${e.message}`); }
    }
    setStatus('');
    if (failed.length) alert(`Could not upload:\n\n${failed.join('\n')}`);
  }
  return { upload, status };
}

export const UploadButton = ({ onFiles }) => (
  <label className="filebtn" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.querySelector('input').click(); }}>
    <Icon name="upload" />Upload
    <input type="file" multiple onChange={(e) => { onFiles([...e.target.files]); e.target.value = ''; }} />
  </label>
);

export const Crumbs = ({ path, current }) => (
  <p className="crumbs">
    {(path.length > 0 || current) && <Link href="/notes">Notes</Link>}
    {path.map((f) => <span key={f.id}> / <Link href={`/notes?folder=${f.id}`}>{f.name}</Link></span>)}
    {current && <span> / {current}</span>}
  </p>
);

export function useLink(path) {
  const { library } = usePlanner();
  const [url, setUrl] = useState('');
  useEffect(() => {
    let alive = true;
    setUrl('');
    if (path) library.link(path).then((u) => { if (alive) setUrl(u); }).catch(() => {});
    return () => { alive = false; };
  }, [path, library.link]);
  return url;
}

export function FileCard({ file, onOpen, onMore, moreLabel = '⋯' }) {
  const url = useLink(isImage(file) ? file.path : null);
  return (
    <div className="item file">
      <button className="open" onClick={onOpen} title={file.name}>
        <span className="thumb">{url ? <img src={url} alt="" loading="lazy" /> : <b>{(file.name.split('.').pop() || 'file').slice(0, 4)}</b>}</span>
        <strong>{file.name}</strong>
        <small>{sizeText(file.size)}</small>
      </button>
      {onMore && <button className="more" aria-label={`${moreLabel === '⋯' ? 'Options for' : 'Remove'} ${file.name}`} onClick={onMore}>{moreLabel}</button>}
    </div>
  );
}

// Pictures and PDFs open full screen, ready to write on. Audio and video play; anything else downloads.
export function Viewer({ file, onAnnotate, onClose }) {
  const { library } = usePlanner();
  const ref = useRef(null);
  const url = useLink(file?.path);
  const writable = !!file && (isImage(file) || file.mime === 'application/pdf');

  useEffect(() => {
    if (!ref.current) return;
    if (file && !ref.current.open) ref.current.showModal();
    if (!file && ref.current.open) ref.current.close();
  }, [file, writable]);

  async function download() {
    try {
      const href = await library.link(file.path, file.name);
      Object.assign(document.createElement('a'), { href, download: file.name }).click();
    } catch (e) {
      alert(`Could not download: ${e.message}`);
    }
  }

  if (writable) return <Annotator key={file.path} file={file} url={url} onSave={onAnnotate} onDownload={download} onClose={onClose} />;

  let preview = <p className="muted">No preview for this kind of file. Download it to open it.</p>;
  if (file && url) {
    if (file.mime.startsWith('video/')) preview = <video src={url} controls />;
    else if (file.mime.startsWith('audio/')) preview = <audio src={url} controls />;
  }

  return (
    <dialog ref={ref} className="viewer" onClose={onClose}>
      {file && (
        <>
          <div className="viewer-head">
            <strong>{file.name}</strong>
            <span className="spacer" />
            <button onClick={download}>Download</button>
            <button onClick={onClose}>Close</button>
          </div>
          {preview}
        </>
      )}
    </dialog>
  );
}

// Rename, move or delete a folder, note or file. A note's title is edited on the note itself.
export function editItem({ library, openForm, table, item, titled = true, onDelete, what: kind }) {
  const { folders } = library.items;
  const nameKey = table === 'pages' ? 'title' : 'name';
  const parentKey = table === 'folders' ? 'parent_id' : 'folder_id';
  const blocked = table === 'folders' ? treeIds(folders, item.id) : new Set(); // not into itself
  const owner = !library.me || item.user_id === library.me;
  // A folder shared with you directly can only be changed by its owner
  const fixed = !owner && table === 'folders' && library.items.members.some((m) => m.folder_id === item.id && m.user_id === library.me);
  // Things stay with their owner: move only among that person's folders you can edit
  const places = Object.fromEntries([...(owner ? [['', 'Notes (top level)']] : []), ...folders
    .filter((f) => !blocked.has(f.id) && (!library.me || f.user_id === item.user_id) && accessTo(library.items, library.me, f, f.id) !== 'view')
    .map((f) => [f.id, pathName(folders, f.id)]).sort((a, b) => a[1].localeCompare(b[1]))]);
  if (fixed) { alert('Only the owner can rename, move or delete this shared folder.'); return; }
  const what = kind || { folders: 'folder', pages: 'note', files: 'file' }[table];
  const failed = (e) => alert(`That did not work: ${e.message}`);

  openForm({
    title: `Edit ${what}`,
    values: { name: item[nameKey], place: item[parentKey] || '' },
    fields: [
      ...(titled ? [{ name: 'name', label: 'Name', required: true }] : []),
      { name: 'place', label: 'Inside', options: places },
    ],
    onSave: (v) => {
      if (titled && (!v.name || (table === 'folders' && v.name.includes('/')))) return 'Give it a name without "/".';
      library.change(table, item.id, { ...(titled && { [nameKey]: v.name }), [parentKey]: v.place || null }).catch(failed);
      return undefined;
    },
    deletes: [{
      label: 'Delete',
      question: table === 'folders' ? `Delete "${item.name}" and everything inside it? This cannot be undone.` : `Delete this ${what}? This cannot be undone.`,
      run: () => {
        if (onDelete) onDelete();
        else (table === 'folders' ? library.deleteFolder(item.id) : library.deleteItem(table, item)).catch(failed);
      },
    }],
  });
}
