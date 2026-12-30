import test from 'node:test';
import assert from 'node:assert/strict';
import { SAYS, handle, record } from '../src/shared/rooms.js';
import { memoryStore } from '../src/shared/memory.js';
import { actors, cards, points, viewFor, newGame, apply, sum } from '../src/shared/engine.js';
import { choose } from '../src/shared/bot.js';
import { advise, stats, playout } from '../src/shared/helper.js';

const A = { id: 'a', name: 'Asha' }, B = { id: 'b', name: 'Ben' }, C = { id: 'c', name: 'Cy' };
async function room(bots = 1) {
  const st = memoryStore(); let now = 1e6;
  const call = (u, b, dt = 0) => handle(st, u, b, (now += dt));
  const r = await call(A, { op: 'create', config: { bots } }); await call(B, { op: 'join', code: r.room.code });
  return { st, call, id: r.room.id, code: r.room.code, at: () => now };
}

test('create, join by code, start, and only the host starts', async () => {
  const { call, id, code } = await room();
  await assert.rejects(call(B, { op: 'start', room: id }), /host/);
  const g = await call(A, { op: 'start', room: id });
  assert.equal(g.game.players.length, 3); assert.equal(g.game.players[1].res, null);
  await assert.rejects(call(C, { op: 'join', code }), /already started/);
  await assert.rejects(call(C, { op: 'sync', room: id }), /not in this room/);
});

test('wrong codes are limited', async () => {
  const { call } = await room();
  for (let i = 0; i < 10; i++) await assert.rejects(call(C, { op: 'join', code: '000000' }), /No room/);
  await assert.rejects(call(C, { op: 'join', code: '000000' }), /Too many/);
});

test('AI covers a leaver, who can return within 5 minutes but not after', async () => {
  const { call, id, st } = await room(0); await call(A, { op: 'start', room: id });
  await call(B, { op: 'leave', room: id });
  let moved = 0;
  for (let i = 0; i < 60; i++) {
    const S = (await st.room(id)).state;
    if (actors(S).includes(0)) await call(A, { op: 'act', room: id, action: choose(viewFor(S, 0), 0) }, 1000);
    else { const v = S.v; await call(A, { op: 'sync', room: id }, 1000); if ((await st.room(id)).state.v > v) moved++; }
  }
  assert.ok(moved > 5, 'AI played for B: ' + moved);
  let r = await call(A, { op: 'sync', room: id }); assert.equal(r.room.members[1].away, true); assert.ok(r.room.members[1].back < 300000);
  assert.ok((await call(B, { op: 'active' })).room);
  r = await call(B, { op: 'sync', room: id }); assert.equal(r.room.forfeited, false); assert.equal(r.room.members[1].away, false); assert.ok(r.game.players[1].res);
  await call(B, { op: 'leave', room: id });
  for (let i = 0; i < 31; i++) await call(A, { op: 'sync', room: id }, 10000);
  assert.equal((await call(B, { op: 'active' })).room, null);
  r = await call(B, { op: 'sync', room: id }); assert.equal(r.room.forfeited, true);
  await assert.rejects(call(B, { op: 'act', room: id, action: { t: 'roll' } }), /AI has taken over/);
});

test('a stale AI step cannot double-apply', async () => {
  const { call, id, st } = await room(2); await call(A, { op: 'start', room: id }); await call(B, { op: 'leave', room: id });
  for (let i = 0; i < 40; i++) {
    const before = (await st.room(id)).state;
    if (actors(before).includes(0)) { await call(A, { op: 'act', room: id, action: choose(viewFor(before, 0), 0) }, 1000); continue; }
    await Promise.all([call(A, { op: 'sync', room: id }, 1000), call(A, { op: 'sync', room: id }), call(A, { op: 'sync', room: id })]);
    assert.equal((await st.room(id)).state.v, before.v + 1);
  }
});

