// Folders, note pages and uploaded files. Supabase when signed in, otherwise this browser.
import { supabase } from './supabase';

export const MAX_BYTES = 50 * 1024 * 1024; // Supabase free plan limit per file
const TABLES = ['folders', 'pages', 'files'];

function cloudLibrary(userId) {
  const check = ({ data, error }) => { if (error) throw error; return data; };
  const bucket = () => supabase.storage.from('materials');
  const rpc = async (name, args) => check(await supabase.rpc(name, args));
  return {
    prefix: userId, // storage rules only allow paths that start with your user id
    me: userId,
    async list() {
      const [folders, pages, files] = await Promise.all(TABLES.map(async (t) => check(await supabase.from(t).select('*').order('created_at'))));
      // Missing until supabase/sharing.sql has been run; everything else still works
      const { data: members, error } = await supabase.from('folder_members').select('*').order('created_at');
      if (error && !['42P01', 'PGRST205'].includes(error.code)) throw error;
      return { folders, pages, files, members: members || [], sharing: !error };
    },
    fetchPage: async (id) => check(await supabase.from('pages').select('*').eq('id', id).maybeSingle()),
    // Only the first writer wins
    claimPage: async (id, content) => check(await supabase.from('pages').update({ content }).eq('id', id).is('content->ydoc', null)),
    copyFile: async (from, to) => check(await bucket().copy(from, to)),
    async addQuestion(id, step, turn) {
      const { error } = await supabase.rpc('add_question', { page: id, step, turn });
      if (!error) return;
      if (!['42883', 'PGRST202'].includes(error.code)) throw error; // sharing.sql not run yet: do it the plain way
      const row = (await this.fetchPage(id)).content;
      await this.update('pages', id, { content: { ...row, asked: { ...row.asked, [step]: [...(row.asked?.[step] || []), turn] } } });
    },
    invites: async (folderId) => check(await supabase.from('folder_invites').select('*').eq('folder_id', folderId).is('used_at', null).order('created_at')),
    createInvite: async (folderId, role, email) => check(await supabase.from('folder_invites').insert({ folder_id: folderId, role, ...(email && { invitee_email: email.trim().toLowerCase() }) }).select().single()).token,
    myInvites: () => rpc('my_invites'),
    declineInvite: (token) => rpc('decline_invite', { invite: token }),
    revokeInvite: async (token) => check(await supabase.from('folder_invites').delete().eq('token', token)),
    setRole: async (folderId, userId_, role) => check(await supabase.from('folder_members').update({ role }).eq('folder_id', folderId).eq('user_id', userId_)),
    removeMember: async (folderId, userId_) => check(await supabase.from('folder_members').delete().eq('folder_id', folderId).eq('user_id', userId_)),
    acceptInvite: (token) => rpc('accept_invite', { invite: token }),
    insert: async (table, row) => check(await supabase.from(table).insert(row).select().single()),
    update: async (table, id, patch) => check(await supabase.from(table).update(patch).eq('id', id).select().single()),
    remove: async (table, id) => check(await supabase.from(table).delete().eq('id', id)),
    put: async (path, file) => check(await bucket().upload(path, file, { contentType: file.type || 'application/octet-stream' })),
    // A private link that stops working after an hour
    link: async (path, download) => check(await bucket().createSignedUrl(path, 3600, download ? { download } : undefined)).signedUrl,
    erase: async (paths) => { if (paths.length) check(await bucket().remove(paths)); },
  };
}

