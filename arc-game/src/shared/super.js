// Super AI: plays every option out to the end many times and keeps the one that wins most.
// It reads rivals' hands, so it is only ever used against AI: solo games, and rooms where the owner is the only person (see rooms.js).
import { HEX, actors, apply, has, points, roads, victims } from './engine.js';
import { choose, dealValue, devMove, fallback, plans, setupSites, stepFor } from './bot.js';
import { guess } from './helper.js';

// Trades that help us and that someone at the table would really accept.
function deals(S, me) {
  if (S.offers >= 2) return []; const out = [], one = (r) => [0, 1, 2, 3, 4].map((i) => +(i === r));
  for (let g = 0; g < 5; g++) for (let t = 0; t < 5; t++) {
    if (g === t || !S.players[me].res[g]) continue; const give = one(g), get = one(t), n = dealValue(S, me, get, give); if (n < 0.03) continue;
    if (points(S, me, false) < 8 && S.players.some((p, i) => i !== me && has(p, get) && dealValue(S, i, give, get) > 0.06)) out.push({ n, a: { t: 'offer', give, get } });
  }
  return out.sort((a, b) => b.n - a.n).slice(0, 2).map((x) => x.a);
}

// Everything worth trying here. The usual move always comes first.
export function options(S, me) {
  if (!actors(S).includes(me) || S.phase === 'over') return [];
  const L = [choose(S, me, Math.random, false)];
  if (S.phase === 'setup') L.push(...(S.need === 'road' ? roads(S, me).map((at) => ({ t: 'road', at })) : setupSites(S, me).slice(0, 7).map((x) => ({ t: 'settle', at: x.v }))));
  else if (S.offer) { if (S.turn !== me) L.push(...(has(S.players[me], S.offer.get) ? [{ t: 'reply', yes: true }] : []), { t: 'reply', yes: false }); }
  else if (S.phase === 'robber') HEX.forEach((_, hex) => { if (hex !== S.robber) victims(S, me, hex).forEach((from) => L.push({ t: 'robber', hex, from })); });
  else if (S.phase === 'main' && !S.free) {
    const p = plans(S, me), d = devMove(S, me, p[0]); if (d) L.push(d);
    for (const g of p.slice(0, 5)) { const a = stepFor(S, me, g); if (a) L.push(a); } L.push(...deals(S, me), { t: 'end' });
  }
  const seen = new Set(); return L.filter((a) => { const k = JSON.stringify(a); return !seen.has(k) && seen.add(k); });
}

// One finished game after playing `a`. Points count a little, which steadies small samples.
function trial(G, a, me) {
  const S = structuredClone(G); try { apply(S, me, a); } catch { return null; }
  for (let k = 0; k < 2500 && S.phase !== 'over'; k++) {
    const s = actors(S)[0]; S.players[s].level = S.phase === 'setup' ? 1 : 2; const m = choose(S, s, Math.random, false);
    try { apply(S, s, m); } catch { apply(S, s, fallback(S, s)); }
  }
  return (S.winner === me ? 1 : 0) + 0.05 * points(S, me);
}

// Resolves to the best action, or null when there is nothing to choose. `ms` is the time it may think.
export async function best(S, me, ms, rest = () => {}, dead = () => false) {
  let L = options(S, me).map((a) => ({ a, r: [] })); if (L.length < 2) return L[0]?.a ?? null;
  const usual = L[0], mean = (x) => x.r.reduce((n, v) => n + v, 0) / x.r.length;
  for (let round = 1; round <= 3 && L.length > 1; round++) {
    const end = performance.now() + ms / 3;
    do {
      const G = guess(S); let bad = false; for (const x of L) { const v = trial(G, x.a, me); if (v == null) { x.dead = bad = true; } else x.r.push(v); }
      if (bad) L = L.filter((x) => !x.dead); await rest(); if (dead()) return null;
    } while (performance.now() < end && L.length > 1);
    if (round < 3) { const keep = [...L].sort((a, b) => mean(b) - mean(a)).slice(0, Math.max(2, Math.ceil(L.length / 2))); if (!usual.dead && !keep.includes(usual)) keep.push(usual); L = keep; }
  }
  const top = [...L].sort((a, b) => mean(b) - mean(a))[0]; if (!top || top === usual || usual.dead) return (top ?? usual).a;
  // Same games for both, so compare them pair by pair and only leave the usual move for a clear gain.
  const d = top.r.map((v, i) => v - usual.r[i]), m = d.reduce((n, v) => n + v, 0) / d.length, sd = Math.sqrt(d.reduce((n, v) => n + (v - m) ** 2, 0) / Math.max(1, d.length - 1));
  return d.length > 3 && m > sd / Math.sqrt(d.length) ? top.a : usual.a;
}