test('helper advice is always a legal move, and odds add up', () => {
  for (let g = 0; g < 25; g++) {
    const S = newGame([0, 1, 2].map((i) => ({ name: 'P' + i, color: i, bot: true, level: 2 })), g * 31 + 1); let k = 0;
    while (S.phase !== 'over' && k++ < 4000) {
      const s = actors(S)[0], V = viewFor(S, s), a = advise(V);
      assert.ok(a.title && a.act, 'no advice in ' + S.phase); assert.ok(!/undefined|NaN/.test(JSON.stringify(a)), JSON.stringify(a)); stats(V);
      a.others.forEach((o) => apply(structuredClone(S), s, o.act));
      if (k % 60 === 0) assert.ok(playout(V) >= 0);
      apply(S, s, a.act);
    }
    assert.equal(S.phase, 'over');
    assert.ok(cards(S.players[0]) >= 0 && sum(S.rolls) > 0);
  }
});

test('closing the tab counts as leaving after 25 seconds, and an idle turn is played after 2 minutes', async () => {
  const { call, id, st } = await room(0); await call(A, { op: 'start', room: id });
  let r = await call(A, { op: 'sync', room: id }, 10_000); assert.equal(r.room.members[1].away, false);
  r = await call(A, { op: 'sync', room: id }, 16_000); assert.equal(r.room.members[1].away, true);
  r = await call(B, { op: 'sync', room: id }, 60_000); assert.equal(r.room.members[1].away, false); assert.equal(r.room.forfeited, false);
  const both = async (dt) => { await call(A, { op: 'sync', room: id }, dt); await call(B, { op: 'sync', room: id }); };
  // The idle clock runs from the last move, and who starts is random, so begin from a real move.
  await both(1000); const S = (await st.room(id)).state, s = actors(S)[0];
  await call([A, B][s], { op: 'act', room: id, action: choose(viewFor(S, s), s) });
  const v = (await st.room(id)).state.v; for (let i = 0; i < 11; i++) await both(10_000);
  assert.equal((await st.room(id)).state.v, v); await both(10_000); await both(10_000); assert.ok((await st.room(id)).state.v > v);
});

test('players choose their own names, kept tidy and different from each other', async () => {
  const st = memoryStore(), call = (u, b) => handle(st, u, b, 1e6);
  let r = await call(A, { op: 'create', name: '  Star\u202e   Lord\n', config: { bots: 1 } }); const id = r.room.id, names = (x) => x.room.members.map((m) => m.name);
  assert.deepEqual(names(r), ['Star Lord']);
  r = await call(B, { op: 'join', code: r.room.code, name: 'star lord' }); assert.deepEqual(names(r), ['Star Lord', 'star lord 2']);
  r = await call(B, { op: 'rename', room: id, name: 'Vega' }); assert.deepEqual(names(r), ['Star Lord', 'Vega']);
  await assert.rejects(call(B, { op: 'rename', room: id, name: ' \u200b ' }), /Type a name/);
  await assert.rejects(call(C, { op: 'rename', room: id, name: 'Nope' }), /not in this room/);
  r = await call(A, { op: 'rename', room: id, name: 'अभिषेक राज सिंह बहुत लंबा नाम' }); assert.ok([...names(r)[0]].length <= 16);
  r = await call(A, { op: 'start', room: id }); assert.deepEqual(r.game.players.slice(1).map((p) => p.name), ['Vega', 'Vega 2']);
  await assert.rejects(call(B, { op: 'rename', room: id, name: 'Late' }), /before the game starts/);
  const plain = await call(C, { op: 'create' }); assert.deepEqual(names(plain), ['Cy']);
});

// Plays a started room to the end with the AI making everyone's choices.
async function finish(r, people) {
  for (let i = 0; i < 6000; i++) { const x = await r.st.room(r.id); if (x.status === 'over') return x; const s = actors(x.state)[0]; if (people[s]) await r.call(people[s], { op: 'act', room: r.id, action: choose({ ...viewFor(x.state, s), players: viewFor(x.state, s).players.map((p) => ({ ...p, level: 2 })) }, s) }, 200); else await r.call(people[0], { op: 'sync', room: r.id }, 1000); for (const p of people) await r.call(p, { op: 'sync', room: r.id }); }
  throw new Error('The game never ended');
}

