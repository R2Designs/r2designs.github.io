// The running record of everything that has happened in this game, newest first.
import { useMemo, useRef } from 'react';
import { T } from '../theme.js';
import { sum } from '../shared/engine.js';
import { DNAME, RNAME, WORD, list } from '../shared/helper.js';
import { COLORS } from '../three/models.js';
import { HUE } from './Cards.jsx';
import { Die, Icon, ResIcon } from './bits.jsx';

// The game state only carries its latest 40 events, so they are collected here and kept through a reload.
export function useLog(S) {
  const store = useRef(null), id = S && S.hexes.map((h) => h.t + '.' + h.n).join() + '|' + S.players.map((p) => p.name).join();
  return useMemo(() => {
    if (!S) return [];
    if (store.current?.id !== id) { let old = null; try { old = JSON.parse(localStorage.arcLog ?? 'null'); } catch {} store.current = old?.id === id && !(old.items.at(-1)?.i >= S.logN) ? old : { id, items: [] }; }
    const last = store.current.items.at(-1)?.i ?? -1, add = S.log.filter((l) => l.i > last).map(({ from, ...l }) => (typeof l.k === 'number' ? { ...l, k: 'bank', n: l.k } : l)); // older servers save a bank trade's rate as its kind
    if (add.length) { store.current = { id, items: [...store.current.items, ...add].slice(-1500) }; try { localStorage.arcLog = JSON.stringify(store.current); } catch {} }
    return store.current.items;
  }, [S, id]);
}

const Got = ({ a }) => <span className="got">{a.map((n, r) => n > 0 && <span key={r} role="img" aria-label={`${n} ${RNAME[r].toLowerCase()}`}>{n}<ResIcon r={r} s={16} /></span>)}</span>;
function rows(l, S) {
  const r = (i) => RNAME[i].toLowerCase(), name = (i) => (i === S.me ? 'you' : S.players[i].name), me = l.p === S.me, one = (what) => [[l.p, what]];
  switch (l.k) {
    case 'roll': return [[l.p, <>rolled <Die n={l.d[0]} /><Die n={l.d[1]} /> <b>{l.d[0] + l.d[1]}</b></>, 'head']];
    case 'gain': { const got = l.all.map((a, i) => [i, <>got <Got a={a} /></>, sum(a)]).filter((x) => x[2]).map(([i, t]) => [i, t]); return got.length ? got : [[null, 'Nobody collected anything']]; }
    case 'road': return one('built an arc'); case 'settle': return one('built an outpost'); case 'city': return one('raised a citadel'); case 'dev': return one('bought a discovery');
    case 'play': return one(<><b style={{ color: HUE[l.c] }}>played {DNAME[l.c]}</b>{l.res && <> and took <Got a={l.res} /></>}</>); case 'discard': return one(`gave up ${l.n} cards`); case 'robber': return one(`moved the ${WORD.thief}`);
    case 'steal': return one(`took ${l.r == null ? 'a card' : '1 ' + r(l.r)} from ${name(l.o)}`);
    case 'bank': return one(`traded ${l.n} ${r(l.give)} for 1 ${r(l.get)} with the bank`); case 'offer': return one(`offered ${list(l.give)} for ${list(l.get)}`);
    case 'deal': return one(`traded ${list(l.give)} for ${list(l.get)} with ${name(l.o)}`); case 'embargo': return [[l.p, `collected ${l.n} ${r(l.r)} from everyone`], ...(l.by ?? []).map((n, i) => [i, `gave up ${n} ${r(l.r)}`, n]).filter((x) => x[2]).map(([i, t]) => [i, t])];
    case 'longest': return one(`${me ? 'have' : 'has'} the Longest Arc (${l.n})`); case 'army': return one(`${me ? 'have' : 'has'} the largest fleet (${l.n})`); case 'win': return one('won the game');
    default: return [];
  }
}
export function LogList({ items, S }) {
  const all = useMemo(() => items.flatMap((l) => rows(l, S).map((x, j) => ({ key: l.i + '-' + j, x }))).reverse(), [items, S, T.id]);
  if (!all.length) return <p className="muted log__none">Moves will appear here once the game starts.</p>;
  return <ol className="log__list" role="log" aria-label="Game log, newest first">{all.map(({ key, x: [p, text, kind] }) => <li key={key} className={kind === 'head' ? 'log__head' : ''}>{p == null ? <span className="muted">{text}</span> : <><b className="log__who" style={{ color: COLORS[S.players[p].color] }}>{p === S.me ? 'You' : S.players[p].name}</b> {text}</>}</li>)}{items[0]?.i > 0 && <li className="muted">Earlier moves are not available</li>}</ol>;
}
export const LogPanel = (p) => <section className="log glass" aria-label="Game log"><h2><Icon n="log" s={18} />Log</h2><LogList {...p} /></section>;
