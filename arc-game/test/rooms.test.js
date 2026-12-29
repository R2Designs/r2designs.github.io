import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../src/shared/rooms.js';
import { memoryStore } from '../src/shared/memory.js';
import { actors, cards, viewFor, newGame, apply, sum } from '../src/shared/engine.js';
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
