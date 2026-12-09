'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { captureInvite } from '@/lib/invite';
import { createStore } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import AcceptInvite from './AcceptInvite';
import Assistant from './Assistant';
import FormDialog from './FormDialog';
import Notifications from './Notifications';
import { PlannerContext } from './PlannerContext';
import SignIn from './SignIn';
import { makeEditors } from './editors';
import { Icon } from './ui';
import useLibraryStore from './useLibraryStore';

const TABS = [
  ['/', 'today', 'Today'],
  ['/calendar', 'calendar', 'Calendar'],
  ['/tasks', 'tasks', 'Tasks'],
  ['/notes', 'notes', 'Notes'],
  ['/settings', 'settings', 'Settings'],
];

const Brand = () => (
  <Link className="brand" href="/">
    <span className="logo" aria-hidden="true"><i /><i /><i /><i /></span>planner
  </Link>
);

export default function Shell({ children }) {
  // undefined = still checking, null = signed out or no cloud
  const [user, setUser] = useState(undefined);

  useEffect(() => {
    if (!supabase) { setUser(null); return undefined; }
    captureInvite();
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user ?? null));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      // Keep the same object on token refresh so the planner isn't reloaded
      setUser((old) => (old?.id === session?.user?.id && old ? old : session?.user ?? null));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (user === undefined) return <p className="splash">Loading…</p>;
  if (supabase && !user) return <SignIn brand={<Brand />} />;
  return <Planner key={user?.id || 'local'} user={user}>{children}</Planner>;
}

function Planner({ user, children }) {
  const path = usePathname();
  const [data, setData] = useState(null);
  const [problem, setProblem] = useState('');
  const [form, setForm] = useState(null);
  const latest = useRef(null);
  const store = useMemo(() => createStore(user), [user]);
  const saving = useRef({ running: false, dirty: false });

  const apply = useCallback((next) => { latest.current = next; setData(next); }, []);

  const reload = useCallback(async () => {
    if (saving.current.running || saving.current.dirty) return; // don't overwrite unsaved edits
    try {
      const next = await store.load();
      if (!saving.current.running && !saving.current.dirty) { apply(next); setProblem(''); }
    } catch (e) {
      setProblem(`Could not load: ${e.message}`);
    }
  }, [store, apply]);

  // Saves one at a time, always sending the newest data
  const flush = useCallback(async () => {
    const state = saving.current;
    if (state.running) return;
    state.running = true;
    try {
      while (state.dirty) {
        state.dirty = false;
        await store.save(latest.current);
      }
      setProblem('');
    } catch (e) {
      if (e.conflict) {
        state.dirty = false;
        apply(await store.load());
        setProblem('Changed on another device. Loaded the newest version; please redo your last edit.');
      } else {
        state.dirty = true;
        setProblem('Not saved yet. Check your connection; it will retry.');
      }
    }
    state.running = false;
  }, [store, apply]);

  const replace = useCallback((next) => {
    apply(next);
    saving.current.dirty = true;
    flush();
  }, [apply, flush]);

  // Change a copy of the data, then save it
  const update = useCallback((change) => {
    const next = structuredClone(latest.current);
    change(next);
    replace(next);
  }, [replace]);

  useEffect(() => {
    reload();
    // Pick up edits from other devices, and retry anything unsaved
    const wake = () => {
      if (document.hidden) return;
      if (saving.current.dirty) flush(); else reload();
    };
    const warn = (e) => { if (saving.current.dirty || saving.current.running) e.preventDefault(); };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    window.addEventListener('storage', wake);
    window.addEventListener('beforeunload', warn);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      window.removeEventListener('storage', wake);
      window.removeEventListener('beforeunload', warn);
    };
  }, [reload, flush]);

  const editors = useMemo(() => makeEditors(update, (f) => setForm({ ...f, key: Date.now() }), () => latest.current), [update]);
  const openForm = useCallback((f) => setForm({ ...f, key: Date.now() }), []);
  const library = useLibraryStore(user, latest, update);

  // Collaborators get the shared folders, not your AI chat
  const [isOwner, setIsOwner] = useState(!user);
  useEffect(() => {
    if (!user) return;
    supabase.auth.getSession()
      .then(({ data: auth }) => fetch('/api/me', { headers: { Authorization: `Bearer ${auth.session?.access_token}` } }))
      .then((res) => res.json())
      .then((me) => setIsOwner(!!me.owner))
      .catch(() => {});
  }, [user]);

  if (!data) return <p className="splash">{problem || 'Loading your planner…'}</p>;

  return (
    <PlannerContext.Provider value={{ data, latest, update, replace, user, library, openForm, isOwner, ...editors }}>
      <div className="topbar">
        <Brand />
        <div className="topright">
          <nav>
            {TABS.map(([href, icon, label]) => (
              <Link key={href} href={href} className={path === href ? 'active' : ''} title={label}>
                <Icon name={icon} /><span>{label}</span>
              </Link>
            ))}
          </nav>
          <Notifications />
        </div>
      </div>
      <main>{children}</main>
      {isOwner && <Assistant />}
      <AcceptInvite />
      <FormDialog form={form} onClose={() => setForm(null)} />
      {problem && <div className="banner" role="status">{problem}</div>}
    </PlannerContext.Provider>
  );
}
