import test from 'node:test';
import assert from 'node:assert/strict';
import { HEX, VERT, EDGE, newGame, apply, actors, points, viewFor, roadLength, pieces, cards, sum, GOAL, DEV_COUNT, COST } from '../src/shared/engine.js';
import { choose } from '../src/shared/bot.js';

const mk = (n, seed, level = 2) => newGame(Array.from({ length: n }, (_, i) => ({ name: 'P' + i, color: i, bot: true, level })), seed);
function check(S) {
  for (let r = 0; r < 5; r++) assert.equal(S.bank[r] + sum(S.players.map((p) => p.res[r])), 19, 'cards conserved');
  S.players.forEach((p) => p.res.forEach((n) => assert.ok(n >= 0)));
  assert.equal(S.deck.length + sum(S.players.map((p) => sum(p.dev) + sum(p.fresh) + sum(p.used))), sum(DEV_COUNT));
  for (const v in S.vert) for (const w of VERT[v].v) assert.ok(!S.vert[w], 'distance rule');
}
function play(S, viewed = true) {
  let k = 0;
  while (S.phase !== 'over' && k++ < 6000) {
    const s = actors(S)[0]; const a = choose(viewed ? viewFor(S, s) : S, s, Math.random);
    apply(S, s, a); check(S);
  }
  return k;
}

test('board shape', () => { assert.deepEqual([HEX.length, VERT.length, EDGE.length], [19, 54, 72]); });

test('docks never share a corner and 6/8 never touch', () => {
  for (let i = 0; i < 200; i++) {
    const S = mk(4, i), vs = S.docks.flatMap((d) => [EDGE[d.e].a, EDGE[d.e].b]);
    assert.equal(new Set(vs).size, 18);
    EDGE.forEach((e) => { if (e.h.length > 1) assert.ok(!e.h.every((h) => [6, 8].includes(S.hexes[h].n))); });
  }
});

test('bots finish legal games using only their own view', () => {
  const turns = [];
  for (let i = 0; i < 60; i++) {
    const S = mk(2 + (i % 3), i * 77 + 5, i % 5 === 0 ? 0 : 2); play(S);
    assert.equal(S.phase, 'over', 'game ' + i + ' stalled at turn ' + S.turnNo + ' vp ' + S.players.map((_, s) => points(S, s)));
    assert.ok(points(S, S.winner) >= GOAL); turns.push(S.turnNo);
  }
  console.log('median turns', turns.sort((a, b) => a - b)[30], 'max', turns.at(-1));
});

test('views hide other hands, the deck and the seed', () => {
  const S = mk(3, 9); while (S.turnNo < 12) { const s = actors(S)[0]; apply(S, s, choose(S, s)); }
  const V = viewFor(S, 1);
  assert.ok(!('seed' in V) && !('deck' in V));
  assert.equal(V.players[0].res, null); assert.equal(V.players[0].dev, null); assert.equal(cards(V.players[0]), cards(S.players[0]));
  assert.deepEqual(V.players[1].res, S.players[1].res);
  V.log.filter((l) => l.k === 'steal' && l.p !== 1 && l.o !== 1).forEach((l) => assert.ok(!('r' in l)));
});

test('illegal moves are refused', () => {
  const S = mk(3, 3), t = S.turn;
  assert.throws(() => apply(S, (t + 1) % 3, { t: 'settle', at: 0 }), /not your turn/);
  assert.throws(() => apply(S, t, { t: 'constructor' }), /Unknown/);
  assert.throws(() => apply(S, t, { t: 'settle', at: -1 }), /position/);
  apply(S, t, { t: 'settle', at: 10 });
  assert.throws(() => apply(S, t, { t: 'settle', at: 30 }), /cannot build/);
  assert.throws(() => apply(S, t, { t: 'road', at: EDGE.findIndex((e) => e.a !== 10 && e.b !== 10) }), /cannot go/);
});

