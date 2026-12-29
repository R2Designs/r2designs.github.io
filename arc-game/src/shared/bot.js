// Strategy brain. Used by AI players and by the helper. It only reads its own hand and
// public facts (card counts, buildings, bank), so it works on a player's redacted view.
import { HEX, VERT, EDGE, COST, LIMIT, GOAL, pips, sum, cards, has, pieces, points, rates, openSite, siteOk, sites, roads, towns, victims, roadLength, actors } from './engine.js';

const BASE = [1, 1, 0.85, 1.12, 1.08];
const NOISE = [0.55, 0.18, 0]; // cadet, captain, admiral

// Average cards per dice roll, by resource.
export function income(S, s, robbed = true) {
  const o = [0, 0, 0, 0, 0];
  for (const v in S.vert) {
    const b = S.vert[v]; if (b[0] !== s) continue;
    for (const h of VERT[v].h) if (S.hexes[h].t < 5 && !(robbed && h === S.robber)) o[S.hexes[h].t] += (pips(S.hexes[h].n) * b[1]) / 36;
  }
  return o;
}

export function siteValue(S, s, v, inc = income(S, s, false)) {
  let n = 0; const kinds = new Set(), nums = new Set();
  for (const h of VERT[v].h) {
    const { t, n: k } = S.hexes[h]; if (t === 5) continue;
    let w = BASE[t] / (1 + inc[t] * 2.2);
    if (!inc[t] && !kinds.has(t)) w *= 1.18;
    n += pips(k) * w; kinds.add(t); if (nums.has(k)) n -= 0.6; nums.add(k);
  }
  for (const d of S.docks) if (EDGE[d.e].a === v || EDGE[d.e].b === v) {
    let own = d.t < 5 ? inc[d.t] * 36 : 0;
    if (d.t < 5) for (const h of VERT[v].h) if (S.hexes[h].t === d.t) own += pips(S.hexes[h].n);
    n += d.t === 5 ? 1.3 : 0.4 + own * 0.22;
  }
  return n;
}

// Future outpost sites reachable by 1 to 3 new arcs.
function reach(S, s, max = 3) {
  const out = {}, dist = {}, q = [];
  const start = (v) => { if (!(v in dist)) { dist[v] = []; q.push(v); } };
  if (S.phase !== 'setup') for (const e in S.edge) if (S.edge[e] === s) [EDGE[e].a, EDGE[e].b].forEach((v) => { if (!S.vert[v] || S.vert[v][0] === s) start(v); });
  if (S.last != null) start(S.last);
  while (q.length) {
    const v = q.shift(), path = dist[v];
    if (path.length && openSite(S, v)) out[v] = path;
    if (path.length >= max) continue;
    for (const e of VERT[v].e) {
      if (e in S.edge) continue;
      const w = EDGE[e].a === v ? EDGE[e].b : EDGE[e].a;
      if (w in dist || (S.vert[w] && S.vert[w][0] !== s)) continue;
      dist[w] = [...path, e]; q.push(w);
    }
  }
  return out;
}

// Rolls until a cost is affordable, counting bank trades. 60 means "not soon".
export function eta(hand, cost, inc, rate) {
  for (let t = 0; t <= 60; t++) {
    let need = 0, credit = 0;
    for (let r = 0; r < 5; r++) {
      const d = hand[r] + inc[r] * t - cost[r];
      if (d < -0.001) need -= d; else credit += t ? d / rate[r] : Math.floor(d / rate[r]);
    }
    if (need <= credit + 0.001) return t;
  }
  return 60;
}

const plus = (a, b, k = 1) => a.map((n, i) => n + b[i] * k);

