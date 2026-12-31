// Turns the strategy brain into plain-language advice, and runs win-odds simulations.
import { DEV_COUNT, HEX, VERT, EDGE, COST, pips, sum, cards, has, points, rates, actors, apply, newGame } from './engine.js';
import { income, plans, setupSites, setupRoad, bestRobber, bestDiscard, devMove, buildMove, tradeIdea, dealValue, choose, fallback, eta, stepFor } from './bot.js';

export const RNAME = ['Forest', 'Brick', 'Rhino', 'Steel', 'Meteor'];
// What a theme calls the piece that blocks a world, and the world that pays nothing.
export const WORD = { thief: 'singularity', barren: 'the void' };
export const DNAME = ['Sentinel', 'Relic', 'Twin arcs', 'Supply drop', 'Embargo'];
export const DTEXT = [
  '', // names the piece, so it follows the theme
  'Worth 1 point. It counts by itself.',
  'Build two arcs for free.',
  'Take any two resources from the bank.',
  'Name a resource. Everyone hands you all they have of it.',
];
const thiefText = () => `Move the ${WORD.thief} and take a card from a neighbour. Three played earns the Fleet bonus.`; DTEXT[0] = thiefText();
export function setWords(names, thief, barren) { RNAME.splice(0, 5, ...names); Object.assign(WORD, { thief, barren }); DTEXT[0] = thiefText(); }
const GOALNAME = { city: 'a citadel', settle: 'an outpost', road: 'your next outpost', longest: 'the Longest Arc', dev: 'a discovery' };
export const list = (a) => a.map((n, r) => (n ? n + ' ' + RNAME[r].toLowerCase() : 0)).filter(Boolean).join(' and ');
const rolls = (n, players) => (n <= 0 ? 'within reach on your turn' : n >= 60 ? 'a long way off' : n < players * 1.5 ? 'about 1 round away' : 'about ' + Math.round(n / players) + ' rounds away');
const spotText = (S, v) => VERT[v].h.filter((h) => S.hexes[h].t < 5).map((h) => RNAME[S.hexes[h].t] + ' ' + S.hexes[h].n).join(', ');
const siteChance = (S, v) => { const n = new Set(VERT[v].h.map((h) => S.hexes[h].n).filter(Boolean)); let c = 0; n.forEach((x) => (c += pips(x))); return Math.round((c / 36) * 100); };

