// Quick reactions between people in a room. Only the number travels, so nobody can send typed text.
// The order is shared by every version of the game: add new ones at the end and raise SAYS in rooms.js.
import { useEffect, useRef, useState } from 'react';
import { COLORS } from '../three/models.js';
import { play } from '../sound.js';
import { Icon } from './bits.jsx';
import { Emote } from './Emotes.jsx';

// Plain text is a phrase. A pair is a drawing and its spoken name.
export const SAY = ['Nice move', 'Trade with me?', 'Thank you', 'Sorry!', 'Your turn!', 'Good game', ['clap', 'Clap'], ['laugh', 'Laugh'], ['wow', 'Surprised'], ['cry', 'Cry'], ['fire', 'Fire'], ['look', 'Watching'], ['finger', 'Middle finger'], ['fingers', 'Double middle finger']];
const all = SAY.map((x, i) => [x, i]), words = all.filter(([x]) => typeof x === 'string'), faces = all.filter(([x]) => typeof x !== 'string');

export function SayButton({ onSay, color }) {
  const [open, setOpen] = useState(false), [wait, setWait] = useState(false), ref = useRef(null), t = useRef(0);
  useEffect(() => { if (!open) return; const f = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !ref.current?.contains(e.target)) setOpen(false); }; addEventListener('pointerdown', f); addEventListener('keydown', f); return () => { removeEventListener('pointerdown', f); removeEventListener('keydown', f); }; }, [open]);
  useEffect(() => () => clearTimeout(t.current), []);
  const send = (i) => { setOpen(false); setWait(true); t.current = setTimeout(() => setWait(false), 1400); onSay(i); };
  return <div className="sayer" ref={ref}><button type="button" className={'ib glass' + (open ? ' on' : '')} aria-label="Send a reaction" aria-expanded={open} title="Send a reaction" onClick={() => setOpen(!open)}><Icon n="chat" /></button>
    {open && <div className="saymenu glass"><div className="saymenu__faces">{faces.map(([[n, name], i], k) => <button key={i} type="button" disabled={wait} aria-label={name} title={name} style={{ '--i': k }} onClick={() => send(i)}><Emote n={n} color={color} /></button>)}</div><div className="saymenu__words">{words.map(([x, i]) => <button key={i} type="button" disabled={wait} onClick={() => send(i)}>{x}</button>)}</div></div>}</div>;
}
// The latest reaction from one seat, springing out beside that player.
export function Said({ says, seat, color }) {
  const x = says?.find((s) => s.seat === seat), what = x && SAY[x.say];
  useEffect(() => { if (x) play('say'); }, [x?.id]);
  if (!what) return null; const drawn = typeof what !== 'string';
  return <span key={x.id} className={'said' + (drawn ? ' said--face' : '')} style={{ '--c': COLORS[color] }} role="status">{drawn ? <><i className="said__ring" /><Emote n={what[0]} color={color} live /><span className="sr">{what[1]}</span></> : what}</span>;
}
