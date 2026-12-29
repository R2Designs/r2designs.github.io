// The five discovery cards: their pictures, and the moment one is played, which every player sees.
import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { DNAME, RNAME } from '../shared/helper.js';
import { COLORS } from '../three/models.js';
import { T, artUrl, useTheme } from '../theme.js';

import { Avatar, ResIcon } from './bits.jsx';

// Sentinel violet, Relic gold, Twin arcs cyan, Supply drop orange, Embargo red.
export const HUE = ['#b48cff', '#ffcf5c', '#5fe3f7', '#ff9f4a', '#ff6b62'];
const DARK = ['#150a2c', '#2a1804', '#04202c', '#2b1405', '#2c0709'], MID = ['#4a2596', '#96640f', '#0f6f8a', '#a04c10', '#a11f26'];
const STARS = [[18, 26], [52, 12], [150, 20], [184, 48], [12, 84], [186, 104], [30, 130], [172, 150], [66, 38], [134, 44]];

const ART = [
  // a guard ship in front of the singularity
  (u) => <>
    <defs><linearGradient id={u + 'a'}><stop offset="0" stopColor="#ff9d5c" /><stop offset=".5" stopColor="#ffe9d2" /><stop offset="1" stopColor="#a86bff" /></linearGradient></defs>
    <g transform="rotate(-16 100 88)"><ellipse cx="100" cy="88" rx="88" ry="25" fill="none" stroke={`url(#${u}a)`} strokeWidth="13" opacity=".9" /><circle cx="100" cy="88" r="40" fill="#07030f" stroke="#e9d5ff" strokeWidth="4" /><path d="M12 88a88 25 0 0 0 176 0" fill="none" stroke={`url(#${u}a)`} strokeWidth="13" /><path d="M14 94a88 25 0 0 0 172 0" fill="none" stroke="#fff" strokeWidth="2" opacity=".7" /></g>
    <path d="M92 208h16l-8 26z" fill="#8fe9ff" /><path d="M100 112l18 46 38 40-36-6-9 18H89l-9-18-36 6 38-40z" fill="#332a52" /><path d="M100 112v98H89l-9-18-36 6 38-40z" fill="#e4def5" /><path d="M100 112l18 46 38 40-36-6-9 18h-11z" fill="#8d7fb8" /><path d="M100 138l9 20-9 14-9-14z" fill="#5fe3f7" /><path d="M80 192l-36 6 20-21zM120 192l36 6-20-21z" fill="#b48cff" />
  </>,
  // an ancient monolith
  (u) => <>
    <defs><linearGradient id={u + 'a'} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff3c4" /><stop offset="1" stopColor="#e09a1f" /></linearGradient></defs>
    {[-50, -28, -8, 14, 34, 56].map((r) => <path key={r} d="M100 110L92-60h16z" fill="#ffdf8a" opacity=".16" transform={`rotate(${r} 100 110)`} />)}
    <ellipse cx="100" cy="196" rx="82" ry="20" fill="#1a0f03" /><ellipse cx="100" cy="192" rx="60" ry="13" fill="#7a4e0c" />
    <path d="M100 32l28 30-8 130H80L72 62z" fill="#a8690c" /><path d="M100 32v160H80L72 62z" fill={`url(#${u}a)`} />
    <path d="M100 74l13 15-13 15-13-15zM100 112v44M88 124h24M91 140h18" fill="none" stroke="#fffbe8" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" />
    <path d="M26 118a76 21 0 0 0 148 0" fill="none" stroke="#ffe39a" strokeWidth="6" strokeLinecap="round" /><circle cx="26" cy="117" r="7" fill="#fff3c4" /><circle cx="174" cy="117" r="7" fill="#fff3c4" />
  </>,
  // two bridges of light between worlds
  (u) => <>
    <defs><linearGradient id={u + 'a'} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#dffbff" /><stop offset="1" stopColor="#1fb6d6" /></linearGradient></defs>
    <path d="M-10 240c30-52 190-52 220 0z" fill="#0a3b4c" /><path d="M-10 240c30-52 190-52 220 0" fill="none" stroke="#5fe3f7" strokeWidth="3" opacity=".6" />
    {[[78, 15], [44, 13]].map(([r, w]) => <g key={r} fill="none" strokeLinecap="round"><path d={`M${100 - r} 178a${r} ${r * 1.45} 0 0 1 ${r * 2} 0`} stroke="#5fe3f7" strokeWidth={w + 14} opacity=".18" /><path d={`M${100 - r} 178a${r} ${r * 1.45} 0 0 1 ${r * 2} 0`} stroke={`url(#${u}a)`} strokeWidth={w} /><path d={`M${100 - r} 178a${r} ${r * 1.45} 0 0 1 ${r * 2} 0`} stroke="#fff" strokeWidth="3" opacity=".85" /></g>)}
    {[22, 56, 144, 178].map((x) => <g key={x}><path d={`M${x - 13} 178l13-7 13 7v20l-13 8-13-8z`} fill="#e8fbff" /><path d={`M${x} 185l13-7v20l-13 8z`} fill="#5b98aa" /><path d={`M${x - 13} 178l13-7 13 7-13 7z`} fill="#fff" /></g>)}
  </>,
  // a crate under a parachute
  (u) => <>
    <defs><linearGradient id={u + 'a'}><stop offset="0" stopColor="#fff0de" /><stop offset="1" stopColor="#ff9f4a" /></linearGradient></defs>
    <path d="M58 122L30 74M142 122l28-48M88 134L78 72M112 134l10-62" stroke="#ffe2c2" strokeWidth="2.5" /><path d="M26 78c0-76 148-76 148 0-12-11-26-11-37 0-11-11-26-11-37 0-11-11-26-11-37 0-11-11-25-11-37 0z" fill={`url(#${u}a)`} /><path d="M63 78c2-34 14-52 37-57-40 0-74 22-74 57 12-11 26-11 37 0zM137 78c-2-34-14-52-37-57 40 0 74 22 74 57-12-11-26-11-37 0z" fill="#d95f14" />
    <path d="M100 112l52 24-52 25-52-25z" fill="#ffd29c" /><path d="M48 136l52 25v58l-52-25z" fill="#e08a34" /><path d="M152 136l-52 25v58l52-25z" fill="#93500f" />
    <path d="M68 145.500l12 6v58l-12-6zM132 145.500l-12 6v58l12-6z" fill="#3a2006" /><path d="M68 145.500l52-24.500 12 6-52 24.500zM132 145.500L80 121l-12 6 52 24.500z" fill="#5c350d" />
  </>,
  // a world behind a locked ring
  (u) => <>
    <defs><radialGradient id={u + 'a'} cx=".35" cy=".3"><stop offset="0" stopColor="#ffd0b8" /><stop offset=".55" stopColor="#d2473a" /><stop offset="1" stopColor="#5a0f14" /></radialGradient></defs>
    <circle cx="100" cy="100" r="52" fill={`url(#${u}a)`} /><path d="M52 84c22 10 60-8 90 6M50 112c30-8 62 14 98 0" fill="none" stroke="#ffb59a" strokeWidth="5" opacity=".5" strokeLinecap="round" />
    <path d="M100 18l71 41v82l-71 41-71-41V59z" fill="none" stroke="#ff6b62" strokeWidth="20" opacity=".22" /><path d="M100 18l71 41v82l-71 41-71-41V59z" fill="none" stroke="#ffe0dc" strokeWidth="9" strokeDasharray="22 9" />
    <path d="M80 158v-18a20 20 0 0 1 40 0v18" fill="none" stroke="#f3eef0" strokeWidth="10" /><rect x="64" y="154" width="72" height="54" rx="9" fill="#f3eef0" /><path d="M100 154h27a9 9 0 0 1 9 9v36a9 9 0 0 1-9 9h-27z" fill="#b9a6ab" /><path d="M100 170a9 9 0 0 1 5 16.500V197H95v-10.500A9 9 0 0 1 100 170z" fill="#3a0a0f" />
  </>,
];
export function CardFace({ c, named }) {
  useTheme(); const u = 'c' + useId().replace(/\W/g, '') + c, [l, t, w, h] = T.window;
  return <span className="dcard" style={{ '--a': HUE[c], backgroundImage: `url(${artUrl('cards/card-steel')})` }} role={named ? undefined : 'img'} aria-label={named ? undefined : DNAME[c]}>
    <svg viewBox="0 0 200 230" preserveAspectRatio="xMidYMid slice" style={{ left: l + '%', top: t + '%', width: w + '%', height: h + '%' }} aria-hidden="true">
      <defs><radialGradient id={u + 'bg'} cx=".5" cy=".42" r=".75"><stop offset="0" stopColor={MID[c]} /><stop offset="1" stopColor={DARK[c]} /></radialGradient></defs>
      <rect x="-40" y="-40" width="280" height="310" fill={`url(#${u}bg)`} />{STARS.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i % 3 ? 1.2 : 2} fill="#fff" opacity=".7" />)}{ART[c](u)}
    </svg>{named && <b>{DNAME[c]}</b>}</span>;
}