test('a rematch brings the group back to one new room, even when two people ask at once', async () => {
  const r = await room(1); await assert.rejects(r.call(A, { op: 'rematch', room: r.id }), /still going/);
  await r.call(A, { op: 'start', room: r.id }); await assert.rejects(r.call(B, { op: 'rematch', room: r.id }), /still going/); await finish(r, [A, B]);
  await assert.rejects(r.call(C, { op: 'rematch', room: r.id }), /not in this room/);
  const [a, b] = await Promise.all([r.call(A, { op: 'rematch', room: r.id }), r.call(B, { op: 'rematch', room: r.id })]);
  assert.equal(a.room.id, b.room.id); assert.notEqual(a.room.id, r.id); assert.equal(a.room.status, 'lobby'); assert.equal(a.room.config.bots, 1);
  const again = await r.call(A, { op: 'rematch', room: r.id }); assert.equal(again.room.id, a.room.id);
  assert.deepEqual(again.room.members.map((m) => [m.seat, m.name]).sort(), [[0, 'Asha'], [1, 'Ben']]);
  const host = again.room.host ? A : B; await r.call(host, { op: 'start', room: a.room.id }); assert.equal((await r.call(A, { op: 'sync', room: a.room.id })).game.players.length, 3);
});

test('a rematch nobody waited in can be asked for again', async () => {
  const r = await room(0); await r.call(A, { op: 'start', room: r.id }); await finish(r, [A, B]);
  const one = await r.call(A, { op: 'rematch', room: r.id }); assert.equal((await r.call(B, { op: 'sync', room: r.id })).room.config.by, 'Asha');
  await r.call(A, { op: 'leave', room: one.room.id }); const two = await r.call(B, { op: 'rematch', room: r.id });
  assert.notEqual(two.room.id, one.room.id); assert.equal(two.room.host, true); assert.equal(two.room.members[0].seat, 1);
});

test('reactions reach the room as numbers, one at a time, and only from members', async () => {
  const heard = [], st = memoryStore(undefined, (_, x) => heard.push(x)); let now = 1e6; const call = (u, b, dt = 0) => handle(st, u, b, (now += dt));
  const r = await call(A, { op: 'create' }), id = r.room.id; await call(B, { op: 'join', code: r.room.code });
  await call(B, { op: 'react', room: id, say: SAYS - 1 }); assert.deepEqual(heard, [{ seat: 1, say: SAYS - 1 }]);
  await assert.rejects(call(B, { op: 'react', room: id, say: 0 }), /One at a time/); await call(A, { op: 'react', room: id, say: 0 }); await call(B, { op: 'react', room: id, say: 0 }, 1300);
  for (const say of [SAYS, -1, '1', 'hello', null]) await assert.rejects(call(A, { op: 'react', room: id, say }, 2000), /Unknown/);
  await assert.rejects(call(C, { op: 'react', room: id, say: 1 }), /not in this room/); assert.equal(heard.length, 3);
});

test('finished games are kept once, and add up to a record against each friend', async () => {
  const r = await room(1); assert.equal((await r.call(A, { op: 'history' })).history.played, 0);
  await r.call(A, { op: 'start', room: r.id }); const end = await finish(r, [A, B]); await r.call(A, { op: 'sync', room: r.id });
  const h = (await r.call(A, { op: 'history' })).history; assert.equal(h.played, 1); assert.equal(h.won, +(end.state.winner === 0)); assert.equal(h.games[0].ais, 1); assert.equal(h.games[0].points, points(end.state, 0)); assert.deepEqual(h.friends.map((f) => f.name), ['Ben']);
  assert.equal((await r.call(C, { op: 'history' })).history.played, 0); assert.ok(!JSON.stringify(h).includes('user_id'));
  const g = (id, at, who) => ['a', 'b', 'c'].map((u) => ({ game_id: id, user_id: u, ended_at: at, name: u.toUpperCase() + at, points: 5, won: u === who, turns: 9, ais: 0 }));
  const x = record('a', [...g(1, 1, 'a'), ...g(2, 2, 'a'), ...g(3, 3, 'b'), ...g(4, 4, 'a')]);
  assert.deepEqual([x.played, x.won, x.streak, x.best], [4, 3, 1, 2]); assert.deepEqual(x.friends.find((f) => f.name === 'B4'), { name: 'B4', played: 4, mine: 3, theirs: 1 });
});