export function plans(S, s) {
  const p = S.players[s], inc = income(S, s, false), rate = rates(S, s), have = pieces(S, s), vp = points(S, s), out = [];
  const close = vp >= 8 ? 1.6 : 1;
  const add = (o) => { o.eta = eta(p.res, o.cost, inc, rate); o.score = o.worth / (o.eta + 3); out.push(o); };
  if (have.city < LIMIT.city) for (const v of towns(S, s)) {
    const g = sum(VERT[v].h.map((h) => (S.hexes[h].t < 5 ? pips(S.hexes[h].n) : 0)));
    add({ k: 'city', at: v, cost: COST.city, worth: 1.15 * close + g * 0.075 });
  }
  if (have.settle < LIMIT.settle) {
    for (const v of sites(S, s)) add({ k: 'settle', at: v, cost: COST.settle, worth: 1.1 * close + siteValue(S, s, v, inc) * 0.085 });
    const far = reach(S, s);
    for (const v in far) {
      const d = far[v].length; if (siteOk(S, s, +v) || have.road + d > LIMIT.road) continue;
      add({ k: 'road', at: far[v][0], to: +v, path: far[v], cost: plus(COST.settle, COST.road, Math.max(0, d - S.free)), pay: COST.road, worth: (1 * close + siteValue(S, s, +v, inc) * 0.085) * (1 - 0.1 * d) });
    }
  }
  if (S.longest !== s && have.road < LIMIT.road) {
    const goal = Math.max(5, S.longest >= 0 ? S.players[S.longest].road + 1 : 5), gap = goal - p.road;
    if (gap <= 2 && have.road + gap <= LIMIT.road) {
      let best = -1, len = p.road;
      for (const e of roads(S, s)) { const n = roadLength(S, s, e); if (n > len) { len = n; best = e; } }
      if (best >= 0) add({ k: 'longest', at: best, gap, cost: COST.road.map((n) => n * gap), pay: COST.road, worth: (gap === 1 ? 2 : 1.5) * close });
    }
  }
  if (S.deckN ?? S.deck?.length) {
    const lead = S.army === s ? 0 : Math.max(3, S.army >= 0 ? S.players[S.army].used[0] + 1 : 3) - p.used[0] - (p.dev ? p.dev[0] + p.fresh[0] : 0);
    add({ k: 'dev', cost: COST.dev, worth: 0.62 * close + (S.army !== s && lead <= 2 ? 0.3 : 0) });
  }
  return out.sort((a, b) => b.score - a.score);
}

const handScore = (S, s, hand) => {
  const p = S.players[s], old = p.res; p.res = hand;
  const g = plans(S, s); p.res = old;
  return (g[0]?.score ?? 0) + 0.25 * (g.find((x) => x.k !== g[0].k)?.score ?? 0) - Math.max(0, sum(hand) - 7) * 0.012;
};
const threat = (S, s, o) => points(S, o, false) + cards(S.players[o]) * 0.12;

// Would accepting `give` in return for `get` help this seat?
export function dealValue(S, s, get, give) {
  const h = S.players[s].res;
  if (!has(S.players[s], give)) return -1;
  return handScore(S, s, plus(plus(h, get), give, -1)) / Math.max(0.001, handScore(S, s, h)) - 1;
}

export function bestRobber(S, s) {
  let best = null;
  HEX.forEach((_, h) => {
    if (h === S.robber) return;
    let n = 0; const k = pips(S.hexes[h].n);
    for (const v of HEX[h].v) { const b = S.vert[v]; if (b) n += b[0] === s ? -k * b[1] * 2.5 : k * b[1] * (0.6 + 0.12 * points(S, b[0], false)); }
    const vs = victims(S, s, h).sort((a, b) => threat(S, s, b) - threat(S, s, a));
    if (vs.length) n += 1.5;
    if (!best || n > best.n) best = { n, hex: h, from: vs[0] };
  });
  return best;
}

