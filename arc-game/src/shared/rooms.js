// Room server logic. Storage is passed in, so the same code runs in the Supabase
// function and in the local dev server. All timing is judged by the server clock.
import { newGame, apply, actors, viewFor, cleanName } from './engine.js';
import { botAction, fallback } from './bot.js';

export const AWAY_MS = 25_000, RETURN_MS = 5 * 60_000, IDLE_MS = 120_000, BOT_MS = 900;
const LOBBY_MS = 2 * 3600_000;
const BOT_NAMES = ['Vega', 'Orion', 'Lyra', 'Atlas'];
const no = (msg, code = 'refused') => { throw Object.assign(new Error(msg), { code }); };
const int = (n, lo, hi, d) => (Number.isInteger(n) && n >= lo && n <= hi ? n : d);
const config = (c = {}) => ({ bots: int(c.bots, 0, 3, 0), level: int(c.level, 0, 2, 1), world: int(c.world, 0, 2, 0) });

// The name a player asked for, or their account name. A second "Raj" in the same room becomes "Raj 2".
function named(want, user, others) {
  const base = cleanName(want) || cleanName(user.name) || 'Player', used = new Set(others.map((m) => m.name.toLowerCase())); let n = base;
  for (let i = 2; used.has(n.toLowerCase()); i++) n = [...base].slice(0, 14).join('').trim() + ' ' + i; return n;
}
export const awayMs = (m, now) => (m.left_at ? now - m.left_at : Math.max(0, now - m.last_seen - AWAY_MS));
const isAway = (m, now) => m.forfeited || !!m.left_at || now - m.last_seen > AWAY_MS;

function describe(room, members, me, now, v) {
  const mine = members.find((m) => m.user_id === me);
  return {
    now,
    room: { id: room.id, code: room.code, status: room.status, config: room.config, host: room.host === me, version: room.version, idleAt: room.updated_at + IDLE_MS, seat: mine?.seat ?? -1, forfeited: !!mine?.forfeited,
      members: members.map((m) => ({ seat: m.seat, name: m.name, avatar: m.avatar, host: m.user_id === room.host, away: isAway(m, now), gone: m.forfeited || awayMs(m, now) > RETURN_MS, back: Math.max(0, RETURN_MS - awayMs(m, now)) })) },
    game: room.state && mine && v !== room.version ? viewFor(room.state, mine.seat) : null,
  };
}

// One AI step if a bot seat, an absent player or a player out of time owes a move.
function autoStep(room, members, now) {
  if (room.status !== 'playing') return false;
  const since = now - room.updated_at; if (since < BOT_MS) return false;
  const S = room.state, seat = actors(S).find((s) => {
    const m = members.find((x) => x.seat === s);
    return !m || isAway(m, now) || since > IDLE_MS;
  });
  if (seat == null) return false;
  const p = S.players[seat], human = !p.bot, view = viewFor(S, seat); if (human) view.players[seat].level = 2;
  try { apply(S, seat, botAction(view, seat)); } catch { apply(S, seat, fallback(S, seat)); }
  return true;
}

