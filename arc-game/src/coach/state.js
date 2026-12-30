// What the coach knows about a real game: the board it saw, the cards you told it about, and what everyone probably holds.
// Teams are piece colours: 0 red, 1 blue, 2 white, 3 orange. Pieces are { vert: { id: [team, 1 or 2] }, edge: { id: team } }.
import { COST, DEV_COUNT, HEX, VERT, EDGE, roadLength, sum } from '../shared/engine.js';
import { advise } from '../shared/helper.js';

export const LAND = ['Wood', 'Brick', 'Sheep', 'Wheat', 'Ore', 'Desert'];
export const CARDS = ['Knight', 'Victory point', 'Road building', 'Year of plenty', 'Monopoly'];
const zero = () => [0, 0, 0, 0, 0], add = (a, b, k = 1) => a.map((v, i) => Math.max(0, v + b[i] * k));

export function newCoach({ me, teams }) {
  return { me, teams: [...teams].sort(), hexes: null, robber: -1, docks: [], vert: {}, edge: {}, hand: Object.fromEntries(teams.map((t) => [t, zero()])), dev: zero(), knights: Object.fromEntries(teams.map((t) => [t, 0])), rolls: Array(13).fill(0), dealt: {}, going: false, seven: null, longest: -1, army: -1 };
}
export const count = (C, t) => { const o = { road: 0, settle: 0, city: 0 }; for (const e in C.edge) if (C.edge[e] === t) o.road++; for (const v in C.vert) if (C.vert[v][0] === t) o[C.vert[v][1] === 2 ? 'city' : 'settle']++; return o; };
const landsAt = (C, v) => { const o = zero(); VERT[v].h.forEach((h) => { const t = C.hexes[h].t; if (t < 5) o[t]++; }); return o; };

// Pieces in Catan never move, so a new one must be seen a few times running, and a known one only goes if it stays missing.
export function confirm(C, seen, tally, { steady = true } = {}) {
  const vert = { ...C.vert }, edge = { ...C.edge }; let changed = false; const same = (a, b) => (a == null ? b == null : b != null && String(a) === String(b));
  for (const [k, now, known, out] of [['v', seen.vert, C.vert, vert], ['e', seen.edge, C.edge, edge]]) for (const id of new Set([...Object.keys(now), ...Object.keys(known)])) {
    const key = k + id, a = known[id], b = now[id]; if (same(a, b)) { delete tally[key]; continue; } if (b == null && !steady) continue;
    const t = tally[key]; tally[key] = t && same(t[0], b) ? [b, t[1] + 1] : [b, 1]; if (tally[key][1] < (b == null ? 14 : a == null ? 3 : 6)) continue; delete tally[key]; changed = true; if (b == null) delete out[id]; else out[id] = b;
  } return changed ? { vert, edge } : null;
}
// Move to a new set of pieces. Returns the new state and what was built. quiet: just look, nobody paid for these now.
const worth = (b) => (b ? [COST.settle, add(COST.settle, COST.city)][b[1] - 1] : zero());
export function seePieces(C, next, { quiet = false } = {}) {
  const D = { ...C, vert: next.vert, edge: next.edge, hand: { ...C.hand } }, news = [], pay = (t, c, k) => { if (!quiet && C.going && D.hand[t] && (k > 0 || c.every((n, i) => D.hand[t][i] >= n))) /* a piece they could not afford was there all along */ D.hand[t] = add(D.hand[t], c, k); };
  for (const v of new Set([...Object.keys(C.vert), ...Object.keys(next.vert)])) { const a = C.vert[v], b = next.vert[v]; if (String(a) === String(b)) continue; if (a) pay(a[0], a && b && a[0] === b[0] ? (b[1] > a[1] ? zero() : COST.city) : worth(a), 1); if (b) { const up = a?.[0] === b[0]; if (!up || b[1] > a[1]) { news.push({ t: b[0], k: b[1] === 2 ? 'city' : 'settle', at: +v }); pay(b[0], up ? COST.city : worth(b), -1); } } }
  for (const e of new Set([...Object.keys(C.edge), ...Object.keys(next.edge)])) { const a = C.edge[e], b = next.edge[e]; if (a === b) continue; if (a != null) pay(a, COST.road, 1); if (b != null) { news.push({ t: b, k: 'road', at: +e }); pay(b, COST.road, -1); } }
  if (!quiet && !C.going && C.hexes) for (const n of news) if (n.k === 'settle' && count(C, n.t).settle === 1 && count(D, n.t).settle === 2) { D.hand[n.t] = add(D.hand[n.t], landsAt(C, n.at)); D.dealt = { ...D.dealt, [n.t]: true }; } // the second settlement pays out at once
  const S = { edge: D.edge, vert: D.vert }, len = D.teams.map((t) => roadLength(S, t)), top = Math.max(...len), hold = D.teams.indexOf(C.longest); if (!(hold >= 0 && len[hold] === top && top >= 5)) D.longest = top >= 5 && len.filter((n) => n === top).length === 1 ? D.teams[len.indexOf(top)] : -1;
  if (!D.going && D.teams.every((t) => { const n = count(D, t); return n.settle + n.city >= 2 && n.road >= 2; })) D.going = true;
  return [D, news];
}
export function rolled(C, n) {
  const D = { ...C, going: true, rolls: C.rolls.map((v, i) => v + (i === n ? 1 : 0)), hand: { ...C.hand }, seven: null }; if (n === 7) return { ...D, seven: sum(C.hand[C.me]) > 7 ? 'discard' : 'who' };
  C.hexes.forEach((h, i) => { if (h.n !== n || i === C.robber || h.t > 4) return; for (const v of HEX[i].v) { const b = C.vert[v]; if (b) D.hand[b[0]] = D.hand[b[0]].map((c, r) => c + (r === h.t ? b[1] : 0)); } }); return D;
}
export const setHand = (C, a) => ({ ...C, dealt: { ...C.dealt, [C.me]: true }, hand: { ...C.hand, [C.me]: a } });
// The camera opened after everyone had placed, so it cannot know which of your two settlements came second and paid the starting cards.
export function unpaid(C) {
  const n = count(C, C.me); if (!C.hexes || C.dealt[C.me] || n.settle !== 2 || n.city || n.road > 2) return null;
  return Object.keys(C.vert).map(Number).filter((v) => C.vert[v][0] === C.me).map((v) => ({ v, res: landsAt(C, v), name: VERT[v].h.map((h) => C.hexes[h]).map((h) => (h.t === 5 ? 'Desert' : `${LAND[h.t]} ${h.n}`)).join(', ') }));
}
// Pay everyone's starting cards. Which settlement the others placed second is a guess, but the number of cards is close.
export function deal(C, at) {
  const D = { ...C, hand: { ...C.hand }, dealt: { ...C.dealt } }; for (const t of C.teams) { if (D.dealt[t]) continue; D.dealt[t] = true; const own = Object.keys(C.vert).map(Number).filter((v) => C.vert[v][0] === t), v = t === C.me ? at : own.length === 2 ? own[1] : null; if (v != null) D.hand[t] = add(D.hand[t], landsAt(C, v)); } return D;
}
export function setKnights(C, t, n) { const k = { ...C.knights, [t]: Math.max(0, n) }, top = Math.max(...Object.values(k)), lead = C.teams.filter((x) => k[x] === top); return { ...C, knights: k, army: top < 3 ? -1 : k[C.army] === top ? C.army : lead.length === 1 ? lead[0] : -1 }; }

