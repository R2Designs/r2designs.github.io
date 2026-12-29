// The camera's brain, off the main thread so the picture stays smooth.
// In: { k: 'frame', small, w, im, look, now }: a half size picture, the full width, and now and then the full picture too. Out: { k: 'pose' | 'board' | 'pieces', ... }.
import { HEX } from '../shared/engine.js';
import { at, covered, findBoard, findDiscs, flatten, follow, lookAt, mul, readBoard, remember, scaleH, scorePieces, settleOn, snap, solveBoard, tune, turn, whiteOf } from './vision.js';

let H = null, ref = null, bad = 0, board = null, teams = [], keep = { vert: {}, edge: {} }, fixed = { v: {}, e: {} }, votes = [], avg = null, shy = 0, turnNo = 0, hidden = null, spots = null, next = 0;
const reset = () => { H = null; ref = null; bad = 0; votes = []; avg = null; hidden = null; spots = null; turnNo = 0; };
// The board looks the same from six sides, so after losing it, find which way round it is by comparing with the tiles already known.
function facing(im, H0) {
  if (!board) return { H: H0, D: findDiscs(flatten(im, H0, 300), 0.45) }; let top = null;
  for (let k = 0; k < 6; k++) { const G = mul(H0, turn(k * 60)), D = findDiscs(flatten(im, G, 300), 0.45), R = readBoard(im, G, D); let s = 0; R.hexes.forEach((h, i) => { if (h.t === board[i].t) s++; if (h.n === board[i].n) s++; }); if (!top || s > top.s) top = { s, H: G, D }; } return top.s >= 20 ? top : null;
}
onmessage = ({ data: m }) => {
  if (m.k === 'reset') { reset(); board = null; keep = { vert: {}, edge: {} }; fixed = { v: {}, e: {} }; return; }
  if (m.k === 'know') { if (m.teams) teams = m.teams; if (m.board !== undefined) board = m.board; if (m.fixed) fixed = m.fixed; if (m.keep) keep = m.keep; return; }
  const { im, small } = m, K = m.w / small.w, reply = (o) => postMessage({ ...o, now: m.now });
  if (!H) { // look for the board
    if (!im) return reply({ k: 'pose', H: null, found: 0 });
    const s = findBoard(im), good = s && s.n >= 12 && s.err < 0.095; if (!good) return reply({ k: 'pose', H: null, found: s?.found ?? 0 });
    const f = facing(im, s.H); if (!f) return reply({ k: 'pose', H: null, found: s.found, other: true });
    H = f.H; ref = remember(small, scaleH(H, 1 / K)); bad = 0; avg = null; votes = [];
    if (!board) votes.push(lookAt(im, H, f.D));
  } else {
    const r = follow(ref, small, scaleH(H, 1 / K)); if (r.err < 26 && r.seen > 0.5) { H = scaleH(r.H, K); bad = 0; } else if (++bad > 6) { reset(); return reply({ k: 'pose', H: null, found: 0 }); }
    if (bad) return reply({ k: 'pose', H, shaky: true });
  }
  reply({ k: 'pose', H });
  if (!im || !m.look) return; const began = performance.now();
  let F = flatten(im, H, 300), D = board && spots ? findDiscs(F, 0.1, spots) : findDiscs(F, 0.45), good = D.filter((d) => d.s > 22).length;
  if (!board) { // several looks at the tiles, then one answer that fits them all
    votes.push(lookAt(im, H, D)); reply({ k: 'reading', n: votes.length }); if (votes.length < 5) return; const { hexes } = solveBoard(votes); votes = []; return reply({ k: 'board', hexes });
  }
  // keep the line-up exact: the tokens never move
  if (good >= 12 && turnNo++ % 4 === 0) { const s = snap(im, H, { reach: 0.14 }); if (s && s.n >= 12 && s.err < 0.095) { H = tune(im, H).H; if (++shy > 3) { shy = 0; ref = remember(small, scaleH(H, 1 / K)); } F = flatten(im, H, 300); D = findDiscs(F, 0.45); spots = D; reply({ k: 'pose', H }); } }
  const sc = scorePieces(F, whiteOf(F, D)); // average over looks so a passing hand does not count
  if (!avg) avg = sc; else { const mix = (a, b) => a.map((v, i) => v * 0.6 + b[i] * 0.4); avg = { vert: avg.vert.map((v, i) => ({ s: mix(v.s, sc.vert[i].s), a: mix(v.a, sc.vert[i].a) })), edge: avg.edge.map((v, i) => mix(v, sc.edge[i])) }; }
  // A number that stays unreadable has the robber on it. A few tiles are checked per look, and any suspect every time.
  if (!hidden) hidden = Array(19).fill(0.3); const ask = hidden.map((v, i) => (v > 0.35 ? i : -1)).filter((i) => i >= 0).slice(0, 4); for (let k = 0; k < 4; k++, next++) if (board[next % 19].n && !ask.includes(next % 19)) ask.push(next % 19);
  covered(im, H, F, D, board, ask).forEach((c, k) => { const i = ask[k]; hidden[i] = c > 0.65 ? hidden[i] * 0.7 + 0.3 : hidden[i] * 0.5; });
  const cov = hidden.map((v, i) => [v, i]).filter(([v]) => v > 0.75), clear = good >= 16 && hidden.every((v, i) => !board[i].n || v < 0.05), robber = cov.length === 1 ? cov[0][1] : clear ? board.findIndex((h) => h.t === 5) : null;
  reply({ k: 'pieces', ...settleOn(avg, teams, keep, fixed), robber, tokens: good, took: performance.now() - began });
};
