// Room server logic. Storage is passed in, so the same code runs in the Supabase
// function and in the local dev server. All timing is judged by the server clock.
import { newGame, apply, actors, points, viewFor, peekFor, cleanName } from './engine.js';
import { botAction, fallback } from './bot.js';

export const AWAY_MS = 25_000, RETURN_MS = 5 * 60_000, IDLE_MS = 120_000, BOT_MS = 900;
const LOBBY_MS = 2 * 3600_000, SAY_MS = 1200;
export const SAYS = 14; // how many quick reactions there are; `SAY` in src/ui/Say.jsx lists them
const spoke = new Map(); // who reacted when, to stop floods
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

// Super AI sees every hand. Only the owner may ask, and only in a room no other person has a seat in, even one who left.
const mayPeek = (user, body, members) => user.owner === true && body?.peek === true && members.length === 1 && members[0].user_id === user.id;

function describe(room, members, me, now, v, peek = false) {
  const mine = members.find((m) => m.user_id === me);
  return {
    now,
    room: { id: room.id, code: room.code, status: room.status, config: room.config, host: room.host === me, version: room.version, idleAt: room.updated_at + IDLE_MS, seat: mine?.seat ?? -1, forfeited: !!mine?.forfeited, ...(peek && { peek }),
      members: members.map((m) => ({ seat: m.seat, name: m.name, avatar: m.avatar, host: m.user_id === room.host, away: isAway(m, now), gone: m.forfeited || awayMs(m, now) > RETURN_MS, back: Math.max(0, RETURN_MS - awayMs(m, now)) })) },
    game: room.state && mine && v !== room.version ? (peek ? peekFor : viewFor)(room.state, mine.seat) : null,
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

// One line per person who was in the game. AI players are only counted.
function results(room, members, now) {
  const S = room.state, people = members.filter((m) => S.players[m.seat]);
  return people.map((m) => ({ game_id: room.id, user_id: m.user_id, ended_at: now, name: m.name, points: points(S, m.seat), won: S.winner === m.seat && !m.forfeited, turns: S.turnNo, ais: S.players.length - people.length }));
}
// Everything the match history screen shows. `all` holds every person's line for the games `me` was in.
export function record(me, all) {
  const own = all.filter((r) => r.user_id === me).sort((a, b) => b.ended_at - a.ended_at), foes = new Map(), by = new Map(); let run = 0, best = 0, streak = 0;
  for (const r of all) by.set(r.game_id, [...(by.get(r.game_id) ?? []), r]);
  for (const r of [...own].reverse()) { run = r.won ? run + 1 : 0; best = Math.max(best, run); } streak = run;
  const games = own.map((r) => ({ at: r.ended_at, won: r.won, points: r.points, turns: r.turns, ais: r.ais, others: by.get(r.game_id).filter((o) => o !== r).map((o) => ({ name: o.name, points: o.points, won: o.won })) }));
  for (const r of own) for (const o of by.get(r.game_id)) if (o !== r) { const f = foes.get(o.user_id) ?? { name: o.name, played: 0, mine: 0, theirs: 0 }; f.played++; f.mine += r.won; f.theirs += o.won; foes.set(o.user_id, f); } // newest first, so the latest name is kept
  return { played: own.length, won: own.filter((r) => r.won).length, streak, best, friends: [...foes.values()].sort((a, b) => b.played - a.played).slice(0, 20), games: games.slice(0, 20) };
}

export async function handle(store, user, body, now = Date.now()) {
  const { op } = body ?? {};
  const save = async (room, patch) => {
    const next = { ...patch, version: room.version + 1, updated_at: now };
    if (!(await store.updateRoom(room.id, room.version, next))) no('The game moved on. Try again.', 'stale');
    Object.assign(room, next);
    // A history problem must never spoil the end of a game.
    if (patch.status === 'over') await store.saveResults(results(room, members, now)).catch((e) => console.error('results', e));
    await store.ping(room.id, room.version);
  };
  let members;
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

  if (op === 'history') return { history: record(user.id, await store.results(user.id)) };

  const room = await store.room(String(body.room ?? '')); if (!room) no('This room has closed', 'closed');
  members = await store.members(room.id); const mine = members.find((m) => m.user_id === user.id);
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
  } else if (op === 'react') {
    if (int(body.say, 0, SAYS - 1, -1) < 0) no('Unknown reaction');
    const k = room.id + user.id; if (now - (spoke.get(k) ?? 0) < SAY_MS) no('One at a time'); if (spoke.size > 500) spoke.clear(); spoke.set(k, now);
    await store.say(room.id, { seat: mine.seat, say: body.say }); return { ok: true };
  } else if (op === 'rematch') {
    if (room.status !== 'over') no('This game is still going');
    // The first person to ask opens a new room and leaves its address on the old one. Everyone else follows it.
    for (let i = 0; i < 4; i++) {
      const old = i ? await store.room(room.id) : room, next = old.config.next && (await store.room(old.config.next));
      if (next && next.status !== 'over' && !(next.status === 'lobby' && now - next.updated_at > LOBBY_MS)) {
        const there = await store.members(next.id); if (there.some((m) => m.user_id === user.id)) return handle(store, user, { op: 'sync', room: next.id }, now);
        if (next.status !== 'lobby') no('They have already started the next game');
        const seat = [mine.seat, 0, 1, 2, 3].find((s) => !there.some((m) => m.seat === s)); if (seat == null) no('That room is full');
        if (!(await store.addMember({ room_id: next.id, user_id: user.id, seat, name: named(mine.name, user, there), avatar: user.avatar, last_seen: now }))) continue;
        await store.ping(next.id, next.version); return describe(next, await store.members(next.id), user.id, now);
      }
      await store.leaveLobbies(user.id);
      const fresh = await store.createRoom({ host: user.id, config: config(old.config), now }), patch = { config: { ...old.config, next: fresh.id, by: mine.name }, version: old.version + 1, updated_at: now };
      if (!(await store.updateRoom(old.id, old.version, patch))) { await store.deleteRoom(fresh.id); continue; } // someone else asked first
      await store.addMember({ room_id: fresh.id, user_id: user.id, seat: mine.seat, name: mine.name, avatar: user.avatar, last_seen: now });
      await store.ping(old.id, patch.version); return describe(fresh, await store.members(fresh.id), user.id, now);
    }
    no('Could not open the rematch. Try again.', 'stale');
  } else if (op === 'sync') {
    if (autoStep(room, members, now)) {
      try { await save(room, { state: room.state, status: finish(room) }); } catch (e) {
        if (e.code !== 'stale') throw e;
        const fresh = await store.room(room.id); return describe(fresh, members, user.id, now, body.v, mayPeek(user, body, members));
      }
    }
  } else no('Unknown request');
  return describe(room, members, user.id, now, op === 'sync' ? body.v : undefined, mayPeek(user, body, members));
}