export function bestDiscard(S, s, n) {
  const p = S.players[s], keep = [...p.res], g = plans(S, s)[0]?.cost ?? COST.settle, inc = income(S, s), out = [0, 0, 0, 0, 0];
  while (n-- > 0) {
    let b = -1, bv = -1e9;
    for (let r = 0; r < 5; r++) if (keep[r]) { const v = (keep[r] - g[r]) * 2 + inc[r] * 3 - BASE[r]; if (v > bv) { bv = v; b = r; } }
    keep[b]--; out[b]++;
  }
  return out;
}

export function setupSites(S, s) { return sites(S, s).map((v) => ({ v, n: siteValue(S, s, v) })).sort((a, b) => b.n - a.n); }
export function setupRoad(S, s) {
  const far = reach(S, s, 3), sc = {};
  for (const v in far) { const e = far[v][0], n = siteValue(S, s, +v) / (1 + far[v].length * 0.35); if (!(sc[e] > n)) sc[e] = n; }
  const l = Object.entries(sc).sort((a, b) => b[1] - a[1]);
  return l.length ? +l[0][0] : roads(S, s)[0];
}

// Is it worth playing a discovery now? Returns an action or null.
export function devMove(S, s, top) {
  const p = S.players[s]; if (S.devPlayed) return null;
  if (p.dev[0]) {
    const hurt = HEX[S.robber].v.some((v) => S.vert[v]?.[0] === s);
    const army = S.army !== s && p.used[0] + 1 >= Math.max(3, S.army >= 0 ? S.players[S.army].used[0] + 1 : 3);
    if (hurt || army || p.dev[0] > 1 || (S.phase === 'main' && p.used[0] >= 1 && S.army !== s)) return { t: 'play', card: 0 };
  }
  if (S.phase !== 'main' || !top) return null;
  const miss = top.cost.map((c, i) => Math.max(0, c - p.res[i])), m = sum(miss);
  if (p.dev[3] && m > 0 && m <= 2) {
    const res = [...miss]; for (let r = 0; sum(res) < 2; r = (r + 1) % 5) if (S.bank[r] > res[r]) res[r]++;
    if (res.every((n, i) => n <= S.bank[i])) return { t: 'play', card: 3, res };
  }
  if (p.dev[4] && m > 0) {
    let r = miss.indexOf(Math.max(...miss)), est = 0;
    S.players.forEach((o, i) => { if (i !== s) { const inc = income(S, i), t = sum(inc) || 1; est += (cards(o) * (inc[r] + 0.03)) / (t + 0.15); } });
    if (est >= 2.5) return { t: 'play', card: 4, r };
  }
  if (p.dev[2] && pieces(S, s).road <= LIMIT.road - 2 && plans(S, s).some((g) => g.k === 'longest' || g.k === 'road')) return { t: 'play', card: 2 };
  return null;
}

// First step toward a plan that can be taken right now with cards in hand or bank trades.
export function stepFor(S, s, g) {
  const p = S.players[s], cost = g.pay ?? g.cost;
  const act = g.k === 'dev' ? { t: 'dev' } : { t: g.k === 'longest' ? 'road' : g.k, at: g.at };
  if (has(p, cost)) return act;
  const rate = rates(S, s), miss = cost.map((c, i) => Math.max(0, c - p.res[i]));
  const spare = p.res.map((n, i) => Math.floor(Math.max(0, n - g.cost[i]) / rate[i]));
  if (sum(spare) < sum(miss)) return null;
  const get = miss.findIndex((n, i) => n && S.bank[i] > 0);
  if (get < 0) return null;
  let give = -1; for (let r = 0; r < 5; r++) if (spare[r] && r !== get && (give < 0 || rate[r] < rate[give] || (rate[r] === rate[give] && p.res[r] > p.res[give]))) give = r;
  return give < 0 ? null : { t: 'bank', give, get };
}

