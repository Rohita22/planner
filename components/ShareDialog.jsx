'use client';
// Who is on a folder; the owner invites, changes access and removes people
import { useEffect, useRef, useState } from 'react';
import { collaborators, folderAccess, shortName } from '@/lib/library';
import { usePlanner } from './PlannerContext';

export default function ShareDialog({ folder, onClose, onLeft }) {
  const { library } = usePlanner();
  const ref = useRef(null);
  const [role, setRole] = useState('edit');
  const [email, setEmail] = useState('');
  const [invites, setInvites] = useState([]);
  const [link, setLink] = useState('');
  const [note, setNote] = useState('');
  const owner = folderAccess(library.items, library.me, folder) === 'owner';
  const people = collaborators(library.items, folder.id);
  const local = typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname);

  const attempt = async (action) => {
    setNote('');
    try { await action(); } catch (e) { setNote(e.message); }
  };
  const refreshInvites = async () => setInvites(await library.invites(folder.id));

  useEffect(() => {
    if (!ref.current.open) ref.current.showModal();
    if (owner) attempt(refreshInvites);
  }, []);

  const create = () => attempt(async () => {
    const to = email.trim();
    const token = await library.createInvite(folder.id, role, to);
    const url = `${window.location.origin}/?invite=${token}`;
    setLink(url);
    setEmail('');
    await refreshInvites();
    const sent = to ? `Invite sent to ${to}. If they already have an account they see it in the app. ` : '';
    try { await navigator.clipboard.writeText(url); setNote(`${sent}Link copied: it works for one person${to ? ' (that email)' : ''}, and lets someone without an account join.`); } catch { setNote(`${sent}Copy the link below. It works for one person.`); }
  });

  return (
    <dialog ref={ref} className="share" onClose={onClose}>
      <h2>Share “{folder.name}”</h2>

      <h3>People</h3>
      <ul>
        {!owner && people[0] && <li><span>{people[0].owner_email}</span><small>Owner</small></li>}
        {owner && <li><span>You</span><small>Owner</small></li>}
        {people.map((p) => (
          <li key={p.user_id}>
            <span>{p.email}{p.user_id === library.me && ' (you)'}</span>
            {owner && p.folder_id === folder.id ? (
              <>
                <select value={p.role} aria-label={`Access for ${shortName(p.email)}`}
                  onChange={(e) => { const next = e.target.value; attempt(() => library.setRole(p.folder_id, p.user_id, next)); }}>
                  <option value="edit">Can edit</option>
                  <option value="view">View only</option>
                </select>
                <button className="danger" onClick={() => { if (confirm(`Remove ${p.email} from this folder?`)) attempt(() => library.removeMember(p.folder_id, p.user_id)); }}>Remove</button>
              </>
            ) : <small>{p.role === 'edit' ? 'Can edit' : 'View only'}{p.folder_id !== folder.id && ' (from a folder above)'}</small>}
          </li>
        ))}
        {owner && !people.length && <li><small>Nobody else yet.</small></li>}
      </ul>

      {owner ? (
        <>
          <h3>Invite someone</h3>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Their email (they get a notification in the app)" aria-label="Their email address" />
          <div className="controls">
            <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Access for the new person">
              <option value="edit">Can edit</option>
              <option value="view">View only</option>
            </select>
            <button className="primary" onClick={create}>{email.trim() ? 'Send invite' : 'Create invite link'}</button>
          </div>
          {link && <input className="link-box" readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} />}
          {local && <p className="muted">You are on your laptop’s copy. Create links on your online site, or the other person cannot open them.</p>}
          {invites.length > 0 && (
            <ul>
              {invites.filter((i) => new Date(i.expires_at) > new Date()).map((i) => (
                <li key={i.token}>
                  <span>{i.invitee_email || 'Link for one person'} · {i.role === 'edit' ? 'can edit' : 'view only'}</span>
                  <small>{i.declined_at ? 'Declined' : `until ${new Date(i.expires_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`}</small>
                  <button className="danger" onClick={() => attempt(async () => { await library.revokeInvite(i.token); setLink(''); await refreshInvites(); })}>{i.declined_at ? 'Remove' : 'Cancel'}</button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        people.some((p) => p.user_id === library.me && p.folder_id === folder.id) && (
          <button className="danger" onClick={() => { if (confirm('Leave this folder? You lose access to it.')) attempt(async () => { await library.removeMember(folder.id, library.me); onLeft(); }); }}>Leave folder</button>
        )
      )}

      {note && <p className="muted" role="status">{note}</p>}
      <div className="actions"><span className="spacer" /><button onClick={() => ref.current.close()}>Done</button></div>
    </dialog>
  );
}
