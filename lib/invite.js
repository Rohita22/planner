// An invite link is remembered until it is accepted or dismissed, even across sign-up
const KEY = 'planner.invite';

export function captureInvite() {
  const url = new URL(window.location.href);
  const token = url.searchParams.get('invite');
  if (!token) return;
  if (/^[0-9a-f-]{36}$/i.test(token)) localStorage.setItem(KEY, token);
  url.searchParams.delete('invite');
  window.history.replaceState(window.history.state, '', url);
}

export const pendingInvite = () => localStorage.getItem(KEY);
export const clearInvite = () => localStorage.removeItem(KEY);