// Everything worth showing off in a batch of events: cards played, and hidden Relics once the game is won.
export function reveals(fresh, S) {
  const out = fresh.filter((l) => l.k === 'play').map((l) => {
    const e = fresh.find((x) => x.k === 'embargo' && x.i > l.i), a = fresh.find((x) => x.k === 'army' && x.i > l.i);
    return { id: l.i, p: l.p, c: l.c, r: l.r, res: l.res, n: e?.n, by: e?.by, army: a?.n, free: S.free };
  });
  const w = fresh.find((l) => l.k === 'win'), p = w && S.players[w.p], n = p?.dev ? p.dev[1] + p.fresh[1] : 0;
  if (n) out.push({ id: w.i, p: w.p, c: 1, n });
  return out;
}
export const headline = (v, S) => `${v.p === S.me ? 'You' : S.players[v.p].name} ${v.c === 1 ? 'revealed' : 'played'} ${v.c === 1 && v.n > 1 ? v.n + ' Relics' : DNAME[v.c]}`;
export function effect(v, S) {
  const me = v.p === S.me, n = S.players[v.p].name;
  if (v.c === 0) return me ? 'Move the singularity to a new world and take a card from a player beside it.' : `${n} moves the singularity to a new world and takes a card from a player beside it.`;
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
      <div className="reveal__flip"><img src={artUrl('cards/card-back')} alt="" /><CardFace c={v.c} named /></div></div>
    <div className="reveal__text" role="status"><h2><Avatar p={p} src={room?.members.find((m) => m.seat === v.p)?.avatar} s={32} /><span>{headline(v, S)}</span></h2><p>{effect(v, S)}</p>
      {v.c === 3 && v.res && <div className="reveal__loot">{v.res.flatMap((n, r) => Array.from({ length: n }, (_, i) => <span key={r + '-' + i}><ResIcon r={r} s={48} />{RNAME[r]}</span>))}</div>}
      {v.c === 4 && v.n > 0 && <div className="reveal__loot">{v.by?.map((n, i) => n > 0 && <span key={i} className="reveal__pay"><Avatar p={S.players[i]} s={24} /><b>{i === S.me ? 'You' : S.players[i].name}</b><em>{n}<ResIcon r={v.r} s={20} /></em></span>)}{!v.by && <span className="reveal__pay"><em>{v.n}<ResIcon r={v.r} s={20} /></em></span>}</div>}
      {v.army > 0 && <p className="reveal__bonus">{v.p === S.me ? 'You now have' : p.name + ' now has'} the largest fleet, worth 2 points.</p>}
    </div></div></div>;
}
export const loot = (v) => (v.res ? v.res.flatMap((n, r) => Array(n).fill(r)) : []);
