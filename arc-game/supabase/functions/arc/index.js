// Arc room server: checks who is calling, then runs the shared room logic on Postgres.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handle } from './rooms.js';
import { isOwner } from './owner.js';

const URL_ = Deno.env.get('SUPABASE_URL'), KEY = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')).default;
const db = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const ok = ({ data, error }) => { if (error) throw error; return data; };
const UUID = /^[0-9a-f-]{36}$/i;
const rooms = () => db.from('arc_rooms'), members = () => db.from('arc_members');

const cast = (id, event, payload) => fetch(URL_ + '/realtime/v1/api/broadcast', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ topic: 'arc-' + id, event, payload, private: false }] }) }).then((r) => r.body?.cancel()).catch(() => {});

const store = {
  seed: () => crypto.getRandomValues(new Int32Array(1))[0],
  // The ping carries only a version number; players then fetch their own view.
  ping: (id, v) => cast(id, 'v', { v }),
  // A quick reaction: a seat and the number of a ready-made phrase, never typed text.
  say: (id, x) => cast(id, 'say', x),
  saveResults: async (l) => { ok(await db.from('arc_results').upsert(l, { onConflict: 'game_id,user_id', ignoreDuplicates: true })); },
  results: async (u) => {
    const ids = ok(await db.from('arc_results').select('game_id').eq('user_id', u).order('ended_at', { ascending: false }).limit(500)).map((r) => r.game_id), parts = [];
    for (let i = 0; i < ids.length; i += 100) parts.push(db.from('arc_results').select('*').in('game_id', ids.slice(i, i + 100)));
    return (await Promise.all(parts)).flatMap(ok);
  },
  room: async (id) => (UUID.test(id) ? ok(await rooms().select('*').eq('id', id).maybeSingle()) : null),
  roomByCode: async (code) => ok(await rooms().select('*').eq('code', code).neq('status', 'over').maybeSingle()),
  createRoom: async ({ host, config, now }) => {
    await rooms().delete().lt('updated_at', now - 2 * 86400_000);
    await db.from('arc_misses').delete().lt('at', now - 86400_000);
    for (let i = 0; ; i++) {
      const code = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
      const { data, error } = await rooms().insert({ code, host, config, updated_at: now }).select().single();
      if (data) return data; if (error.code !== '23505' || i > 5) throw error;
    }
  },
  updateRoom: async (id, v, patch) => ok(await rooms().update(patch).eq('id', id).eq('version', v).select('id')).length === 1,
  deleteRoom: async (id) => { ok(await rooms().delete().eq('id', id)); },
  members: async (id) => ok(await members().select('*').eq('room_id', id).order('seat')),
  addMember: async (m) => { const { error } = await members().insert(m); if (error && error.code !== '23505') throw error; return !error; },
  removeMember: async (id, u) => { ok(await members().delete().eq('room_id', id).eq('user_id', u)); },
  touch: async (id, u, patch) => { ok(await members().update(patch).eq('room_id', id).eq('user_id', u)); },
  leaveLobbies: async (u) => {
    ok(await rooms().delete().eq('host', u).eq('status', 'lobby'));
    const l = ok(await members().select('room_id, arc_rooms!inner(status)').eq('user_id', u).eq('arc_rooms.status', 'lobby'));
    for (const m of l) ok(await members().delete().eq('room_id', m.room_id).eq('user_id', u));
  },
  activeRoom: async (u) => {
    const l = ok(await members().select('arc_rooms!inner(id, code, status, updated_at)').eq('user_id', u).eq('forfeited', false).neq('arc_rooms.status', 'over'));
    return l.map((m) => m.arc_rooms).sort((a, b) => b.updated_at - a.updated_at)[0] ?? null;
  },
  misses: async (u, since) => { const { count, error } = await db.from('arc_misses').select('id', { count: 'exact', head: true }).eq('user_id', u).gt('at', since); if (error) throw error; return count ?? 0; },
  miss: async (u, at) => { ok(await db.from('arc_misses').insert({ user_id: u, at })); },
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
    const { data } = await db.auth.getUser(token);
    if (!data?.user) return reply({ error: 'Sign in to play with friends', code: 'auth' }, 401);
    const u = data.user, meta = u.user_metadata ?? {}, pic = meta.avatar_url;
    const user = { id: u.id, name: String(meta.full_name || meta.name || 'Player').slice(0, 24), avatar: typeof pic === 'string' && pic.startsWith('https://') ? pic.slice(0, 400) : null,
      owner: u.app_metadata?.provider === 'google' && (await isOwner(u.email)) };
    return reply(await handle(store, user, await req.json()));
  } catch (e) {
    if (e.code && ['refused', 'stale', 'closed'].includes(e.code)) return reply({ error: e.message, code: e.code });
    console.error(e); return reply({ error: 'Something went wrong. Try again.', code: 'error' });
  }
});
