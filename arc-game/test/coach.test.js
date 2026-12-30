import test from 'node:test';
import assert from 'node:assert/strict';
import { EDGE, HEX, VERT, newGame, apply, actors, viewFor } from '../src/shared/engine.js';
import { botAction } from '../src/shared/bot.js';
import { advise } from '../src/shared/helper.js';
import { at, findBoard, findDiscs, flatten, follow, inv, lookAt, match, mul, remember, scaleH, scorePieces, settleOn, shrink, solveBoard, whiteOf } from '../src/coach/vision.js';
import { coach, confirm, count, deal, didIt, newCoach, plain, rolled, seePieces, setHand, toView } from '../src/coach/state.js';

const LAND = [[40, 92, 52], [176, 88, 62], [150, 188, 84], [232, 172, 74], [128, 128, 138], [226, 196, 140]], TEAM = [[206, 38, 40], [32, 84, 186], [244, 243, 240], [240, 138, 34]];
// Draw a board the way a camera at the edge of the table sees it.
function photo(H, S, w = 960, h = 720) {
  const d = new Uint8ClampedArray(w * h * 4), I = inv(H); let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [u, v] = at(I, x, y); let c = [96, 72, 52]; if (Math.hypot(u, v) < 5.6) c = [70, 150, 205];
    let bi = -1, bd = 9; HEX.forEach((q, i) => { const e = Math.hypot(u - q.x, v - q.z); if (e < bd) { bd = e; bi = i; } }); const q = HEX[bi], a = u - q.x, b = v - q.z, r = Math.max(Math.abs(b), Math.abs(a) * 0.866 + Math.abs(b) * 0.5) / 0.866;
    if (r < 1.02) { c = r > 0.92 ? [238, 208, 164] : LAND[S.hexes[bi].t].map((k) => k + rnd() * 34); if (S.hexes[bi].n && bd < 0.27) c = bd < 0.11 && Math.abs(a) < 0.05 ? [30, 28, 26] : [240, 228, 200]; if (bi === S.robber && bd < 0.25) c = [40, 40, 44]; }
    for (const e in S.edge) { const E = EDGE[e], A = VERT[E.a], B = VERT[E.b], X = B.x - A.x, Y = B.z - A.z, s = (u - E.x) * X + (v - E.z) * Y, t = -(u - E.x) * Y + (v - E.z) * X; if (Math.abs(s) < 0.28 && Math.abs(t) < 0.075) c = TEAM[S.edge[e]]; }
    for (const k in S.vert) { const n = S.vert[k][1] === 2 ? 0.26 : 0.16; if (Math.abs(u - VERT[k].x) < n && Math.abs(v - VERT[k].z) < n) c = TEAM[S.vert[k][0]]; }
    const o = (y * w + x) * 4; for (let k = 0; k < 3; k++) d[o + k] = c[k] * 0.92 + rnd() * 8; d[o + 3] = 255;
  } return { d, w, h };
}
const tilt = (dx = 0, dy = 0, rot = 0.3, s = 78) => { const c = Math.cos(rot) * s, n = Math.sin(rot) * s; return mul([1, 0, 480 + dx, 0, 0.82, 360 + dy, 0, 0.00035, 1], [c, -n, 0, n, c, 0, 0, 0, 1]); };
const position = (seed, turns = 0) => { const S = newGame([0, 1, 2, 3].map((c) => ({ name: 'P', color: c, bot: true, level: 2 })), seed); let k = 0; while (S.phase === 'setup' || (k < turns && S.phase !== 'over')) { const s = actors(S)[0]; if (S.phase !== 'setup') k++; apply(S, s, botAction(S, s)); } return S; };

