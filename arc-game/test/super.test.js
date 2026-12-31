import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../src/shared/rooms.js';
import { memoryStore } from '../src/shared/memory.js';
import { DEV_COUNT, actors, apply, newGame, peekFor, sum, viewFor } from '../src/shared/engine.js';
import { choose } from '../src/shared/bot.js';
import { advise, dress, guess } from '../src/shared/helper.js';
import { best, options } from '../src/shared/super.js';
import { isOwner } from '../src/shared/owner.js';

const O = { id: 'o', name: 'Owner', owner: true }, B = { id: 'b', name: 'Ben' };
const mk = (seed) => newGame([0, 1, 2, 3].map((i) => ({ name: 'P' + i, color: i, bot: i > 0, level: 2 })), seed);
const setup = () => { const st = memoryStore(); let now = 1e6; return { st, call: (u, b, dt = 0) => handle(st, u, b, (now += dt)) }; };
const hidden = (g) => g.players.every((p, i) => i === g.me || (p.res === null && p.dev === null && p.fresh === null));

test('only the owner is recognised', async () => { for (const e of ['', null, undefined, 'someone@example.com']) assert.equal(await isOwner(e), false); });

test('the owner sees every hand when alone with AI, and only when asking', async () => {
  const { call } = setup(), r = await call(O, { op: 'create', config: { bots: 2 } }), room = r.room.id;
  assert.ok(hidden((await call(O, { op: 'start', room })).game));
  const p = await call(O, { op: 'sync', room, peek: true }); assert.equal(p.room.peek, true); assert.ok(p.game.players.every((x) => x.res)); assert.equal(p.game.deck, undefined); assert.equal(p.game.seed, undefined);
  const n = await call(O, { op: 'sync', room }); assert.equal(n.room.peek, undefined); assert.ok(hidden(n.game));
});

test('nobody else can peek', async () => {
  const { call } = setup(), r = await call(B, { op: 'create', config: { bots: 2 } }), room = r.room.id; await call(B, { op: 'start', room });
  for (const u of [B, { ...B, owner: false }, { ...B, owner: 'true' }]) assert.ok(hidden((await call(u, { op: 'sync', room, peek: true, owner: true })).game));
});

test('the owner can enable Super AI in a live multiplayer room, then turn it off', async () => {
  const { call } = setup(), r = await call(O, { op: 'create', config: { bots: 1 } }), room = r.room.id; await call(B, { op: 'join', code: r.room.code });
  const start = await call(O, { op: 'start', room }); assert.ok(hidden(start.game));
  const on = await call(O, { op: 'sync', room, v: 0, peek: true });
  assert.equal(on.room.version, start.room.version); assert.equal(on.room.peek, true);
  assert.ok(on.game.players.every((p) => p.res && p.dev && p.fresh));
  assert.equal(on.game.deck, undefined); assert.equal(on.game.seed, undefined);
  for (const extra of [{}, { peek: false }, { peek: 'true' }]) {
    const off = await call(O, { op: 'sync', room, v: 0, ...extra });
    assert.equal(off.room.peek, undefined); assert.ok(hidden(off.game));
  }
  const other = await call(B, { op: 'sync', room, peek: true, owner: true });
  assert.equal(other.room.peek, undefined); assert.ok(hidden(other.game));
  await call(B, { op: 'leave', room });
  const left = await call(O, { op: 'sync', room, peek: true });
  assert.equal(left.room.peek, true); assert.ok(left.game.players.every((p) => p.res));
});

test('Super AI is available to the owner as a guest, never to a non-member', async () => {
  const { call } = setup(), r = await call(B, { op: 'create' }), room = r.room.id;
  await assert.rejects(call(O, { op: 'sync', room, peek: true }), /not in this room/);
  await call(O, { op: 'join', code: r.room.code }); await call(B, { op: 'start', room });
  const on = await call(O, { op: 'sync', room, peek: true });
  assert.equal(on.room.host, false); assert.equal(on.room.peek, true);
  assert.ok(on.game.players.every((p) => p.res));
  assert.ok(hidden((await call(B, { op: 'sync', room, peek: true })).game));
});

test('peeked games keep the real hands and every card in play', () => {
  for (let seed = 0; seed < 12; seed++) {
    const S = mk(seed); for (let k = 0; k < 120 && S.phase !== 'over'; k++) { const s = actors(S)[0]; apply(S, s, choose(viewFor(S, s), s)); }
    if (S.phase === 'over') continue;
    for (const V of [peekFor(S, 0), viewFor(S, 0)]) {
      const G = guess(V); for (let r = 0; r < 5; r++) assert.equal(G.bank[r] + sum(G.players.map((p) => p.res[r])), 19);
      assert.equal(G.deck.length, S.deck.length); DEV_COUNT.forEach((n, t) => assert.equal(G.deck.filter((x) => x === t).length + sum(G.players.map((p) => p.dev[t] + p.fresh[t] + p.used[t])), n));
    }
    assert.deepEqual(guess(peekFor(S, 0)).players.map((p) => p.res), S.players.map((p) => p.res));
  }
});

test('every option is legal, the pick can be played and it has words', async () => {
  const kinds = new Set();
  for (let seed = 0; seed < 8; seed++) {
    const S = mk(seed);
    for (let k = 0; k < 500 && S.phase !== 'over'; k++) {
      const s = actors(S)[0];
      if (s === 0) {
        const V = peekFor(S, 0), L = options(V, 0); assert.ok(L.length);
        for (const a of L) { apply(structuredClone(S), 0, a); kinds.add(a.t); if (!(S.offer && S.turn === 0)) { const d = dress(V, advise(V), a); assert.ok(d.title && d.why !== undefined && !/undefined|NaN/.test(d.title + d.why), JSON.stringify(a)); assert.deepEqual(d.act, a); } }
      }
      apply(S, s, choose(viewFor(S, s), s));
    }
  }
  for (const k of ['settle', 'road', 'city', 'dev', 'bank', 'robber', 'offer', 'reply', 'end']) assert.ok(kinds.has(k), k);
  const S = mk(3); while (actors(S)[0] !== 0) { const s = actors(S)[0]; apply(S, s, choose(viewFor(S, s), s)); } apply(S, 0, await best(peekFor(S, 0), 0, 60)); assert.equal(S.need, 'road');
});
