'use client';
import { useEffect, useState } from 'react';
import { clearInvite, pendingInvite } from '@/lib/invite';
import { supabase } from '@/lib/supabase';

// Accounts can only be created from an invite link
export default function SignIn({ brand }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState(null); // { token, folder, from, role }
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const token = pendingInvite();
    if (!token) return;
    supabase.rpc('invite_info', { invite: token }).then(({ data, error: failed }) => {
      if (failed) return;
      if (data) { setInvite({ token, ...data }); setCreating(true); }
      else { clearInvite(); setError('That invite link has expired or was already used.'); }
    });
  }, []);

  async function submit(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const account = { email: form.get('email'), password: form.get('password') };
    setBusy(true);
    setError('');
    const { data, error: failed } = creating
      ? await supabase.auth.signUp({ ...account, options: { data: { invite: invite.token } } })
      : await supabase.auth.signInWithPassword(account);
    if (failed) {
      setError(/database error saving/i.test(failed.message)
        ? 'That invite link cannot create an account. It may already be used: ask for a new one.'
        : failed.message);
    } else if (creating && !data.session) {
      setError('Account created. Confirm it from your email, then sign in here.');
      setCreating(false);
    }
    setBusy(false);
  }

  return (
    <div className="signin">
      {brand}
      <div className="card">
        {invite && (
          <p className="invited">
            <strong>{invite.from}</strong> invited you to the folder <strong>{invite.folder}</strong>
            {invite.role === 'edit' ? ' to work on it together.' : ' to read and copy.'}
          </p>
        )}
        <form onSubmit={submit}>
          <label>Email<input name="email" type="email" autoComplete="username" required key={invite?.to} defaultValue={creating ? invite?.to || '' : ''} readOnly={creating && !!invite?.to} /></label>
          <label>{creating ? 'Choose a password' : 'Password'}
            <input name="password" type="password" minLength={creating ? 8 : undefined}
              autoComplete={creating ? 'new-password' : 'current-password'} required />
          </label>
          {error && <p className="error">{error}</p>}
          <button className="primary" disabled={busy}>{creating ? 'Create account' : 'Sign in'}</button>
        </form>
        {invite && (
          <button className="switch" onClick={() => { setCreating(!creating); setError(''); }}>
            {creating ? 'I already have an account' : 'Create a new account'}
          </button>
        )}
      </div>
    </div>
  );
}
