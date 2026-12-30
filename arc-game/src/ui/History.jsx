// Finished online games: totals, the record against each friend, and the latest results.
import { useEffect, useState } from 'react';
import { call } from '../net.js';
import { Avatar, Sheet } from './bits.jsx';

const day = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const names = (l) => (l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l.at(-1) : l[0]);
export default function History({ onClose }) {
  const [h, set] = useState(null), [msg, setMsg] = useState(''), load = () => { setMsg(''); call({ op: 'history' }).then((d) => set(d.history)).catch((e) => setMsg(e.message)); };
  useEffect(load, []);
  return <Sheet title="Match history" onClose={onClose}>
    {msg ? <><p className="alert" role="alert">{msg}</p><footer className="sheet__foot"><button className="btn btn--wide" onClick={load}>Try again</button></footer></> : !h ? <p className="muted">Loading your games</p> : !h.played ? <p className="muted">Finish an online game and it will show up here. Games against AI on this device are not counted.</p> : <>
      <dl className="tiles">{[['Played', h.played], ['Won', h.won], ['Win streak', h.streak], ['Best streak', h.best]].map(([t, n]) => <div key={t}><dd>{n}</dd><dt>{t}</dt></div>)}</dl>
      {h.friends.length > 0 && <section className="past"><h4>Against friends</h4><ul className="rows">{h.friends.map((f, i) => <li key={i} className="row"><Avatar p={{ name: f.name }} s={32} /><span><b>{f.name}</b><small>{f.played} {f.played === 1 ? 'game' : 'games'} together</small></span><span className="versus" aria-label={`You won ${f.mine}, ${f.name} won ${f.theirs}`}><span><b>{f.mine}</b><small>You</small></span><span><b>{f.theirs}</b><small>Them</small></span></span></li>)}</ul></section>}
      <section className="past"><h4>Latest games</h4><ul className="rows">{h.games.map((g, i) => <li key={i} className="row"><span><b>{g.won ? 'You won' : g.others.find((o) => o.won) ? `${g.others.find((o) => o.won).name} won` : 'AI won'}</b><small>{day(g.at)}, with {names([...g.others.map((o) => o.name), ...(g.ais ? [g.ais === 1 ? '1 AI player' : g.ais + ' AI players'] : [])])}</small></span><span className="muted">{g.points} points</span></li>)}</ul></section></>}
  </Sheet>;
}
