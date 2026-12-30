// The special cards: five discoveries and two bonuses. Their pictures, and the moment one turns up, which every player sees.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { DNAME, RNAME, WORD } from '../shared/helper.js';
import { T } from '../theme.js';
import { COLORS } from '../three/models.js';
import { Avatar, ResIcon } from './bits.jsx';

// Sentinel violet, Relic gold, Twin arcs cyan, Supply drop orange, Embargo red, then the two bonus cards.
export const HUE = ['#b48cff', '#ffcf5c', '#5fe3f7', '#ff9f4a', '#ff6b62', '#5fe3f7', '#ffcf5c'];
// Themes may bring their own set; the others share the space one. There are five Relics, so each player's look different.
const PIC = ['sentinel', 'relic', 'twin-arcs', 'supply-drop', 'embargo', 'longest-arc', 'largest-fleet'], NAME = [...DNAME, 'Longest Arc', 'Largest fleet'];
export const LONGEST = 5, FLEET = 6;
export const specialUrl = (n) => `${import.meta.env.BASE_URL}art/${T.special ?? ''}special/${n}.webp`;
const picUrl = (c, seat = 0) => specialUrl(PIC[c] + (c === 1 ? `-${(seat % 5) + 1}` : ''));
// Fetched while the game is quiet, so a card is never blank when it turns over.
export const preload = () => ['back', ...PIC.flatMap((p, c) => (c === 1 ? [0, 1, 2, 3].map((s) => `relic-${s + 1}`) : p))].map((n) => { const i = new Image(); i.src = specialUrl(n); return i; });
export const CardFace = ({ c, seat, named }) => <span className="dcard" style={{ '--a': HUE[c], backgroundImage: `url(${picUrl(c, seat)})` }} role={named ? undefined : 'img'} aria-label={named ? undefined : NAME[c]}>{named && <b>{NAME[c]}</b>}</span>;

// Everything worth showing off in a batch of events: cards played, and hidden Relics once the game is won.
export function reveals(fresh, S) {
  const out = fresh.filter((l) => l.k === 'play').map((l) => {
    const e = fresh.find((x) => x.k === 'embargo' && x.i > l.i);
    return { id: l.i, p: l.p, c: l.c, r: l.r, res: l.res, n: e?.n, by: e?.by, free: S.free };
  });
  const w = fresh.find((l) => l.k === 'win'), p = w && S.players[w.p], n = p?.dev ? p.dev[1] + p.fresh[1] : 0;
  if (n) out.push({ id: w.i, p: w.p, c: 1, n });
  return out;
}
// Bonus cards changing hands, shown once the piece or card that won them is on the board. The win screen covers them at the end.
export const awards = (fresh, S) => (S.phase === 'over' ? [] : fresh.filter((l) => l.k === 'longest' || l.k === 'army').map((l) => ({ id: l.i + 'b', p: l.p, c: l.k === 'army' ? FLEET : LONGEST, n: l.n })));
export const headline = (v, S) => v.c > 4 ? `${v.p === S.me ? 'You take' : S.players[v.p].name + ' takes'} the ${v.c === FLEET ? 'largest fleet' : 'Longest Arc'}` : `${v.p === S.me ? 'You' : S.players[v.p].name} ${v.c === 1 ? 'revealed' : 'played'} ${v.c === 1 && v.n > 1 ? v.n + ' Relics' : DNAME[v.c]}`;
export function effect(v, S) {
  const me = v.p === S.me, n = S.players[v.p].name;
  if (v.c === LONGEST) return `${v.n} arcs in a row, worth 2 points until someone builds a longer one.`;
  if (v.c === FLEET) return `${v.n} Sentinels played, worth 2 points until someone plays more.`;
  if (v.c === 0) return me ? `Move the ${WORD.thief} to a new world and take a card from a player beside it.` : `${n} moves the ${WORD.thief} to a new world and takes a card from a player beside it.`;
  if (v.c === 1) return `Hidden until now, worth ${v.n === 1 ? '1 point' : v.n + ' points'}.`;
  if (v.c === 2) return `${me ? 'Build' : n + ' builds'} ${v.free === 1 ? '1 arc' : '2 arcs'} for free.`;
  if (v.c === 3) return v.res ? `${me ? 'You take' : n + ' takes'} these from the bank.` : `${me ? 'You take' : n + ' takes'} any 2 resources from the bank.`;
  const r = RNAME[v.r].toLowerCase(); return v.n === 0 ? `Everyone must hand over their ${r}, but nobody had any.` : `Everyone hands ${me ? 'you' : n} all of their ${r}.`;
}

// The card turns over in the middle of the board, says what it does, then flies to where it takes effect.
export function Reveal({ v, S, room, leaving, to, onSkip }) {
  const card = useRef(null), p = S.players[v.p], calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  useLayoutEffect(() => {
    if (!leaving || calm || !card.current) return; const a = card.current.getBoundingClientRect(), t = to?.(); if (!t) return;
    card.current.animate([{ transform: 'none' }, { transform: `translate(${t.x - a.left - a.width / 2}px, ${t.y - a.top - a.height / 2}px) scale(.12) rotate(8deg)`, opacity: 0.6 }], { duration: 480, easing: 'cubic-bezier(.5,0,.8,.6)', fill: 'forwards' });
  }, [leaving]);
  useEffect(() => { const k = (e) => { if (['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); e.stopPropagation(); onSkip(); } }; if (leaving) return; addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true); }, [leaving, onSkip]);
  return <div className={'reveal' + (leaving ? ' reveal--out' : '')} style={{ '--a': HUE[v.c], '--c': COLORS[p.color] }} onClick={onSkip}><div className="reveal__box">
    <div className="reveal__card" ref={card}><i className="reveal__glow" /><i className="reveal__ring" /><i className="reveal__ring" />
      <div className="reveal__flip"><img src={specialUrl('back')} alt="" /><CardFace c={v.c} seat={v.p} named /></div></div>
    <div className="reveal__text" role="status"><h2><Avatar p={p} src={room?.members.find((m) => m.seat === v.p)?.avatar} s={32} /><span>{headline(v, S)}</span></h2><p>{effect(v, S)}</p>
      {v.c === 3 && v.res && <div className="reveal__loot">{v.res.flatMap((n, r) => Array.from({ length: n }, (_, i) => <span key={r + '-' + i}><ResIcon r={r} s={48} />{RNAME[r]}</span>))}</div>}
      {v.c === 4 && v.n > 0 && <div className="reveal__loot">{v.by?.map((n, i) => n > 0 && <span key={i} className="reveal__pay"><Avatar p={S.players[i]} s={24} /><b>{i === S.me ? 'You' : S.players[i].name}</b><em>{n}<ResIcon r={v.r} s={20} /></em></span>)}{!v.by && <span className="reveal__pay"><em>{v.n}<ResIcon r={v.r} s={20} /></em></span>}</div>}
    </div></div></div>;
}
export const loot = (v) => (v.res ? v.res.flatMap((n, r) => Array(n).fill(r)) : []);