export function tradeIdea(S, s, g) {
  const p = S.players[s]; if (!g) return null;
  const miss = g.cost.map((c, i) => Math.max(0, c - p.res[i])); if (!sum(miss) || sum(miss) > 2) return null;
  const extra = p.res.map((n, i) => n - g.cost[i]), get = miss.findIndex((n) => n > 0), give = extra.indexOf(Math.max(...extra));
  if (extra[give] < 1 || give === get) return null;
  const G = [0, 0, 0, 0, 0], T = [0, 0, 0, 0, 0]; G[give] = extra[give] >= 3 ? 2 : 1; T[get] = 1;
  return { t: 'offer', give: G, get: T };
}

// What to build this turn, if anything: the top plan, or a cheaper one that does not delay it much.
export function buildMove(S, s, list) {
  const p = S.players[s], top = list[0]; if (!top) return null;
  const now = stepFor(S, s, top); if (now) return { a: now, g: top };
  const full = sum(p.res) > 7, inc = income(S, s, false), rate = rates(S, s);
  for (const g of list.slice(1)) {
    const a = stepFor(S, s, g); if (!a || (a.t === 'bank' && !full)) continue;
    const left = plus(p.res, g.pay ?? g.cost, -1), late = a.t === 'bank' ? 0 : eta(left, top.cost, inc, rate) - top.eta;
    if (full || late <= (g.k === 'dev' ? 2 : g.k === 'road' ? 1 : 5)) return { a, g };
  }
  return null;
}

export function choose(S, s, rand = Math.random, trade = true) {
  const p = S.players[s], lv = p.level ?? 2, fuzz = NOISE[lv], jig = (n) => n * (1 + (rand() - 0.5) * 2 * fuzz);
  if (S.phase === 'setup') {
    if (S.need === 'road') return { t: 'road', at: setupRoad(S, s) };
    return { t: 'settle', at: setupSites(S, s).map((x) => ({ ...x, n: jig(x.n) })).sort((a, b) => b.n - a.n)[0].v };
  }
  if (S.phase === 'discard') return { t: 'discard', res: bestDiscard(S, s, S.discard[s]) };
  if (S.offer) {
    if (s !== S.turn) return { t: 'reply', yes: points(S, S.turn, false) < 8 && dealValue(S, s, S.offer.give, S.offer.get) > (lv ? 0.06 : -0.05) };
    const w = S.offer.reply.map((r, i) => (r ? i : -1)).filter((i) => i >= 0).sort((a, b) => points(S, a, false) - points(S, b, false));
    return w.length ? { t: 'deal', with: w[0] } : { t: 'cancel' };
  }
  if (S.phase === 'robber') {
    const b = bestRobber(S, s); return b.from == null ? { t: 'robber', hex: b.hex } : { t: 'robber', hex: b.hex, from: b.from };
  }
  if (S.free > 0) {
    const g = plans(S, s).find((x) => x.k === 'longest' || x.k === 'road'), r = g ? g.at : roads(S, s)[0];
    return r == null ? { t: 'skip' } : { t: 'road', at: r };
  }
  if (S.phase === 'roll') return devMove(S, s) ?? { t: 'roll' };
  let list = plans(S, s);
  if (fuzz) list = list.map((g) => ({ ...g, score: jig(g.score) })).sort((a, b) => b.score - a.score);
  const d = devMove(S, s, list[0]); if (d) return d;
  const b = buildMove(S, s, list); if (b) return b.a;
  if (trade && lv && S.offers < 1 && points(S, s, false) < 9) {
    const t = tradeIdea(S, s, list[0]); if (t && S.players.some((o, i) => i !== s && cards(o) > 0)) return t;
  }
  return { t: 'end' };
}

// Plays one step for a seat, falling back to a legal move if the plan is refused.
export function botAction(S, s, rand) {
  if (!actors(S).includes(s)) return null;
  return choose(S, s, rand);
}
export function fallback(S, s) {
  if (S.offer) return s === S.turn ? { t: 'cancel' } : { t: 'reply', yes: false };
  if (S.free > 0) return { t: 'skip' };
  if (S.phase === 'roll') return { t: 'roll' };
  return { t: 'end' };
}
export { GOAL };
