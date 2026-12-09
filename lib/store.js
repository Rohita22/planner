// All saving and loading of the planner. Cloud when signed in, otherwise this browser.
import { emptyData, normalise } from './planner';
import { supabase } from './supabase';

const KEY = 'planner.v1'; // same key the old version used

function readLocal() {
  const text = localStorage.getItem(KEY);
  if (!text) return null;
  try {
    return normalise(JSON.parse(text));
  } catch {
    localStorage.setItem(`${KEY}.corrupt`, text);
    return null;
  }
}

function localStore() {
  return {
    load: async () => readLocal() || emptyData(),
    save: async (data) => localStorage.setItem(KEY, JSON.stringify(data)),
  };
}

function cloudStore(userId) {
  let version = 0;
  const table = () => supabase.from('planner_state');

  async function load() {
    const { data: row, error } = await table().select('data, version').eq('user_id', userId).maybeSingle();
    if (error) throw error;
    if (row) {
      version = row.version;
      return normalise(row.data);
    }
    // First sign-in: start empty (whoever else used this browser keeps their data to themselves)
    const first = emptyData();
    const { error: insertError } = await table().insert({ user_id: userId, data: first, version: 1 });
    if (insertError?.code === '23505') return load(); // created a moment ago, e.g. in another tab
    if (insertError) throw insertError;
    version = 1;
    return first;
  }

  // Only writes if nobody else has saved since we last read
  async function save(data) {
    const { data: rows, error } = await table()
      .update({ data, version: version + 1, updated_at: new Date().toISOString() })
      .eq('user_id', userId).eq('version', version).select('version');
    if (error) throw error;
    if (!rows.length) {
      const conflict = new Error('conflict');
      conflict.conflict = true;
      throw conflict;
    }
    version = rows[0].version;
  }

  return { load, save };
}

export const createStore = (user) => (user ? cloudStore(user.id) : localStore());