test('camera: finds a tilted board on its own and reads every land', () => {
  const S = position(11); S.robber = -1; const im = photo(tilt(), { ...S, vert: {}, edge: {} }), f = findBoard(im); assert.ok(f && f.n >= 15, 'found ' + f?.n); const R = solveBoard([lookAt(im, f.H)]);
  const best = Math.max(...[0, 1, 2, 3, 4, 5].map((k) => { const a = (k * Math.PI) / 3, c = Math.cos(a), s = Math.sin(a); return HEX.filter((h, i) => { const x = h.x * c - h.z * s, z = h.x * s + h.z * c, j = HEX.findIndex((q) => Math.hypot(q.x - x, q.z - z) < 0.1); return R.hexes[i].t === S.hexes[j].t; }).length; })); assert.equal(best, 19);
  const c = [0, 0, 0, 0, 0, 0]; R.hexes.forEach((h) => c[h.t]++); assert.deepEqual(c, [4, 3, 4, 4, 3, 1]); assert.equal(R.hexes.filter((h) => !h.n).length, 1);
});
test('camera: spots roads, settlements and cities, and invents none', () => {
  const S = position(5, 160), H = tilt(), im = photo(H, S), F = flatten(im, H, 300), W = whiteOf(F, findDiscs(F, 0.45)), P = settleOn(scorePieces(F, W), [0, 1, 2, 3]); const V = Object.keys(S.vert), E = Object.keys(S.edge);
  const rightV = V.filter((v) => String(P.vert[v]) === String(S.vert[v])).length, rightE = E.filter((e) => P.edge[e] === S.edge[e]).length; assert.ok(rightV >= V.length * 0.9, `${rightV} of ${V.length} corners`); assert.ok(rightE >= E.length * 0.9, `${rightE} of ${E.length} roads`);
  assert.ok(Object.keys(P.vert).every((v) => S.vert[v]), 'no made-up settlements'); assert.ok(Object.keys(P.edge).filter((e) => !(e in S.edge)).length <= 1, 'no made-up roads');
});
test('camera: stays locked on while the phone moves', () => {
  const S = position(3), half = (im) => shrink(im, 480), H0 = tilt(), ref = remember(half(photo(H0, S)), scaleH(H0, 0.5)); let H = H0; for (let k = 1; k <= 4; k++) { const T = tilt(k * 9, k * -6, 0.3 + k * 0.012, 78 + k), r = follow(ref, half(photo(T, S)), scaleH(H, 0.5)); H = scaleH(r.H, 2); for (const [x, y] of [[-3, -2], [3, 2], [0, 4]]) { const a = at(T, x, y), b = at(H, x, y); assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 4, `step ${k}: off by ${Math.hypot(a[0] - b[0], a[1] - b[1]).toFixed(1)} pixels`); } }
});
test('camera: an empty table is not a board', () => { const w = 640, h = 480, d = new Uint8ClampedArray(w * h * 4).fill(120); const f = findBoard({ d, w, h }); assert.ok(!f || f.n < 12); });
test('best matching picks the cheapest pairing', () => assert.deepEqual(match([[4, 1, 3], [2, 0, 5], [3, 2, 2]]), [1, 0, 2]));

