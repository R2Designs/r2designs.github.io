// Sign-in and room requests. `npm run dev` with ?dev=Name uses the local room server.
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { track } from './track.js';
import { isOwner } from './shared/owner.js';

const params = new URLSearchParams(location.search); let back = params.has('code'); // just returned from Google
export const devName = import.meta.env.DEV ? params.get('dev') : null;
const sb = devName ? null : createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { flowType: 'pkce' } });

// An invite is remembered for this tab and taken out of the address, so the room code goes no further.
if (params.has('room')) { sessionStorage.arcInvite = params.get('room').replace(/\D/g, '').slice(0, 6); const u = new URL(location.href); u.searchParams.delete('room'); history.replaceState(null, '', u); }
export const invite = { get: () => sessionStorage.arcInvite || '', clear: () => { delete sessionStorage.arcInvite; } };
export const inviteLink = (code) => { const u = new URL(location.origin + location.pathname); u.searchParams.set('room', code); return u.href; };

const person = (u) => u && { id: u.id, name: u.user_metadata?.full_name || u.user_metadata?.name || 'Player', avatar: u.user_metadata?.avatar_url || null };
export function watchUser(cb) {
  if (devName) { cb({ id: 'dev-' + devName, name: devName, avatar: null }); return () => {}; }
  const { data } = sb.auth.onAuthStateChange((_e, s) => { if (back && s) { back = false; track('login', { method: 'Google' }); } cb(person(s?.user) ?? null); }); return () => data.subscription.unsubscribe();
}
// Whether the signed-in account is the owner's. In rooms the server checks this again for itself.
export async function amOwner() {
  if (devName) return devName === 'Owner';
  const { data } = await sb.auth.getSession(); return !!data.session && isOwner(data.session.user.email);
}
export async function signIn() {
  const s = await fetch(SUPABASE_URL + '/auth/v1/settings', { headers: { apikey: SUPABASE_KEY } }).then((r) => r.json()).catch(() => null);
  if (!s) throw new Error('Could not reach the sign-in service. Check your connection and try again.');
  if (!s.external?.google) throw new Error('Google sign-in is not switched on yet. You can still play against AI.');
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } }); if (error) throw error;
}
// Only this device: the default would also log the player out of their phone, tablet and any game in progress.
export const signOut = () => sb?.auth.signOut({ scope: 'local' });

export async function call(body) {
  let data;
  if (devName) data = await fetch('/api/arc', { method: 'POST', headers: { 'x-dev-user': encodeURIComponent(devName) }, body: JSON.stringify(body) }).then((r) => r.json());
  else { const r = await sb.functions.invoke('arc', { body }); if (r.error) throw Object.assign(new Error('Connection lost. Trying again.'), { code: 'net' }); data = r.data; }
  if (data?.error) throw Object.assign(new Error(data.error), { code: data.code }); return data;
}
export function listen(id, cb, onSay) {
  if (devName) { let from = null; const t = setInterval(async () => { cb(); const d = await fetch(`/api/arc-said?room=${id}&from=${from ?? ''}`).then((r) => r.json()).catch(() => null); if (d) { from = d.at; d.said.forEach(onSay); } }, 600); return () => clearInterval(t); }
  const ch = sb.channel('arc-' + id).on('broadcast', { event: 'v' }, cb).on('broadcast', { event: 'say' }, (m) => onSay(m.payload)).subscribe(); return () => sb.removeChannel(ch);
}