// Advice for the seat that owns this view: { title, why, act, mark, others, reserve, alerts }
export function advise(S) {
  const me = S.me, p = S.players[me], N = S.players.length;
  const out = { title: '', why: '', act: null, mark: null, others: [], reserve: null, alerts: [] };
  if (S.phase === 'over' || !p.res) return out;
  const mine = actors(S).includes(me), top = S.phase === 'setup' ? null : plans(S, me);

  if (top) {
    const n = sum(p.res), g = top[0];
    if (n > 7) out.alerts.push(`You hold ${n} cards. A 7 costs you ${n >> 1} of them, and that is 1 roll in 6.`);
    S.players.forEach((o, i) => { if (i !== me && points(S, i, false) >= 8) out.alerts.push(`${o.name} has ${points(S, i, false)} points. Avoid trading with them.`); });
    if (HEX[S.robber].v.some((v) => S.vert[v]?.[0] === me) && S.hexes[S.robber].n) out.alerts.push(`The ${WORD.thief} is blocking your ${RNAME[S.hexes[S.robber].t].toLowerCase()} on ${S.hexes[S.robber].n}.`);
    if (g) {
      const hold = g.cost.map((c, i) => Math.min(c, p.res[i])), miss = g.cost.map((c, i) => c - hold[i]);
      out.reserve = { goal: GOALNAME[g.k], hold, miss, when: rolls(g.eta, N), spare: p.res.map((c, i) => c - hold[i]) };
    }
  }

  if (S.phase === 'setup') {
    if (!mine) { out.title = 'Waiting for the others to settle'; return out; }
    if (S.need === 'road') {
      const e = setupRoad(S, me); out.title = 'Point your arc at open space'; out.why = 'This direction leads to the best free site nearby.';
      out.act = { t: 'road', at: e }; out.mark = { edge: [e] }; return out;
    }
    const l = setupSites(S, me).slice(0, 3);
    out.title = 'Settle the marked corner'; out.why = `${spotText(S, l[0].v)}. It pays out on ${siteChance(S, l[0].v)}% of rolls.`;
    out.act = { t: 'settle', at: l[0].v }; out.mark = { vert: l.map((x) => x.v) };
    out.others = l.slice(1).map((x) => ({ title: spotText(S, x.v), why: siteChance(S, x.v) + '% of rolls', act: { t: 'settle', at: x.v } }));
    return out;
  }
  if (S.phase === 'discard' && mine) {
    const r = bestDiscard(S, me, S.discard[me]); out.title = 'Discard ' + list(r); out.why = `This keeps what you need for ${GOALNAME[top[0]?.k ?? 'settle']}.`;
    out.act = { t: 'discard', res: r }; return out;
  }
  if (S.offer && S.turn !== me && mine) {
    const v = dealValue(S, me, S.offer.give, S.offer.get), who = S.players[S.turn], close = points(S, S.turn, false) >= 8, yes = v > 0.06 && !close;
    out.title = yes ? 'Accept this trade' : 'Decline this trade';
    out.why = v < 0 && !has(p, S.offer.get) ? 'You do not have those cards.' : close ? `${who.name} is too close to winning.` : yes ? `It brings ${GOALNAME[top[0].k]} closer.` : 'It does not bring you closer to building.';
    out.act = { t: 'reply', yes }; return out;
  }
  if (!mine) { out.title = out.reserve ? `Save for ${out.reserve.goal}` : 'Watch the board'; out.why = out.reserve ? cap(out.reserve.when) + '.' : ''; return out; }
  if (S.offer) {
    const y = S.offer.reply.map((r, i) => (r ? i : -1)).filter((i) => i >= 0).sort((a, b) => points(S, a, false) - points(S, b, false));
    out.title = y.length ? `Trade with ${S.players[y[0]].name}` : 'Nobody wants this trade'; out.why = y.length ? 'They have the fewest points of those who said yes.' : 'Withdraw it and try the bank.';
    out.act = y.length ? { t: 'deal', with: y[0] } : { t: 'cancel' }; return out;
  }
  if (S.phase === 'robber') {
    const b = bestRobber(S, me); out.title = `Send the ${WORD.thief} to ${RNAME[S.hexes[b.hex].t]?.toLowerCase() ?? WORD.barren}${S.hexes[b.hex].n ? ' ' + S.hexes[b.hex].n : ''}`;
    out.why = b.from != null ? `It slows ${S.players[b.from].name} and takes one of their ${cards(S.players[b.from])} cards.` : 'It hurts rivals without touching you.';
    out.act = { t: 'robber', hex: b.hex, ...(b.from != null && { from: b.from }) }; out.mark = { hex: [b.hex] }; return out;
  }
  if (S.free > 0) {
    const a = choose({ ...S, players: S.players.map((x) => ({ ...x, level: 2 })) }, me); out.title = 'Place your free arc here'; out.why = 'It heads for your best open site.'; out.act = a; if (a.t === 'road') out.mark = { edge: [a.at] }; return out;
  }
  const d = devMove(S, me, top[0]);
  if (d) {
    out.title = 'Play ' + DNAME[d.card]; out.act = d;
    out.why = d.card === 0 ? (S.army !== me && p.used[0] >= 2 ? 'It wins you the Fleet bonus, worth 2 points.' : 'Free your worlds and take a card.') : d.card === 3 ? `Take ${list(d.res)}. That completes ${GOALNAME[top[0].k]}.` : d.card === 4 ? `Call ${RNAME[d.r].toLowerCase()}. Rivals probably hold several.` : 'Two free arcs move you toward your next site.';
    return out;
  }
  if (S.phase === 'roll') { out.title = 'Roll the dice'; out.why = `${gainChance(S, me)}% chance that you collect something.`; out.act = { t: 'roll' }; return out; }

  const b = buildMove(S, me, top);
  const word = (a, g) => {
    if (a.t === 'bank') return [`Trade ${rates(S, me)[a.give]} ${RNAME[a.give].toLowerCase()} for ${RNAME[a.get].toLowerCase()}`, `The bank trade gets you closer to ${GOALNAME[g.k]}.`];
    if (a.t === 'city') return ['Upgrade to a citadel', `${spotText(S, a.at)}. It doubles what this site pays and adds 1 point.`];
    if (a.t === 'settle') return ['Build an outpost', `${spotText(S, a.at)}. It adds 1 point.`];
    if (a.t === 'dev') return ['Buy a discovery', `${Math.round(devOdds(S)[1].p)}% chance of a relic, worth 1 point.`];
    if (g.k === 'longest') return ['Extend your arc', g.gap === 1 ? 'This takes the Longest Arc bonus, worth 2 points.' : `You are ${g.gap} arcs from the 2-point bonus.`];
    return ['Build an arc', `It leads toward ${spotText(S, g.to)}.`];
  };
  const markOf = (a) => (a.t === 'road' ? { edge: [a.at] } : a.t === 'settle' || a.t === 'city' ? { vert: [a.at] } : null);
  if (b) {
    [out.title, out.why] = word(b.a, b.g); out.act = b.a; out.mark = markOf(b.a);
  } else {
    const t = S.offers < 2 ? tradeIdea(S, me, top[0]) : null;
    if (t) { out.title = `Offer ${list(t.give)} for ${list(t.get)}`; out.why = `It would bring ${GOALNAME[top[0].k]} within reach.`; out.act = t; } else {
      out.title = 'End your turn'; out.why = out.reserve ? `Save for ${out.reserve.goal}, ${out.reserve.when}.` : 'Nothing useful to build yet.'; out.act = { t: 'end' };
    }
  }
  const key = JSON.stringify(out.act);
  for (const g of top) {
    if (out.others.length > 1) break;
    const a = stepFor(S, me, g); if (!a || JSON.stringify(a) === key) continue;
    const [title, why] = word(a, g); if (!out.others.some((o) => o.title === title)) out.others.push({ title, why, act: a, mark: markOf(a) });
  }
  return out;
}