test('coach: a new piece needs a few looks, a hidden one is not dropped at once', () => {
  let C = { ...newCoach({ me: 0, teams: [0, 1] }), hexes: position(1).hexes }; const t = {}, see = { vert: { 10: [0, 1] }, edge: {} }; assert.equal(confirm(C, see, t), null); assert.equal(confirm(C, see, t), null); const P = confirm(C, see, t); assert.deepEqual(P.vert, { 10: [0, 1] }); [C] = seePieces(C, P, { quiet: true }); for (let i = 0; i < 10; i++) assert.equal(confirm(C, { vert: {}, edge: {} }, t), null);
});
test('coach: rolls add cards, building spends them, and undoing a wrong sighting refunds', () => {
  const S = position(2); let C = { ...newCoach({ me: 0, teams: [0, 1, 2, 3] }), hexes: S.hexes, robber: S.robber }; [C] = seePieces(C, { vert: S.vert, edge: S.edge }, { quiet: true }); assert.ok(C.going); assert.deepEqual(C.hand[0], [0, 0, 0, 0, 0]);
  const v = +Object.keys(S.vert).find((v) => S.vert[v][0] === 0), h = VERT[v].h.find((h) => S.hexes[h].t < 5 && h !== S.robber), D = rolled(C, S.hexes[h].n); assert.ok(D.hand[0][S.hexes[h].t] >= 1);
  const rich = setHand(C, [1, 1, 1, 3, 3]), e = EDGE.findIndex((_, e) => !(e in S.edge)), [B, news] = seePieces(rich, { vert: S.vert, edge: { ...S.edge, [e]: 0 } }); assert.deepEqual(B.hand[0], [0, 0, 1, 3, 3]); assert.equal(news[0].k, 'road'); assert.deepEqual(seePieces(B, { vert: S.vert, edge: S.edge })[0].hand[0], [1, 1, 1, 3, 3]);
  assert.deepEqual(seePieces(rich, { vert: { ...S.vert, [v]: [0, 2] }, edge: S.edge })[0].hand[0], [1, 1, 1, 1, 0]);
});
test('coach: opened after everyone placed, it asks which settlement came second and pays the starting cards', () => {
  const S = position(2); let C = { ...newCoach({ me: 0, teams: [0, 1, 2, 3] }), hexes: S.hexes, robber: S.robber }; [C] = seePieces(C, { vert: S.vert, edge: S.edge }, { quiet: true }); const A = coach(C); assert.equal(A.ask, 'second'); assert.equal(A.pick.length, 2);
  const v = Object.keys(S.vert).map(Number).filter((v) => S.vert[v][0] === 0).find((v) => String(A.pick.find((p) => p.v === v).res) === String(S.players[0].res)); assert.ok(v != null, 'one choice matches what the game really paid'); const D = deal(C, v); assert.deepEqual(D.hand[0], S.players[0].res); assert.notEqual(coach(D).ask, 'second'); assert.deepEqual(deal(D, v).hand[0], D.hand[0]);
  assert.notEqual(coach(setHand(C, [1, 0, 0, 0, 0])).ask, 'second');
});
test('coach: watching the second settlement go down pays it without asking', () => {
  const S = position(2), mine = Object.keys(S.vert).filter((v) => S.vert[v][0] === 0), first = { ...S.vert }; delete first[mine[1]]; let C = { ...newCoach({ me: 0, teams: [0, 1, 2, 3] }), hexes: S.hexes }; [C] = seePieces(C, { vert: first, edge: S.edge }, { quiet: true }); [C] = seePieces(C, { vert: S.vert, edge: S.edge }); assert.ok(C.hand[0].reduce((a, b) => a + b) >= 1); assert.notEqual(coach(C).ask, 'second');
});
test('coach: an old piece spotted late costs nothing', () => { const S = position(2); let C = { ...newCoach({ me: 0, teams: [0, 1, 2, 3] }), hexes: S.hexes, vert: S.vert, edge: S.edge, going: true }; C = setHand(C, [0, 2, 0, 0, 0]); const e = EDGE.findIndex((_, e) => !(e in S.edge)); assert.deepEqual(seePieces(C, { vert: S.vert, edge: { ...S.edge, [e]: 0 } })[0].hand[0], [0, 2, 0, 0, 0]); });
test('coach: a seven asks for discards, then who moves the robber', () => {
  const S = position(2); let C = { ...newCoach({ me: 1, teams: [0, 1, 2, 3] }), hexes: S.hexes, robber: S.robber, vert: S.vert, edge: S.edge, going: true }; C = rolled(setHand(C, [3, 2, 2, 1, 1]), 7); let a = coach(C); assert.match(a.title, /^Discard /); C = didIt(C, a.act); assert.equal(C.hand[1].reduce((x, y) => x + y), 5); assert.equal(coach(C).ask, 'seven'); a = coach({ ...C, seven: 'move' }); assert.equal(a.act.t, 'robber'); assert.match(a.title, /robber/); assert.equal(didIt({ ...C, seven: 'move' }, a.act).robber, a.act.hex);
});
test('coach: advice matches the game and uses the words on the real box', () => {
  const arc = /\b(arcs?|outposts?|citadels?|singularity|sentinels?|relics?|embargo|rhino|steel|meteor|forest|worlds?|discover\w*|fleet)\b/i;
  for (let seed = 1; seed <= 12; seed++) { const S = position(seed, seed * 14); if (S.phase === 'over') continue; const C = { ...newCoach({ me: 0, teams: [0, 1, 2, 3] }), hexes: S.hexes, robber: S.robber, docks: S.docks, vert: S.vert, edge: S.edge, going: true, dev: [1, 0, 1, 1, 1] }; S.players.forEach((p, i) => (C.hand[i] = [...p.res])); const a = coach(C), all = [a.title, a.why, ...a.alerts, ...a.others.flatMap((o) => [o.title, o.why])].join(' '); assert.ok(a.title); assert.doesNotMatch(all, arc, all); assert.doesNotMatch(all, /\ban (road|settlement|city)\b/, all); }
  for (const seed of [4, 9]) { const S = newGame([0, 1].map((c) => ({ name: 'P', color: c })), seed), C = { ...newCoach({ me: S.turn, teams: [0, 1] }), hexes: S.hexes, docks: S.docks }; assert.equal(coach(C).act.at, advise(viewFor(S, S.turn)).act.at); assert.equal(count(C, 0).road, 0); assert.equal(toView(C).phase, 'setup'); }
  assert.equal(plain('Point your arc at open space'), 'Point your road at open space');
});