// The same picture of the game a player in Arc would have, so the built-in helper can think about it.
export function toView(C) {
  const { teams } = C, seat = (t) => teams.indexOf(t), me = seat(C.me), mine = count(C, C.me), towns = mine.settle + mine.city, vert = {}, edge = {}; for (const v in C.vert) vert[v] = [seat(C.vert[v][0]), C.vert[v][1]]; for (const e in C.edge) edge[e] = seat(C.edge[e]);
  const bank = [0, 1, 2, 3, 4].map((r) => Math.max(0, 19 - sum(teams.map((t) => C.hand[t][r])))), S = { v: 1, seed: 1, phase: 'main', back: 'main', turn: me, first: 0, turnNo: 1, step: 0, need: null, last: null, me, hexes: C.hexes, robber: C.robber < 0 ? C.hexes.findIndex((h) => h.t === 5) : C.robber, docks: C.docks, bank, vert, edge, dice: null, rolls: C.rolls, longest: seat(C.longest), army: seat(C.army), offer: null, offers: 0, free: 0, devPlayed: false, discard: {}, winner: -1, log: [], logN: 0 };
  S.players = teams.map((t, i) => ({ name: ['Red', 'Blue', 'White', 'Orange'][t], color: i, bot: true, level: 2, res: i === me ? [...C.hand[t]] : null, n: sum(C.hand[t]), dev: i === me ? [...C.dev] : null, fresh: i === me ? zero() : null, devN: i === me ? sum(C.dev) : 0, used: [C.knights[t], 0, 0, 0, 0], road: roadLength(S, i), got: 0 }));
  S.deckN = Math.max(0, sum(DEV_COUNT) - sum(C.dev) - sum(teams.map((t) => C.knights[t])));
  if (!C.going) {
    S.phase = 'setup'; const bare = Object.keys(C.vert).map(Number).find((v) => C.vert[v][0] === C.me && !VERT[v].e.some((e) => C.edge[e] === C.me)); S.need = bare == null ? 'settle' : 'road'; S.last = bare ?? null; S.step = towns ? teams.length : 0;
    if (towns >= 2 && bare == null) S.phase = 'wait';
  } else if (C.seven === 'discard') { S.phase = 'discard'; S.discard = { [me]: S.players[me].n >> 1 }; } else if (C.seven === 'move') S.phase = 'robber';
  return S;
}