function browserLibrary() {
  let opening;
  const open = () => (opening ||= new Promise((resolve, reject) => {
    const request = indexedDB.open('planner-library', 1);
    request.onupgradeneeded = () => {
      for (const t of TABLES) request.result.createObjectStore(t, { keyPath: 'id' });
      request.result.createObjectStore('blobs');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));
  const run = async (store, mode, action) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const request = action(tx.objectStore(store));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
    });
  };
  const all = (t) => run(t, 'readonly', (s) => s.getAll());
  const drop = (t, key) => run(t, 'readwrite', (s) => s.delete(key));
  const links = new Map();

  return {
    prefix: 'local',
    me: null, // one person, no sharing
    fetchPage: async (id) => (await run('pages', 'readonly', (s) => s.get(id))) || null,
    async claimPage(id, content) {
      const row = await run('pages', 'readonly', (s) => s.get(id));
      if (row && !row.content?.ydoc) await run('pages', 'readwrite', (s) => s.put({ ...row, content }));
    },
    async addQuestion(id, step, turn) {
      const row = await run('pages', 'readonly', (s) => s.get(id));
      const asked = { ...row.content.asked, [step]: [...(row.content.asked?.[step] || []), turn] };
      await run('pages', 'readwrite', (s) => s.put({ ...row, content: { ...row.content, asked } }));
    },
    async copyFile(from, to) {
      const blob = await run('blobs', 'readonly', (s) => s.get(from));
      if (blob) await run('blobs', 'readwrite', (s) => s.put(blob, to));
    },
    async list() {
      const [folders, pages, files] = await Promise.all(TABLES.map(all));
      const oldest = (a, b) => a.created_at.localeCompare(b.created_at);
      return { folders: folders.sort(oldest), pages: pages.sort(oldest), files: files.sort(oldest), members: [], sharing: false };
    },
    async insert(table, row) {
      const now = new Date().toISOString();
      const full = { id: crypto.randomUUID(), created_at: now, ...(table === 'pages' && { updated_at: now }), ...row };
      await run(table, 'readwrite', (s) => s.add(full));
      return full;
    },
    async update(table, id, patch) {
      const row = await run(table, 'readonly', (s) => s.get(id));
      if (!row) throw new Error('That item no longer exists.');
      const next = { ...row, ...patch };
      await run(table, 'readwrite', (s) => s.put(next));
      return next;
    },
    async remove(table, id) {
      if (table === 'folders') {
        // The database does this itself in the cloud
        const inside = treeIds(await all('folders'), id);
        for (const t of ['pages', 'files']) for (const row of await all(t)) if (inside.has(row.folder_id)) await drop(t, row.id);
        for (const folder of inside) await drop('folders', folder);
      } else await drop(table, id);
    },
    put: (path, file) => run('blobs', 'readwrite', (s) => s.put(file, path)),
    async link(path) {
      if (!links.has(path)) {
        const blob = await run('blobs', 'readonly', (s) => s.get(path));
        if (!blob) throw new Error('File not found.');
        links.set(path, URL.createObjectURL(blob));
      }
      return links.get(path);
    },
    erase: async (paths) => { for (const path of paths) await drop('blobs', path); },
  };
}

export const createLibrary = (user) => (user ? cloudLibrary(user.id) : browserLibrary());

// A folder and everything nested inside it
export function treeIds(folders, id) {
  const ids = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const f of folders) if (ids.has(f.parent_id) && !ids.has(f.id)) { ids.add(f.id); grew = true; }
  }
  return ids;
}

// The folders from the top down to this one
export function trail(folders, id) {
  const path = [];
  for (let f = folders.find((x) => x.id === id); f && !path.includes(f); f = folders.find((x) => x.id === f.parent_id)) path.unshift(f);
  return path;
}
export const pathName = (folders, id) => trail(folders, id).map((f) => f.name).join('/');

// My access to something in a folder: 'owner', 'edit' or 'view'
export function accessTo(items, me, item, folderId) {
  if (!me || !item || item.user_id === me) return 'owner';
  const mine = trail(items.folders, folderId).flatMap((f) => items.members.filter((m) => m.folder_id === f.id && m.user_id === me));
  return mine.some((m) => m.role === 'edit') ? 'edit' : 'view';
}
export const folderAccess = (items, me, folder) => accessTo(items, me, folder, folder?.id);

// Everyone invited to this folder or one above it
export function collaborators(items, folderId) {
  const seen = new Map();
  for (const f of trail(items.folders, folderId)) {
    for (const m of items.members.filter((x) => x.folder_id === f.id)) if (!seen.has(m.user_id) || m.role === 'edit') seen.set(m.user_id, m);
  }
  return [...seen.values()];
}
export const shortName = (email) => String(email || '').split('@')[0];
