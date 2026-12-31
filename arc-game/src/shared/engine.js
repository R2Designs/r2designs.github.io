// Arc rules engine. Pure JSON state; runs in the browser, in a worker and on the server.
// Resources: 0 forest, 1 brick, 2 rhino, 3 steel, 4 meteor. Tile type 5 = void.
export const RES = ['forest', 'brick', 'rhino', 'steel', 'meteor'];
export const DEV = ['sentinel', 'relic', 'twin', 'supply', 'embargo'];
export const DEV_COUNT = [14, 5, 2, 2, 2];
export const COST = { road: [1, 1, 0, 0, 0], settle: [1, 1, 1, 1, 0], city: [0, 0, 0, 2, 3], dev: [0, 0, 1, 1, 1] };
export const LIMIT = { road: 15, settle: 5, city: 4 };
export const GOAL = 10;
export const pips = (n) => (n ? 6 - Math.abs(7 - n) : 0);
export const sum = (a) => a.reduce((x, y) => x + y, 0);
export const cards = (p) => (p.res ? sum(p.res) : p.n);

// ---------- fixed board shape: 19 flat-top hexes, radius 1 ----------
const S3 = Math.sqrt(3);
export const HEX = [], VERT = [], EDGE = [];
{
  const vk = {}, ek = {};
  for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) {
    if (Math.abs(q + r) > 2) continue;
    const h = { q, r, x: 1.5 * q, z: S3 * (r + q / 2), v: [], e: [] }, id = HEX.push(h) - 1;
    for (let i = 0; i < 6; i++) {
      const x = h.x + Math.cos((i * Math.PI) / 3), z = h.z + Math.sin((i * Math.PI) / 3);
      const k = Math.round(x * 50) + ',' + Math.round(z * 50);
      if (!(k in vk)) vk[k] = VERT.push({ x, z, h: [], v: [], e: [] }) - 1;
      h.v.push(vk[k]); VERT[vk[k]].h.push(id);
    }
    for (let i = 0; i < 6; i++) {
      const a = Math.min(h.v[i], h.v[(i + 1) % 6]), b = Math.max(h.v[i], h.v[(i + 1) % 6]), k = a + ',' + b;
      if (!(k in ek)) {
        ek[k] = EDGE.push({ a, b, x: (VERT[a].x + VERT[b].x) / 2, z: (VERT[a].z + VERT[b].z) / 2, h: [] }) - 1;
        VERT[a].v.push(b); VERT[b].v.push(a); VERT[a].e.push(ek[k]); VERT[b].e.push(ek[k]);
      }
      h.e.push(ek[k]); EDGE[ek[k]].h.push(id);
    }
  }
}
const COAST = EDGE.map((e, i) => i).filter((i) => EDGE[i].h.length === 1)
  .sort((a, b) => Math.atan2(EDGE[a].z, EDGE[a].x) - Math.atan2(EDGE[b].z, EDGE[b].x));
const DOCK_AT = [0, 3, 6, 10, 13, 16, 20, 23, 26];
const other = (e, v) => (EDGE[e].a === v ? EDGE[e].b : EDGE[e].a);

