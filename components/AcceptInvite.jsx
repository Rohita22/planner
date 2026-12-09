'use client';
// Asks whether to join the folder from an invite link
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { clearInvite, pendingInvite } from '@/lib/invite';
import { supabase } from '@/lib/supabase';
import { usePlanner } from './PlannerContext';

export default function AcceptInvite() {
  const { library } = usePlanner();
  const router = useRouter();
  const ref = useRef(null);
  const [invite, setInvite] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const token = supabase && pendingInvite();
    if (!token) return;
    supabase.rpc('invite_info', { invite: token }).then(({ data, error: failed }) => {
      if (failed) return; // offline: ask again next visit
      setInvite(data ? { token, ...data } : { gone: true });
    });
  }, []);

  useEffect(() => { if (invite && !ref.current.open) ref.current.showModal(); }, [invite]);

  if (!invite) return null;
  const dismiss = () => { clearInvite(); setInvite(null); };

  async function accept() {
    setBusy(true);
    try {
      const folderId = await library.acceptInvite(invite.token);
      dismiss();
      router.push(`/notes?folder=${folderId}`);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className="ask" onClose={dismiss}>
      <h2>{invite.gone ? 'Invite not available' : `Join “${invite.folder}”?`}</h2>
      <p className="muted">
        {invite.gone ? 'This link has expired or was already used. Ask for a new one.'
          : `${invite.from} shared this folder with you. ${invite.role === 'edit' ? 'You can both add and edit things in it.' : 'You can read it and make your own copy.'}`}
      </p>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <span className="spacer" />
        <button onClick={() => ref.current.close()}>{invite.gone || error ? 'Close' : 'Not now'}</button>
        {!invite.gone && !error && <button className="primary" disabled={busy} onClick={accept}>Accept</button>}
      </div>
    </dialog>
  );
}