// Arc's names for things, back into the words printed on the real box.
const WORDS = [[/\bfleet bonus\b/gi, 'Largest Army bonus'], [/\btwin arcs\b/gi, 'Road building'], [/\bsupply drop\b/gi, 'Year of plenty'], [/\bembargo\b/gi, 'Monopoly'], [/\blongest arc\b/gi, 'Longest Road'], [/\ba relic\b/gi, 'a victory point card'], [/\brelic\b/gi, 'Victory point'], [/\bsentinel\b/gi, 'Knight'],
  [/\ban arc\b/g, 'a road'], [/\bAn arc\b/g, 'A road'], [/\ban outpost\b/g, 'a settlement'], [/\bAn outpost\b/g, 'A settlement'], [/\bfree arcs\b/g, 'free roads'], [/\barcs\b/g, 'roads'], [/\barc\b/g, 'road'], [/\boutposts\b/g, 'settlements'], [/\boutpost\b/g, 'settlement'], [/\bcitadel\b/g, 'city'], [/\bdiscovery\b/g, 'development card'], [/\b(singularity|bandit)\b/g, 'robber'], [/\bthe void\b/g, 'the desert'], [/\bworlds\b/g, 'tiles'], [/\bworld\b/g, 'tile'],
  [/\bForest\b/g, 'Wood'], [/\bforest\b/g, 'wood'], [/\bRhino\b/g, 'Sheep'], [/\brhino\b/g, 'sheep'], [/\bSteel\b/g, 'Wheat'], [/\bsteel\b/g, 'wheat'], [/\bMeteor\b/g, 'Ore'], [/\bmeteor\b/g, 'ore']];
export const plain = (s) => WORDS.reduce((t, [a, b]) => t.replace(a, b), s ?? '');

// Players whose pieces the camera has not found, which would make any forecast wrong.
export const missing = (C) => (C.going ? C.teams.filter((t) => { const n = count(C, t); return n.settle + n.city < 2; }) : []);
const COLOUR = ['red', 'blue', 'white', 'orange'];

export function coach(C) {
  if (!C.hexes) return null; const S = toView(C), mine = count(C, C.me);
  const two = unpaid(C); if (two) return { title: 'Which settlement did you place second?', why: 'It gives you your starting cards, one for each tile it touches.', ask: 'second', pick: two, mark: null, others: [], alerts: [], reserve: null };
  if (S.phase === 'wait') return { title: 'Waiting for the others to place', why: 'I will start on your plan as soon as everyone has two settlements and two roads.', wait: true, mark: null, others: [], alerts: [], reserve: null };
  if (C.going && !(mine.settle + mine.city)) return { title: `I can't see any of your pieces yet`, why: 'Hold the camera steady over the board, or add them by hand with Fix.', mark: null, others: [], alerts: [], reserve: null };
  if (C.seven === 'who') return { title: 'A 7. Who rolled it?', why: 'If it was you, I will pick where the robber goes.', ask: 'seven', mark: null, others: [], alerts: [], reserve: null };
  const a = advise(S), o = { ...a, title: plain(a.title), why: plain(a.why), alerts: a.alerts.map(plain), others: a.others.map((x) => ({ ...x, title: plain(x.title), why: plain(x.why) })), reserve: a.reserve && { ...a.reserve, goal: plain(a.reserve.goal) } };
  const lost = missing(C).filter((t) => t !== C.me); if (lost.length) o.alerts.push(`I can't see all the ${lost.map((t) => COLOUR[t]).join(' and ')} pieces. Tap Fix to add them.`);
  if (S.phase === 'main' && a.act?.t === 'end' && o.reserve) { o.title = `Save up for ${o.reserve.goal}`; const miss = o.reserve.miss.map((n, r) => (n ? `${n} ${LAND[r].toLowerCase()}` : 0)).filter(Boolean); o.why = miss.length ? `You still need ${miss.join(' and ')}. That is ${o.reserve.when}.` : o.why; }
  return o;
}
// Take the suggested step off the books where the camera cannot see it happen.
export function didIt(C, act) {
  const me = C.me; if (act.t === 'discard') return { ...setHand(C, add(C.hand[me], act.res, -1)), seven: 'who' };
  if (act.t === 'robber') return { ...C, robber: act.hex, seven: null };
  if (act.t === 'bank') { const k = bankRate(C, act.give); return setHand(C, C.hand[me].map((v, r) => v - (r === act.give ? k : 0) + (r === act.get ? 1 : 0))); }
  if (act.t === 'offer') return setHand(C, C.hand[me].map((v, r) => Math.max(0, v - act.give[r] + act.get[r])));
  if (act.t === 'dev') return setHand(C, add(C.hand[me], COST.dev, -1));
  if (act.t === 'play') { const D = { ...C, dev: C.dev.map((v, i) => Math.max(0, v - (i === act.card ? 1 : 0))) }; return act.card === 0 ? { ...setKnights(D, me, C.knights[me] + 1), seven: 'move' } : act.card === 3 ? setHand(D, add(C.hand[me], act.res)) : D; }
  return C;
}
function bankRate(C, r) { let k = 4; for (const d of C.docks) { const { a, b } = EDGE[d.e]; if (C.vert[a]?.[0] === C.me || C.vert[b]?.[0] === C.me) { if (d.t === 5) k = Math.min(k, 3); else if (d.t === r) k = 2; } } return k; }
