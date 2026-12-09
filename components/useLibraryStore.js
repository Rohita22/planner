'use client';
// The notes workspace in memory, kept in step with where it is saved
import { useCallback, useMemo, useRef, useState } from 'react';
import { withText } from '@/lib/doc';
import { MAX_BYTES, createLibrary, pathName, treeIds } from '@/lib/library';
import { retitle, rewrite } from '@/lib/ydoc';
import { noteSchema } from './noteExtensions';
import { isLesson } from '@/lib/tutor';

export default function useLibraryStore(user, planner, updatePlanner) {
  const backend = useMemo(() => createLibrary(user), [user]);
  const [items, setItems] = useState(null);
  const latest = useRef(null);
  const loading = useRef(null);

  const api = useMemo(() => {
    const change = (fn) => { latest.current = fn(latest.current); setItems(latest.current); };
    const added = (table, row) => change((all) => ({ ...all, [table]: [...all[table], row] }));
    const changed = (table, row) => change((all) => ({ ...all, [table]: all[table].map((x) => (x.id === row.id ? row : x)) }));

    async function addPage(folderId, { title = 'Untitled', text = '', content } = {}) {
      const row = await backend.insert('pages', { folder_id: folderId, title, content: content || { text, files: [] } });
      added('pages', row);
      return row;
    }

    // Notes written before folders existed become pages
    async function bringOverOldNotes() {
      for (const note of planner.current?.notes || []) {
        await addPage(null, { title: note.title || 'Untitled', text: note.body || '' });
        updatePlanner((d) => { d.notes = d.notes.filter((x) => x.id !== note.id); });
      }
    }

    // Fetches the newest copy. Calls made while one is running share it.
    function load() {
      return (loading.current ||= (async () => {
        const all = await backend.list();
        latest.current = all;
        setItems(all);
        await bringOverOldNotes();
        return latest.current;
      })().finally(() => { loading.current = null; }));
    }

    async function addFolder(name, parentId) {
      const row = await backend.insert('folders', { name, parent_id: parentId });
      added('folders', row);
      return row;
    }

    // Rename or move
    async function relabel(table, id, patch) {
      let next = patch;
      if (table === 'pages' && patch.title) {
        const content = (await backend.fetchPage(id))?.content;
        if (content?.ydoc) next = { ...patch, content: { ...content, ydoc: retitle(content.ydoc, patch.title) } };
      }
      changed(table, await backend.update(table, id, next));
    }

    // Shows the new text straight away, then saves it
    async function savePage(id, patch) {
      const next = { ...patch, updated_at: new Date().toISOString() };
      change((all) => ({ ...all, pages: all.pages.map((p) => (p.id === id ? { ...p, ...next } : p)) }));
      await backend.update('pages', id, next);
    }

    // Puts one file into storage and describes it
    async function store(file) {
      if (file.size > MAX_BYTES) throw new Error(`${file.name} is over 50 MB.`);
      const extension = /\.[a-z0-9]{1,8}$/i.exec(file.name)?.[0] || '';
      const path = `${backend.prefix}/${crypto.randomUUID()}${extension}`;
      await backend.put(path, file);
      return { id: crypto.randomUUID(), name: file.name, path, mime: file.type || '', size: file.size };
    }

    async function addFile(file, folderId) {
      const { id, ...meta } = await store(file);
      try {
        added('files', await backend.insert('files', { ...meta, folder_id: folderId }));
      } catch (e) {
        await backend.erase([meta.path]).catch(() => {});
        throw e;
      }
    }

    async function deleteFolder(id) {
      const inside = treeIds(latest.current.folders, id);
      const paths = [
        ...latest.current.files.filter((f) => inside.has(f.folder_id)).map((f) => f.path),
        ...latest.current.pages.filter((p) => inside.has(p.folder_id)).flatMap((p) => (p.content?.files || []).map((f) => f.path)),
      ];
      await backend.erase(paths);
      await backend.remove('folders', id);
      change((all) => ({
        ...all,
        folders: all.folders.filter((f) => !inside.has(f.id)),
        pages: all.pages.filter((p) => !inside.has(p.folder_id)),
        files: all.files.filter((f) => !inside.has(f.folder_id)),
      }));
    }

    async function deleteItem(table, item) {
      await backend.erase(table === 'files' ? [item.path] : (item.content?.files || []).map((f) => f.path));
      await backend.remove(table, item.id);
      change((all) => ({ ...all, [table]: all[table].filter((x) => x.id !== item.id) }));
    }

    // Finds "SC4000/Lectures", creating whatever is missing
    async function folderAt(path) {
      let parent = null;
      for (const name of String(path || '').split('/').map((s) => s.trim()).filter(Boolean).slice(0, 8)) {
        const found = latest.current.folders.find((f) => own(f) && f.parent_id === parent && f.name.toLowerCase() === name.toLowerCase());
        parent = (found || await addFolder(name.slice(0, 80), parent)).id;
      }
      return parent;
    }

    const folderIds = () => new Set((latest.current?.folders || []).map((f) => f.id));

    // How the assistant sees the workspace
    const own = (x) => !backend.me || x.user_id === backend.me;
    const view = () => ({
      notes: (latest.current?.pages || []).filter((p) => !isLesson(p) && own(p)).map((p) => ({
        id: p.id, title: p.title, body: p.content?.text || '', folder: pathName(latest.current.folders, p.folder_id),
        hasFiles: !!p.content?.files?.length, updated: p.updated_at,
      })),
      folders: (latest.current?.folders || []).filter(own).map((f) => pathName(latest.current.folders, f.id)),
    });

    // Saves what the assistant changed between two views
    async function applyNotes(before, after, newFolders = []) {
      for (const path of newFolders) await folderAt(path);
      const old = new Map(before.map((n) => [n.id, n]));
      for (const note of after) {
        const was = old.get(note.id);
        old.delete(note.id);
        if (!was) await addPage(await folderAt(note.folder), { title: note.title, text: note.body });
        else if (was.title !== note.title || was.body !== note.body || was.folder !== note.folder) {
          const page = latest.current.pages.find((p) => p.id === note.id);
          if (!page) continue;
          const content = withText(page.content, note.body);
          if (content.ydoc) content.ydoc = rewrite(noteSchema(), content.ydoc, note.title, content.doc);
          await savePage(note.id, {
            title: note.title,
            content,
            ...(was.folder !== note.folder && { folder_id: await folderAt(note.folder) }),
          });
        }
      }
      for (const gone of old.values()) {
        const page = latest.current.pages.find((p) => p.id === gone.id);
        if (page) await deleteItem('pages', page);
      }
    }

    // For undo: remove folders that did not exist before, but only if still empty
    async function removeNewFolders(keep) {
      for (const folder of [...latest.current.folders].reverse()) {
        const { folders, pages, files } = latest.current;
        const used = folders.some((f) => f.parent_id === folder.id) || [...pages, ...files].some((x) => x.folder_id === folder.id);
        if (!keep.has(folder.id) && !used) await deleteFolder(folder.id);
      }
    }

    // A copy of a folder and everything in it, in your own space
    async function copyFolder(id) {
      const { folders, pages, files } = latest.current;
      const source = folders.find((f) => f.id === id);
      const copied = async (file) => {
        const extension = /\.[a-z0-9]{1,8}$/i.exec(file.path)?.[0] || '';
        const path = `${backend.prefix}/${crypto.randomUUID()}${extension}`;
        await backend.copyFile(file.path, path);
        return path;
      };
      async function into(from, parentId, name) {
        const folder = await addFolder(name, parentId);
        for (const f of files.filter((x) => x.folder_id === from)) {
          added('files', await backend.insert('files', { folder_id: folder.id, name: f.name, path: await copied(f), mime: f.mime, size: f.size, annotations: f.annotations || {} }));
        }
        for (const page of pages.filter((x) => x.folder_id === from)) {
          const { ydoc, ...content } = page.content || {}; // the copy starts its own shared document
          const attached = [];
          for (const f of content.files || []) attached.push({ ...f, path: await copied(f) });
          added('pages', await backend.insert('pages', { folder_id: folder.id, title: page.title, content: { ...content, files: attached } }));
        }
        for (const child of folders.filter((x) => x.parent_id === from)) await into(child.id, folder.id, child.name);
        return folder;
      }
      return into(id, null, `${source.name} (copy)`);
    }

    // Changes to who is on a folder, followed by a fresh look
    const then = (action) => async (...args) => { const result = await action(...args); await load(); return result; };

    return {
      async addQuestion(id, step, turn) {
        await backend.addQuestion(id, step, turn);
        const row = await backend.fetchPage(id);
        if (row) changed('pages', row);
      },
      copyFolder, me: backend.me, fetchPage: backend.fetchPage, claimPage: backend.claimPage,
      invites: backend.invites, createInvite: backend.createInvite, myInvites: backend.myInvites, declineInvite: backend.declineInvite, revokeInvite: backend.revokeInvite,
      setRole: backend.setRole && then(backend.setRole), removeMember: backend.removeMember && then(backend.removeMember),
      acceptInvite: backend.acceptInvite && then(backend.acceptInvite),
      folderIds, removeNewFolders, load, addFolder, addPage, addFile, store, savePage, deleteFolder, deleteItem, view, applyNotes,
      change: relabel, link: backend.link, erase: backend.erase,
    };
  }, [backend, planner, updatePlanner]);

  return useMemo(() => ({ ...api, items }), [api, items]);
}
