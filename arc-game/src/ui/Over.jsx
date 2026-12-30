// The end of a game: who won, and where every point came from.
import { useState } from 'react';
import { GOAL, score, sum } from '../shared/engine.js';
import { COLORS } from '../three/models.js';
import { Avatar } from './bits.jsx';
import { specialUrl } from './Cards.jsx';
import { Said, SayButton } from './Say.jsx';

// Fixed order and colours, checked for colour-blind readers on this panel's background.
const FROM = [['Outposts', '#338ced'], ['Citadels', '#e76624'], ['Longest Arc', '#00a888'], ['Fleet', '#d28e05'], ['Relics', '#e24d8b']];
const pt = (n) => `${n} ${n === 1 ? 'point' : 'points'}`;

export default function Over({ S, room, says, onSay, onAgain, onRematch, onLeave, onLook }) {
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const won = S.winner === S.me, w = S.players[S.winner], rows = S.players.map((p, i) => ({ p, i, by: score(S, i) })).map((r) => ({ ...r, n: sum(r.by) })).sort((a, b) => (b.i === S.winner) - (a.i === S.winner) || b.n - a.n);
  const top = rows[0], most = top.by.indexOf(Math.max(...top.by)), max = Math.max(GOAL, ...rows.map((r) => r.n)), used = FROM.map((_, k) => rows.some((r) => r.by[k]));
  const title = won ? 'You won' : `${w.name} won`, fit = Math.max(Math.ceil(title.length / 2), ...title.split(/\s+/).map((x) => x.length)); // letters per line, so long names shrink to two lines
  const next = room?.config.next, asked = next && room.config.by !== room.members.find((m) => m.seat === S.me)?.name ? room.config.by : null;
  const rematch = async () => { setBusy(true); setMsg(''); try { await onRematch(); } catch (e) { setMsg(e.message); setBusy(false); } };
  return <div className="veil veil--over"><section className="over" style={{ '--c': w.color ? COLORS[w.color] : '#ffffff' }} role="dialog" aria-label="Game over">
    <img className="over__art" src={specialUrl('win-' + (['outposts', 'citadels'][most] ?? 'relics'))} alt="" />
    {onSay && <SayButton onSay={onSay} color={S.players[S.me].color} />}
    <header><h1 style={{ '--n': fit }}>{title}</h1><p className="muted">{top.by[most]} of {won ? 'your' : 'their'} {top.n} points came from {['outposts', 'citadels', 'the Longest Arc', 'the largest fleet', 'Relics'][most]}. The game took {S.turnNo} turns.</p></header>
    <div className="tally"><ul className="tally__key" aria-hidden="true">{FROM.map(([n, c], k) => used[k] && <li key={n}><i style={{ background: c }} />{n}</li>)}</ul>
      <ol>{rows.map(({ p, i, by, n }) => <li key={i}><div className="tally__who"><Avatar p={p} src={room?.members.find((m) => m.seat === i)?.avatar} s={24} /><b>{i === S.me ? 'You' : p.name}</b><Said says={says} seat={i} color={p.color} /><strong aria-label={pt(n)}>{n}</strong></div>
        <div className="tally__bar" role="img" aria-label={FROM.map(([t], k) => by[k] && `${t} ${by[k]}`).filter(Boolean).join(', ')}>{FROM.map(([t, c], k) => by[k] > 0 && <span key={t} title={`${t}: ${pt(by[k])}`} style={{ flexGrow: by[k], '--k': c }}>{by[k]}</span>)}{max > n && <em style={{ flexGrow: max - n }} />}</div></li>)}</ol></div>
    {asked && <p className="over__ask" role="status"><b>{asked}</b> wants a rematch</p>}{msg && <p className="alert" role="alert">{msg}</p>}
    <footer className="sheet__foot"><button className="btn btn--ghost" onClick={onLook}>View board</button><button className="btn btn--soft" onClick={onLeave}>Home</button>{onAgain && <button className="btn over__go" onClick={onAgain}>Play again</button>}{onRematch && <button className="btn over__go" disabled={busy} onClick={rematch}>{busy ? 'Opening' : next ? 'Join rematch' : 'Rematch'}</button>}</footer></section></div>;
}