// The usual advice, with the Super AI's move put first and explained.
export function dress(S, base, act) {
  const me = S.me, same = (a) => JSON.stringify(a) === JSON.stringify(act); if (!act || !base.act || same(base.act)) return base;
  const rest = [{ title: base.title, why: base.why, act: base.act, mark: base.mark }, ...base.others].filter((o) => !same(o.act)).slice(0, 2), known = base.others.find((o) => same(o.act));
  const won = 'It won more often when every option was played out.', at = [act.at];
  const [title, why, mark = null] = known ? [known.title, known.why, known.mark ?? (act.t === 'settle' ? { vert: at } : null)] : {
    settle: () => [S.phase === 'setup' ? 'Settle the marked corner' : 'Build an outpost', `${spotText(S, act.at)}. ${won}`, { vert: at }], city: () => ['Upgrade to a citadel', `${spotText(S, act.at)}. ${won}`, { vert: at }],
    road: () => [S.phase === 'setup' ? 'Point your arc this way' : 'Build an arc', won, { edge: at }], dev: () => ['Buy a discovery', won], roll: () => ['Roll the dice', won], end: () => ['End your turn', 'Holding your cards won more often than building now.'],
    bank: () => [`Trade ${rates(S, me)[act.give]} ${RNAME[act.give].toLowerCase()} for ${RNAME[act.get].toLowerCase()}`, won], play: () => ['Play ' + DNAME[act.card], won], reply: () => [act.yes ? 'Accept this trade' : 'Decline this trade', won],
    robber: () => { const h = S.hexes[act.hex]; return [`Send the ${WORD.thief} to ${RNAME[h.t]?.toLowerCase() ?? WORD.barren}${h.n ? ' ' + h.n : ''}`, act.from == null ? won : `It slows ${S.players[act.from].name} and takes one of their ${cards(S.players[act.from])} cards.`, { hex: [act.hex] }]; },
    offer: () => { const w = S.players.filter((p, i) => i !== me && p.res && has(p, act.get) && dealValue(S, i, act.give, act.get) > 0.06); return [`Offer ${list(act.give)} for ${list(act.get)}`, w.length ? `${w.map((p) => p.name).join(' and ')} should accept.` : won]; },
  }[act.t]?.() ?? [base.title, base.why];
  return { ...base, title, why, act, mark, others: rest };
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);

