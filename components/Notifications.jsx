'use client';
// The bell: invitations to folders, with Accept and Decline
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { usePlanner } from './PlannerContext';
import { Icon } from './ui';

export default function Notifications() {
  const { library } = usePlanner();
  const router = useRouter();
  const [invites, setInvites] = useState(null); // null until the database answers
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const box = useRef(null);

  const refresh = useCallback(() => library.myInvites().then(setInvites).catch(() => {}), [library.myInvites]);

  useEffect(() => {
    if (!supabase) return undefined;
    refresh();
    const wake = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', wake);
    const timer = setInterval(wake, 30000);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', wake); };
  }, [refresh]);

  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const escape = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', escape); };
  }, [open]);

  if (!supabase || invites === null) return null; // no cloud, or sharing.sql not run yet

  async function respond(invite, accept) {
    setBusy(invite.token);
    setProblem('');
    try {
      if (accept) {
        const folderId = await library.acceptInvite(invite.token);
        setOpen(false);
        router.push(`/notes?folder=${folderId}`);
      } else await library.declineInvite(invite.token);
      await refresh();
    } catch (e) {
      setProblem(e.message);
    }
    setBusy('');
  }

  return (
    <div className="bell" ref={box}>
      <button className="round" aria-label={`Notifications${invites.length ? `, ${invites.length} new` : ''}`} aria-expanded={open} onClick={() => { setOpen(!open); refresh(); }}>
        <Icon name="bell" />
        {invites.length > 0 && <b className="count">{invites.length}</b>}
      </button>
      {open && (
        <div className="inbox" role="dialog" aria-label="Notifications">
          <h2>Notifications</h2>
          {invites.length === 0 && <p className="muted">Nothing new.</p>}
          {invites.map((i) => (
            <div key={i.token} className="invite">
              <p><strong>{i.from}</strong> invited you to the folder <strong>{i.folder}</strong>. {i.role === 'edit' ? 'You can edit it together.' : 'You can read it and copy it.'}</p>
              <div className="controls">
                <button className="primary" disabled={busy === i.token} onClick={() => respond(i, true)}>Accept</button>
                <button disabled={busy === i.token} onClick={() => respond(i, false)}>Decline</button>
              </div>
            </div>
          ))}
          {problem && <p className="error" role="alert">{problem}</p>}
        </div>
      )}
    </div>
  );
}
