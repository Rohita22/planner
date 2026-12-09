// One open note: kept in step with other people over a private channel, and saved as you go
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { supabase } from './supabase';
import { fromBase64, seed, snapshot, toBase64 } from './ydoc';

const TOO_BIG = 150000; // bytes; larger changes travel through the database instead

export async function openSession({ pageId, library, schema, canWrite, onStatus }) {
  const ydoc = new Y.Doc();
  const awareness = new Awareness(ydoc);
  let channel = null;
  let ready = false;
  let closed = false;
  let dirty = false;
  let saveTimer = null;
  let sendTimer = null;
  let queue = [];
  let chain = Promise.resolve();

  const merge = (state) => { if (state && !closed) Y.applyUpdate(ydoc, fromBase64(state), 'remote'); };
  const send = (event, payload = {}) => { if (ready) channel.send({ type: 'broadcast', event, payload }); };
  // Fetches the saved copy and merges it, to cover anything the channel did not deliver
  const catchUp = async () => merge((await library.fetchPage(pageId))?.content?.ydoc);

  // Load the saved note. The first person to open an older note converts it.
  let row = await library.fetchPage(pageId);
  if (!row) throw new Error('This note no longer exists, or is no longer shared with you.');
  if (!row.content?.ydoc) {
    const first = toBase64(seed(schema, row.title, row.content));
    if (canWrite) {
      await library.claimPage(pageId, { ...row.content, ydoc: first });
      row = await library.fetchPage(pageId);
    }
    merge(row.content?.ydoc || first);
  } else merge(row.content.ydoc);

  function save() {
    clearTimeout(saveTimer);
    chain = chain.then(async () => {
      if (!dirty || !canWrite) return;
      dirty = false;
      try {
        const latest = await library.fetchPage(pageId);
        if (!latest) return; // deleted meanwhile
        if (latest.content?.ydoc) Y.applyUpdate(ydoc, fromBase64(latest.content.ydoc), 'remote');
        const { title, ...plain } = snapshot(schema, ydoc);
        await library.savePage(pageId, { title, content: { ...latest.content, ...plain, ydoc: toBase64(Y.encodeStateAsUpdate(ydoc)) } });
        send('saved');
        if (!dirty) onStatus('Saved');
      } catch {
        dirty = true;
        onStatus('Not saved. Check your connection.');
        saveTimer = setTimeout(save, 5000);
      }
    });
    return chain;
  }

  function flush() {
    sendTimer = null;
    if (!queue.length) return;
    const update = Y.mergeUpdates(queue);
    queue = [];
    if (update.length > TOO_BIG) save();
    else send('update', { u: toBase64(update) });
  }

  ydoc.on('update', (update, origin) => {
    if (origin === 'remote' || !canWrite) return;
    dirty = true;
    onStatus('Saving…');
    queue.push(update);
    sendTimer ||= setTimeout(flush, 60);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 1200);
  });

  awareness.on('update', ({ added, updated, removed }, origin) => {
    if (origin !== 'remote' && canWrite) send('aware', { u: toBase64(encodeAwarenessUpdate(awareness, [...added, ...updated, ...removed])) });
  });

  // Tell a newcomer everything they are missing
  function answer(vector) {
    if (!canWrite) return;
    const update = Y.encodeStateAsUpdate(ydoc, fromBase64(vector));
    if (update.length > TOO_BIG) { dirty = true; save(); } else send('update', { u: toBase64(update) });
    if (awareness.getLocalState()) send('aware', { u: toBase64(encodeAwarenessUpdate(awareness, [ydoc.clientID])) });
  }

  if (supabase) {
    const topic = `note:${pageId}`;
    for (const old of supabase.getChannels()) if (old.topic === `realtime:${topic}`) await supabase.removeChannel(old);
    await supabase.realtime.setAuth();
    channel = supabase.channel(topic, { config: { private: true, broadcast: { self: false } } });
    channel
      .on('broadcast', { event: 'update' }, ({ payload }) => merge(payload.u))
      .on('broadcast', { event: 'aware' }, ({ payload }) => applyAwarenessUpdate(awareness, fromBase64(payload.u), 'remote'))
      .on('broadcast', { event: 'saved' }, () => { catchUp().catch(() => {}); })
      .on('broadcast', { event: 'hello' }, ({ payload }) => {
        answer(payload.v);
        if (!payload.reply && canWrite) send('hello', { v: toBase64(Y.encodeStateVector(ydoc)), reply: true });
      })
      .subscribe((status) => {
        ready = status === 'SUBSCRIBED';
        if (!ready) return;
        if (canWrite) send('hello', { v: toBase64(Y.encodeStateVector(ydoc)) });
        catchUp().catch(() => {});
      });
  }

  // Viewers cannot ask others for changes, and a phone that slept may have missed some
  const timer = setInterval(() => { if (!document.hidden) catchUp().catch(() => {}); }, canWrite ? 30000 : 8000);

  return {
    ydoc,
    awareness,
    live: !!supabase,
    merge,
    save,
    dirty: () => dirty,
    // For deleting the note: stop saving it
    discard: async () => { dirty = false; clearTimeout(saveTimer); await chain; },
    close() {
      clearInterval(timer);
      clearTimeout(sendTimer);
      flush();
      removeAwarenessStates(awareness, [ydoc.clientID], 'leaving');
      save().finally(() => {
        closed = true;
        ready = false;
        if (channel) supabase.removeChannel(channel);
        awareness.destroy();
        ydoc.destroy();
      });
    },
  };
}
