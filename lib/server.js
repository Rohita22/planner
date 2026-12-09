// Shared by the server routes: who may use the AI
import { createClient } from '@supabase/supabase-js';

export const fail = (status, error) => Response.json({ error }, { status });

// Returns a refusal, or null when the caller may continue.
// With a folderId, people you shared your folder with may continue too.
export async function denied(request, folderId) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    // Without sign-in, only allow your own laptop
    const host = new URL(`http://${request.headers.get('host')}`).hostname;
    const local = process.env.NODE_ENV === 'development' && ['localhost', '127.0.0.1'].includes(host);
    return local ? null : fail(500, 'Sign-in is not set up.');
  }
  const token = (request.headers.get('authorization') || '').replace(/^Bearer /, '');
  if (!token) return fail(401, 'Please sign in again.');
  const { data } = await createClient(url, key).auth.getUser(token);
  if (!data?.user) return fail(401, 'Please sign in again.');
  const allowed = (process.env.ALLOWED_EMAIL || '').trim().toLowerCase();
  if (!allowed) return fail(500, 'Add ALLOWED_EMAIL to .env.local (or Vercel) with your sign-in email.');
  if (data.user.email?.toLowerCase() === allowed) return null;
  if (typeof folderId === 'string') {
    // Asked as that person, so the database decides what they can see
    const asThem = createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: access } = await asThem.rpc('folder_access', { folder: folderId });
    if (access?.role && access.owner?.toLowerCase() === allowed) return null;
  }
  return fail(403, 'This account cannot use the AI here.');
}