test('a rival outpost breaks the longest arc', () => {
  const S = mk(2, 4), ring = HEX[9].v; S.phase = 'main'; S.turn = 0;
  HEX[9].e.slice(0, 5).forEach((e) => (S.edge[e] = 0));
  assert.equal(roadLength(S, 0), 5); S.vert[ring[2]] = [1, 1]; assert.equal(roadLength(S, 0), 3);
});

test('side branches count as built arcs but not towards the longest one', () => {
  // The board from a real game: 9 arcs built, 6 of them in a row.
  const S = mk(4, 4); [24, 30, 36, 42, 43, 45, 46, 48, 57].forEach((e) => (S.edge[e] = 2)); [22, 30, 35, 44].forEach((v) => (S.vert[v] = [2, 1])); S.vert[26] = S.vert[39] = [1, 2];
  assert.equal(pieces(S, 2).road, 9); assert.equal(roadLength(S, 2), 6);
});

test('a new discovery waits a turn; bank trade uses 4:1', () => {
  const S = mk(2, 5); S.phase = 'main'; S.turn = 0; const p = S.players[0];
  p.res = [4, 0, 1, 1, 1]; S.bank = [15, 19, 18, 18, 18]; S.deck.push(0); S.deck.shift();
  apply(S, 0, { t: 'dev' }); assert.equal(p.fresh[0], 1);
  assert.throws(() => apply(S, 0, { t: 'play', card: 0 }), /cannot play/);
  apply(S, 0, { t: 'bank', give: 0, get: 1 }); assert.deepEqual(p.res, [0, 1, 0, 0, 0]);
  assert.deepEqual(COST.dev, [0, 0, 1, 1, 1]);
});

test('stronger levels win more often', () => {
  let hi = 0, N = 60;
  for (let i = 0; i < N; i++) { const S = mk(2, 1000 + i); S.players[0].level = 2; S.players[1].level = 0; S.log = null; let k = 0; while (S.phase !== 'over' && k++ < 6000) { const s = actors(S)[0]; apply(S, s, choose(S, s)); } if (S.winner === 0) hi++; }
  console.log('admiral vs cadet', hi, '/', N); assert.ok(hi > N * 0.55);
});

test('speed for win-odds simulation', () => {
  const t = performance.now(); let n = 0;
  while (performance.now() - t < 3000) { const S = mk(4, n++); S.log = null; let k = 0; while (S.phase !== 'over' && k++ < 3000) { const s = actors(S)[0]; apply(S, s, choose(S, s, Math.random, false)); } }
  console.log((3000 / n).toFixed(1), 'ms per full game');
});

test('a bank trade is logged under its own name, with its rate', () => {
  const S = newGame([{ name: 'A', color: 0 }, { name: 'B', color: 1 }], 5); S.phase = 'main'; S.turn = 0; S.players[0].res = [4, 0, 0, 0, 0];
  apply(S, 0, { t: 'bank', give: 0, get: 3 }); const l = S.log.at(-1); assert.equal(l.k, 'bank'); assert.equal(l.n, 4); assert.deepEqual(S.players[0].res, [0, 0, 0, 1, 0]);
});

test('a played card tells everyone what it took and from whom', () => {
  const S = newGame([{ name: 'A', color: 0 }, { name: 'B', color: 1 }, { name: 'C', color: 2 }], 3);
  Object.assign(S, { phase: 'main', turn: 0 }); S.players[0].dev = [0, 0, 0, 1, 1]; S.players[1].res = [0, 3, 0, 0, 1]; S.players[2].res = [0, 2, 0, 0, 0];
  apply(S, 0, { t: 'play', card: 4, r: 1 });
  for (const me of [0, 1, 2]) { const l = viewFor(S, me).log.at(-1); assert.deepEqual([l.k, l.r, l.n, l.by], ['embargo', 1, 5, [0, 3, 2]]); }
  assert.deepEqual([S.players[0].res[1], S.players[1].res[1], S.players[2].res[1]], [5, 0, 0]);
  S.devPlayed = false; apply(S, 0, { t: 'play', card: 3, res: [1, 0, 0, 0, 1] });
  assert.deepEqual(viewFor(S, 2).log.at(-1).res, [1, 0, 0, 0, 1]);
});
