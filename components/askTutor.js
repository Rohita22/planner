'use client';
// Sends the chosen materials to the tutor
import { supabase } from '@/lib/supabase';

const base64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.split(',')[1]);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

export default async function askTutor(library, materials, body) {
  const sent = [];
  for (const m of materials) {
    if (m.text !== undefined) sent.push({ name: m.name, text: m.text });
    else {
      const url = await library.link(m.path);
      // Signed in: the server downloads from storage. Otherwise send the file itself.
      sent.push(supabase ? { name: m.name, mime: m.mime, url } : { name: m.name, mime: m.mime, data: await base64(await (await fetch(url)).blob()) });
    }
  }
  const token = supabase && (await supabase.auth.getSession()).data.session?.access_token;
  const res = await fetch('/api/tutor', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify({ ...body, materials: sent }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || (res.status === 504 ? 'That took too long. Try fewer materials.' : `Request failed (${res.status})`));
  return json;
}