export function gainChance(S, s) {
  const n = new Set();
  for (const v in S.vert) if (S.vert[v][0] === s) VERT[v].h.forEach((h) => { if (h !== S.robber && S.hexes[h].n) n.add(S.hexes[h].n); });
  return Math.round((sum([...n].map(pips)) / 36) * 100);
}
// Chance of receiving each resource at least once before your next turn.
export function resourceOdds(S, s) {
  return RNAME.map((_, r) => {
    const n = new Set();
    for (const v in S.vert) if (S.vert[v][0] === s) VERT[v].h.forEach((h) => { if (h !== S.robber && S.hexes[h].t === r) n.add(S.hexes[h].n); });
    return Math.round((1 - (1 - sum([...n].map(pips)) / 36) ** S.players.length) * 100);
  });
}
export function devOdds(S) {
  const p = S.players[S.me], left = DEV_COUNT.map((n, i) => n - sum(S.players.map((o) => o.used[i])) - (p.dev ? p.dev[i] + p.fresh[i] : 0)), t = sum(left) || 1;
  return left.map((n) => ({ n, p: (n / t) * 100 }));
}
export function stats(S) {
  return {
    income: S.players.map((_, i) => sum(income(S, i)) * S.players.length),
    mine: resourceOdds(S, S.me), gain: gainChance(S, S.me), dev: devOdds(S), rolls: S.rolls, count: sum(S.rolls),
    ready: ['road', 'settle', 'city', 'dev'].map((k) => eta(S.players[S.me].res ?? [0, 0, 0, 0, 0], COST[k], income(S, S.me), rates(S, S.me))),
  };
}

// ---------- win odds: fill hidden cards at random, then play the game out ----------
export function guess(view) {
  const S = structuredClone(view), me = S.me; S.log = null; S.seed = (Math.random() * 2 ** 32) | 0;
  const mix = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const known = S.players.filter((p) => p.res), res = [], dev = []; // our own seat, or everyone when the Super AI is on
  for (let r = 0; r < 5; r++) for (let i = 19 - S.bank[r] - sum(known.map((p) => p.res[r])); i > 0; i--) res.push(r);
  DEV_COUNT.forEach((n, t) => { for (let i = n - sum(S.players.map((o) => o.used[t])) - sum(known.map((p) => p.dev[t] + p.fresh[t])); i > 0; i--) dev.push(t); });
  mix(res); mix(dev);
  S.players.forEach((p, i) => {
    p.level = 2; if (p.res) return;
    p.res = [0, 0, 0, 0, 0]; for (let k = p.n; k-- > 0;) p.res[res.pop()]++;
    p.dev = [0, 0, 0, 0, 0]; p.fresh = [0, 0, 0, 0, 0]; for (let k = p.devN; k-- > 0;) p.dev[dev.pop()]++;
  });
  S.deck = dev; delete S.deckN;
  return S;
}
export function playout(view) {
  const S = guess(view);
  for (let k = 0; k < 2500 && S.phase !== 'over'; k++) {
    const s = actors(S)[0]; S.players[s].level = S.phase === 'setup' ? 1 : 2; // vary opening picks, or the odds look too certain
    const a = choose(S, s, Math.random, false);
    try { apply(S, s, a); } catch { apply(S, s, fallback(S, s)); }
  }
  return S.winner;
}
export { newGame };