// ---------- randomness lives in the state so a game can be replayed ----------
function rnd(S) {
  S.seed = (S.seed + 0x6d2b79f5) | 0;
  let t = Math.imul(S.seed ^ (S.seed >>> 15), 1 | S.seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function shuffle(S, a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd(S) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const note = (S, k, o) => { if (S.log) { S.log.push({ i: S.logN++, k, ...o }); if (S.log.length > 40) S.log.shift(); } };

// A name someone typed: one line, no invisible characters, 16 letters at most. Empty if nothing usable is left.
export const NAME_MAX = 16;
export const cleanName = (s) => { const t = [...String(s ?? '').replace(/(?![\u200c\u200d])\p{C}/gu, '').replace(/\s+/g, ' ').trim()].slice(0, NAME_MAX).join('').trim(); return /[\p{L}\p{N}\p{S}\p{P}]/u.test(t) ? t : ''; };
export function newGame(players, seed) {
  const S = {
    v: 1, seed: seed | 0, phase: 'setup', back: null, turn: 0, turnNo: 0, step: 0, need: 'settle', last: null,
    hexes: [], robber: 0, docks: [], bank: [19, 19, 19, 19, 19], deck: [], vert: {}, edge: {},
    dice: null, rolls: Array(13).fill(0), longest: -1, army: -1, offer: null, offers: 0, free: 0, devPlayed: false,
    discard: {}, winner: -1, log: [], logN: 0,
    players: players.map((p) => ({ name: p.name, color: p.color, bot: !!p.bot, level: p.level ?? 1,
      res: [0, 0, 0, 0, 0], dev: [0, 0, 0, 0, 0], fresh: [0, 0, 0, 0, 0], used: [0, 0, 0, 0, 0], road: 0, got: 0 })),
  };
  S.turn = S.first = Math.floor(rnd(S) * players.length);
  const types = shuffle(S, [0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5]);
  const nums = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
  const hot = (n) => n === 6 || n === 8;
  for (;;) {
    shuffle(S, nums); let i = 0;
    S.hexes = types.map((t) => ({ t, n: t === 5 ? 0 : nums[i++] }));
    if (EDGE.every((e) => e.h.length < 2 || !(hot(S.hexes[e.h[0]].n) && hot(S.hexes[e.h[1]].n)))) break;
  }
  S.robber = types.indexOf(5);
  const dt = shuffle(S, [0, 1, 2, 3, 4, 5, 5, 5, 5]); // 5 = any resource, 3:1
  S.docks = DOCK_AT.map((c, i) => ({ e: COAST[c], t: dt[i] }));
  DEV_COUNT.forEach((n, t) => { for (let i = 0; i < n; i++) S.deck.push(t); });
  shuffle(S, S.deck);
  return S;
}

// ---------- questions about a state ----------
export const has = (p, cost) => cost.every((c, i) => p.res[i] >= c);
export const pieces = (S, s) => {
  const o = { road: 0, settle: 0, city: 0 };
  for (const e in S.edge) if (S.edge[e] === s) o.road++;
  for (const v in S.vert) if (S.vert[v][0] === s) o[S.vert[v][1] === 2 ? 'city' : 'settle']++;
  return o;
};
// Where a player's points come from: outposts, citadels, Longest Arc, fleet, Relics.
export function score(S, s, hidden = true) {
  const k = pieces(S, s), p = S.players[s];
  return [k.settle, k.city * 2, S.longest === s ? 2 : 0, S.army === s ? 2 : 0, hidden && p.dev ? p.dev[1] + p.fresh[1] : 0];
}
export const points = (S, s, hidden = true) => sum(score(S, s, hidden));
export function rates(S, s) {
  const r = [4, 4, 4, 4, 4];
  for (const d of S.docks) {
    const { a, b } = EDGE[d.e];
    if (S.vert[a]?.[0] !== s && S.vert[b]?.[0] !== s) continue;
    if (d.t === 5) { for (let i = 0; i < 5; i++) r[i] = Math.min(r[i], 3); } else r[d.t] = 2;
  }
  return r;
}
export const openSite = (S, v) => !S.vert[v] && VERT[v].v.every((n) => !S.vert[n]);
export function siteOk(S, s, v) {
  if (!openSite(S, v)) return false;
  return S.phase === 'setup' || VERT[v].e.some((e) => S.edge[e] === s);
}
export function roadOk(S, s, e) {
  if (e in S.edge) return false;
  if (S.phase === 'setup') return EDGE[e].a === S.last || EDGE[e].b === S.last;
  return [EDGE[e].a, EDGE[e].b].some((v) => {
    const b = S.vert[v];
    if (b) return b[0] === s;
    return VERT[v].e.some((x) => x !== e && S.edge[x] === s);
  });
}
export const sites = (S, s) => VERT.map((_, i) => i).filter((v) => siteOk(S, s, v));
export const roads = (S, s) => EDGE.map((_, i) => i).filter((e) => roadOk(S, s, e));
export const towns = (S, s) => Object.keys(S.vert).map(Number).filter((v) => S.vert[v][0] === s && S.vert[v][1] === 1);
export const victims = (S, s, h) => [...new Set(HEX[h].v.filter((v) => S.vert[v] && S.vert[v][0] !== s).map((v) => S.vert[v][0]))]
  .filter((o) => cards(S.players[o]) > 0);

export function roadLength(S, s, extra = -1) {
  const mine = (e) => e === extra || S.edge[e] === s;
  let best = 0; const seen = new Set();
  const walk = (v, n) => {
    if (n > best) best = n;
    if (n && S.vert[v] && S.vert[v][0] !== s) return;
    for (const e of VERT[v].e) if (mine(e) && !seen.has(e)) { seen.add(e); walk(other(e, v), n + 1); seen.delete(e); }
  };
  const ends = new Set();
  for (const e in S.edge) if (S.edge[e] === s) { ends.add(EDGE[e].a); ends.add(EDGE[e].b); }
  if (extra >= 0) { ends.add(EDGE[extra].a); ends.add(EDGE[extra].b); }
  ends.forEach((v) => walk(v, 0));
  return best;
}

// Who has to act now. Several seats can owe an action at once (discards, trade replies).
export function actors(S) {
  if (S.phase === 'over') return [];
  if (S.phase === 'discard') return Object.keys(S.discard).map(Number);
  if (S.offer) {
    const w = S.players.map((_, i) => i).filter((i) => i !== S.turn && S.offer.reply[i] == null);
    return w.length ? w : [S.turn];
  }
  return [S.turn];
}

// ---------- changes ----------
const fail = (m) => { throw new Error(m); };
const okRes = (a) => (Array.isArray(a) && a.length === 5 && a.every((n) => Number.isInteger(n) && n >= 0 && n < 20) ? a : fail('Bad card selection'));
const okId = (n, list) => (Number.isInteger(n) && n >= 0 && n < list.length ? n : fail('Bad position'));
const pay = (S, p, c) => c.forEach((n, i) => { p.res[i] -= n; S.bank[i] += n; });
const gain = (S, p, c) => c.forEach((n, i) => { const k = Math.min(n, S.bank[i]); p.res[i] += k; S.bank[i] -= k; p.got += k; });

function updateLongest(S) {
  const len = S.players.map((p, s) => (p.road = roadLength(S, s)));
  const top = Math.max(...len);
  if (S.longest >= 0 && len[S.longest] === top && top >= 5) return;
  const who = len.map((n, i) => i).filter((i) => len[i] === top), prev = S.longest;
  S.longest = top >= 5 && who.length === 1 ? who[0] : -1;
  if (S.longest !== prev && S.longest >= 0) note(S, 'longest', { p: S.longest, n: top });
}

function produce(S, n) {
  const want = S.players.map(() => [0, 0, 0, 0, 0]), from = [];
  S.hexes.forEach((h, i) => {
    if (h.n !== n || i === S.robber) return;
    for (const v of HEX[i].v) { const b = S.vert[v]; if (b) { want[b[0]][h.t] += b[1]; from.push([i, b[0], h.t, b[1]]); } }
  });
  for (let r = 0; r < 5; r++) {
    const need = want.filter((w) => w[r] > 0), tot = sum(need.map((w) => w[r]));
    if (tot > S.bank[r] && need.length > 1) want.forEach((w) => (w[r] = 0)); // short supply: nobody gets it
  }
  S.players.forEach((p, i) => gain(S, p, want[i]));
  note(S, 'gain', { all: want, from: from.filter(([, p, r]) => want[p][r] > 0) });
}

function steal(S, s, o) {
  const p = S.players[o]; let k = Math.floor(rnd(S) * sum(p.res)), r = 0;
  while (k >= p.res[r]) k -= p.res[r++];
  p.res[r]--; S.players[s].res[r]++;
  note(S, 'steal', { p: s, o, r });
}

const RULES = {
  settle(S, s, a, p) {
    okId(a.at, VERT);
    const setup = S.phase === 'setup';
    if (setup ? S.need !== 'settle' : S.phase !== 'main') fail('You cannot build an outpost now');
    if (!siteOk(S, s, a.at)) fail('An outpost cannot go there');
    if (!setup) {
      if (!has(p, COST.settle)) fail('Not enough resources');
      if (pieces(S, s).settle >= LIMIT.settle) fail('No outposts left');
      pay(S, p, COST.settle);
    }
    S.vert[a.at] = [s, 1]; note(S, 'settle', { p: s, at: a.at });
    if (setup) {
      if (S.step >= S.players.length) {
        const c = [0, 0, 0, 0, 0];
        VERT[a.at].h.forEach((h) => { if (S.hexes[h].t < 5) c[S.hexes[h].t]++; });
        gain(S, p, c);
        note(S, 'gain', { all: S.players.map((_, i) => (i === s ? c : [0, 0, 0, 0, 0])), from: VERT[a.at].h.filter((h) => S.hexes[h].t < 5).map((h) => [h, s, S.hexes[h].t, 1]) });
      }
      S.last = a.at; S.need = 'road';
    } else updateLongest(S);
  },
  road(S, s, a, p) {
    okId(a.at, EDGE);
    const setup = S.phase === 'setup';
    if (setup ? S.need !== 'road' : !(S.phase === 'main' || S.free > 0)) fail('You cannot build an arc now');
    if (!roadOk(S, s, a.at)) fail('An arc cannot go there');
    if (!setup) {
      if (pieces(S, s).road >= LIMIT.road) fail('No arcs left');
      if (S.free > 0) S.free--; else { if (!has(p, COST.road)) fail('Not enough resources'); pay(S, p, COST.road); }
    }
    S.edge[a.at] = s; note(S, 'road', { p: s, at: a.at }); updateLongest(S);
    if (S.free > 0 && (!roads(S, s).length || pieces(S, s).road >= LIMIT.road)) S.free = 0;
    if (setup) {
      const n = S.players.length; S.step++; S.need = 'settle'; S.last = null;
      if (S.step === 2 * n) { S.phase = 'roll'; S.turn = S.first; S.turnNo = 1; }
      else S.turn = (S.first + (S.step < n ? S.step : 2 * n - 1 - S.step)) % n;
    }
  },
  city(S, s, a, p) {
    if (S.phase !== 'main') fail('You cannot build a citadel now');
    if (S.vert[a.at]?.[0] !== s || S.vert[a.at][1] !== 1) fail('Upgrade one of your outposts');
    if (!has(p, COST.city)) fail('Not enough resources');
    if (pieces(S, s).city >= LIMIT.city) fail('No citadels left');
    pay(S, p, COST.city); S.vert[a.at] = [s, 2]; note(S, 'city', { p: s, at: a.at });
  },
  roll(S, s) {
    if (S.phase !== 'roll') fail('You have already rolled');
    const d = [1 + Math.floor(rnd(S) * 6), 1 + Math.floor(rnd(S) * 6)], n = d[0] + d[1];
    S.dice = d; S.rolls[n]++; note(S, 'roll', { p: s, d });
    if (n !== 7) { S.phase = 'main'; return produce(S, n); }
    S.discard = {};
    S.players.forEach((p, i) => { const c = sum(p.res); if (c > 7) S.discard[i] = c >> 1; });
    S.back = 'main'; S.phase = Object.keys(S.discard).length ? 'discard' : 'robber';
  },
  discard(S, s, a, p) {
    if (S.phase !== 'discard' || !S.discard[s]) fail('Nothing to discard');
    okRes(a.res);
    if (sum(a.res) !== S.discard[s] || !has(p, a.res)) fail('Choose exactly ' + S.discard[s] + ' cards');
    pay(S, p, a.res); note(S, 'discard', { p: s, n: S.discard[s] }); delete S.discard[s];
    if (!Object.keys(S.discard).length) S.phase = 'robber';
  },
  robber(S, s, a) {
    okId(a.hex, HEX);
    if (S.phase !== 'robber') fail('Nothing needs moving right now');
    if (a.hex === S.robber) fail('Move it to a different world');
    const vs = victims(S, s, a.hex);
    if (vs.length && !vs.includes(a.from)) fail('Choose who to take a card from');
    S.robber = a.hex; S.phase = S.back; note(S, 'robber', { p: s, hex: a.hex });
    if (vs.length) steal(S, s, a.from);
  },
  dev(S, s, a, p) {
    if (S.phase !== 'main') fail('You cannot buy a discovery now');
    if (!S.deck.length) fail('No discoveries left');
    if (!has(p, COST.dev)) fail('Not enough resources');
    pay(S, p, COST.dev); p.fresh[S.deck.pop()]++; note(S, 'dev', { p: s });
  },
  play(S, s, a, p) {
    if (S.phase !== 'main' && S.phase !== 'roll') fail('You cannot play that now');
    if (S.devPlayed) fail('One discovery per turn');
    if (![0, 2, 3, 4].includes(a.card) || !p.dev[a.card]) fail('You cannot play that card yet');
    if (a.card === 2 && (!roads(S, s).length || pieces(S, s).road >= LIMIT.road)) fail('Nowhere to build an arc');
    if (a.card === 3) { okRes(a.res); if (sum(a.res) !== 2 || a.res.some((n, i) => n > S.bank[i])) fail('Choose two available resources'); }
    if (a.card === 4) okId(a.r, RES);
    p.dev[a.card]--; p.used[a.card]++; S.devPlayed = true; note(S, 'play', { p: s, c: a.card, r: a.r, ...(a.card === 3 && { res: a.res }) }); // cards played, and what they take, are public
    if (a.card === 0) {
      if (p.used[0] >= 3 && (S.army < 0 || p.used[0] > S.players[S.army].used[0]) && S.army !== s) { S.army = s; note(S, 'army', { p: s, n: p.used[0] }); }
      S.back = S.phase; S.phase = 'robber';
    } else if (a.card === 2) S.free = Math.min(2, LIMIT.road - pieces(S, s).road);
    else if (a.card === 3) gain(S, p, a.res);
    else {
      const by = S.players.map((o) => { if (o === p) return 0; const k = o.res[a.r]; o.res[a.r] = 0; return k; }), n = sum(by);
      p.res[a.r] += n; note(S, 'embargo', { p: s, r: a.r, n, by });
    }
  },
  bank(S, s, a, p) {
    if (S.phase !== 'main') fail('Roll first');
    okId(a.give, RES); okId(a.get, RES);
    const k = rates(S, s)[a.give];
    if (a.give === a.get || p.res[a.give] < k) fail('You need ' + k + ' of that resource');
    if (!S.bank[a.get]) fail('The bank has none left');
    p.res[a.give] -= k; S.bank[a.give] += k; p.res[a.get]++; S.bank[a.get]--;
    note(S, 'bank', { p: s, give: a.give, get: a.get, n: k });
  },
  offer(S, s, a, p) {
    if (S.phase !== 'main') fail('Roll first');
    if (S.offers >= 6) fail('That is enough offers for one turn');
    okRes(a.give); okRes(a.get);
    if (!sum(a.give) || !sum(a.get) || a.give.some((n, i) => n && a.get[i])) fail('Offer something different from what you ask for');
    if (!has(p, a.give)) fail('You do not have those cards');
    S.offers++; S.offer = { give: a.give, get: a.get, reply: S.players.map(() => null) }; note(S, 'offer', { p: s, give: a.give, get: a.get });
  },
  reply(S, s, a, p) {
    if (!S.offer || s === S.turn) fail('That offer has ended');
    if (S.offer.reply[s] != null) fail('You already answered');
    if (a.yes && !has(p, S.offer.get)) fail('You do not have those cards');
    S.offer.reply[s] = !!a.yes;
  },
  deal(S, s, a, p) {
    const o = S.offer, q = S.players[a.with];
    if (!o || o.reply[a.with] !== true) fail('They have not agreed');
    if (!has(p, o.give) || !has(q, o.get)) fail('Those cards are gone');
    for (let i = 0; i < 5; i++) { p.res[i] += o.get[i] - o.give[i]; q.res[i] += o.give[i] - o.get[i]; }
    S.offer = null; note(S, 'deal', { p: s, o: a.with, give: o.give, get: o.get });
  },
  cancel(S) { if (!S.offer) fail('No open offer'); S.offer = null; },
  skip(S) { if (!S.free) fail('Nothing to skip'); S.free = 0; },
  end(S, s, a, p) {
    if (S.phase !== 'main') fail('Finish this step first');
    for (let i = 0; i < 5; i++) { p.dev[i] += p.fresh[i]; p.fresh[i] = 0; }
    S.turn = (s + 1) % S.players.length; S.turnNo++; S.phase = 'roll'; S.devPlayed = false; S.free = 0; S.offer = null; S.offers = 0;
    note(S, 'turn', { p: S.turn });
  },
};
const ANYONE = ['discard', 'reply'];

// Applies one action in place. Throws with a readable message when the move is illegal.
export function apply(S, s, a) {
  if (S.phase === 'over') fail('This game is over');
  if (!S.players[s] || !a || !Object.hasOwn(RULES, a.t)) fail('Unknown action');
  if (!ANYONE.includes(a.t) && s !== S.turn) fail('It is not your turn');
  if (S.free > 0 && !['road', 'skip'].includes(a.t)) fail('Place your free arcs first');
  if (S.offer && !['reply', 'deal', 'cancel'].includes(a.t)) fail('Close the open offer first');
  RULES[a.t](S, s, a, S.players[s]);
  S.v++;
  if (S.phase !== 'setup' && points(S, S.turn) >= GOAL) { S.winner = S.turn; S.phase = 'over'; S.offer = null; S.free = 0; note(S, 'win', { p: S.turn }); }
  return S;
}

// What one seat may know: everyone else's cards become counts.
export function viewFor(state, me) {
  const S = structuredClone(state), open = S.phase === 'over';
  S.me = me; S.deckN = S.deck.length; delete S.deck; delete S.seed;
  S.players.forEach((p, i) => {
    p.n = sum(p.res); p.devN = sum(p.dev) + sum(p.fresh);
    if (i !== me && !open) { p.res = null; p.dev = null; p.fresh = null; }
  });
  S.log.forEach((l) => { if (l.k === 'steal' && l.p !== me && l.o !== me) delete l.r; });
  return S;
}

// The seat's normal view, plus what everyone holds. Dice and the order of the deck stay unknown.
export function peekFor(state, me) {
  const V = viewFor(state, me);
  V.players.forEach((p, i) => { const o = state.players[i]; p.res = [...o.res]; p.dev = [...o.dev]; p.fresh = [...o.fresh]; });
  return V;
}