export async function handle(store, user, body, now = Date.now()) {
  const { op } = body ?? {};
  const save = async (room, patch) => {
    const next = { ...patch, version: room.version + 1, updated_at: now };
    if (!(await store.updateRoom(room.id, room.version, next))) no('The game moved on. Try again.', 'stale');
    Object.assign(room, next); await store.ping(room.id, room.version);
  };
  const finish = (room) => (room.state.phase === 'over' ? 'over' : 'playing');

  if (op === 'create') {
    await store.leaveLobbies(user.id);
    const room = await store.createRoom({ host: user.id, config: config(body.config), now });
    await store.addMember({ room_id: room.id, user_id: user.id, seat: 0, name: named(body.name, user, []), avatar: user.avatar, last_seen: now });
    return describe(room, await store.members(room.id), user.id, now);
  }

  if (op === 'join') {
    const code = String(body.code ?? '').replace(/\D/g, '');
    if (code.length !== 6) no('Enter the 6-digit room code');
    if ((await store.misses(user.id, now - 10 * 60_000)) >= 10) no('Too many wrong codes. Wait 10 minutes and try again.');
    const room = await store.roomByCode(code);
    if (!room || (room.status === 'lobby' && now - room.updated_at > LOBBY_MS)) { await store.miss(user.id, now); no('No room has that code'); }
    const members = await store.members(room.id), mine = members.find((m) => m.user_id === user.id);
    if (!mine) {
      if (room.status !== 'lobby') no('That game has already started');
      const seat = [0, 1, 2, 3].find((s) => !members.some((m) => m.seat === s));
      if (seat == null) no('That room is full');
      if (!(await store.addMember({ room_id: room.id, user_id: user.id, seat, name: named(body.name, user, members), avatar: user.avatar, last_seen: now }))) no('Someone took that seat. Try again.', 'stale');
      await store.ping(room.id, room.version);
      return describe(room, await store.members(room.id), user.id, now);
    }
    body = { op: 'sync', room: room.id };
    return handle(store, user, body, now);
  }

  // A game this player can still return to.
  if (op === 'active') {
    const r = await store.activeRoom(user.id); if (!r) return { room: null };
    const ms = await store.members(r.id), m = ms.find((x) => x.user_id === user.id);
    if (m.forfeited || (r.status === 'playing' && awayMs(m, now) > RETURN_MS) || (r.status === 'lobby' && now - r.updated_at > LOBBY_MS)) return { room: null };
    return { room: { id: r.id, code: r.code, status: r.status, back: RETURN_MS - awayMs(m, now) } };
  }

  const room = await store.room(String(body.room ?? '')); if (!room) no('This room has closed', 'closed');
  let members = await store.members(room.id); const mine = members.find((m) => m.user_id === user.id);
  if (!mine) no('You are not in this room', 'closed');

  if (op === 'leave') {
    if (room.status === 'lobby') {
      await store.removeMember(room.id, user.id);
      const rest = members.filter((m) => m !== mine);
      if (!rest.length) await store.deleteRoom(room.id); else await save(room, { host: room.host === user.id ? rest[0].user_id : room.host });
    } else if (!mine.left_at) { await store.touch(room.id, user.id, { left_at: now }); await store.ping(room.id, room.version); }
    return { ok: true };
  }

  // Everything below counts as being present, unless the five minutes ran out.
  if (room.status === 'playing' && !mine.forfeited && awayMs(mine, now) > RETURN_MS) { mine.forfeited = true; await store.touch(room.id, user.id, { forfeited: true }); }
  if (!mine.forfeited) {
    const returned = isAway(mine, now);
    if (returned || now - mine.last_seen > 4000) { await store.touch(room.id, user.id, { last_seen: now, left_at: null }); mine.last_seen = now; mine.left_at = null; }
    if (returned) await store.ping(room.id, room.version);
  }

  if (op === 'config') {
    if (room.host !== user.id || room.status !== 'lobby') no('Only the host can change this');
    await save(room, { config: config({ ...room.config, ...body.config }) });
  } else if (op === 'rename') {
    if (room.status !== 'lobby') no('You can change your name before the game starts');
    if (!cleanName(body.name)) no('Type a name first');
    mine.name = named(body.name, user, members.filter((m) => m !== mine)); await store.touch(room.id, user.id, { name: mine.name }); await store.ping(room.id, room.version);
  } else if (op === 'start') {
    if (room.host !== user.id) no('Only the host can start the game');
    if (room.status !== 'lobby') no('The game has already started');
    const seats = members.sort((a, b) => a.seat - b.seat), bots = Math.min(room.config.bots, 4 - seats.length);
    if (seats.length + bots < 2) no('You need at least two players. Add an AI or invite a friend.');
    const players = seats.map((m) => ({ name: m.name }));
    for (let i = 0; i < bots; i++) players.push({ name: named(BOT_NAMES[i], {}, players), bot: true, level: room.config.level });
    for (let i = 0; i < seats.length; i++) if (seats[i].seat !== i) { await store.touch(room.id, seats[i].user_id, { seat: i }); seats[i].seat = i; }
    await save(room, { status: 'playing', state: newGame(players.map((p, i) => ({ ...p, color: i })), store.seed()) });
  } else if (op === 'act') {
    if (room.status !== 'playing') no('The game is not running');
    if (mine.forfeited) no('An AI has taken over this seat');
    try { apply(room.state, mine.seat, body.action); } catch (e) { no(e.message); }
    await save(room, { state: room.state, status: finish(room) });
  } else if (op === 'sync') {
    if (autoStep(room, members, now)) {
      try { await save(room, { state: room.state, status: finish(room) }); } catch (e) {
        if (e.code !== 'stale') throw e;
        const fresh = await store.room(room.id); return describe(fresh, members, user.id, now, body.v);
      }
    }
  } else no('Unknown request');
  return describe(room, members, user.id, now, op === 'sync' ? body.v : undefined);
}
