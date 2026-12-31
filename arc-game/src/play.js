// Game sessions. Both kinds expose the same shape: { view, act, room?, leave }.
import { useCallback, useEffect, useRef, useState } from 'react';
import { newGame, apply, actors, viewFor, peekFor, cleanName } from './shared/engine.js';
import { botAction, fallback } from './shared/bot.js';
import { call, listen } from './net.js';

export const myName = { get: () => { try { return cleanName(localStorage.arcName); } catch { return ''; } }, set: (n) => { try { localStorage.arcName = cleanName(n); } catch {} } };
export const BOTS = ['Vega', 'Orion', 'Lyra'];
export const saved = () => { try { const s = JSON.parse(localStorage.arcSolo); return s?.state?.phase !== 'over' ? s : null; } catch { return null; } };
export function newSolo({ rivals, level, color, name, names = [] }) {
  const rest = [0, 1, 2, 3].filter((c) => c !== color);
  return { state: newGame([{ name: cleanName(name) || 'You', color }, ...BOTS.slice(0, rivals).map((n, i) => ({ name: cleanName(names[i]) || n, color: rest[i], bot: true, level }))], (Math.random() * 2 ** 31) | 0) };
}
// How long the table needs before the next automatic move, so everyone sees what the last one did.
export function pause(S, usual) {
  const k = S.log.at(-1)?.k; if (k === 'army') return 8400; if (k === 'play' || k === 'embargo') return 4400; if (k === 'longest') return 4800;
  return k === 'robber' || k === 'steal' ? 1700 : k === 'gain' && S.log.at(-2)?.k === 'roll' ? usual + 300 : usual;
}
export function stepBot(S) {
  const s = actors(S).find((i) => S.players[i].bot); if (s == null) return false;
  try { apply(S, s, botAction(viewFor(S, s), s)); } catch { apply(S, s, fallback(S, s)); } return true;
}

export function useSolo(start, sup) {
  const look = sup ? peekFor : viewFor, ref = useRef(start), [view, setView] = useState(() => start && look(start.state, 0));
  const push = useCallback(() => { localStorage.arcSolo = JSON.stringify(ref.current); setView(look(ref.current.state, 0)); }, [look]);
  useEffect(() => { if (ref.current) setView(look(ref.current.state, 0)); }, [look]);
  useEffect(() => { if (start && ref.current !== start) { ref.current = start; push(); } }, [start, push]);
  useEffect(() => {
    if (!view) return; const S = ref.current.state, s = actors(S).find((i) => S.players[i].bot); if (s == null) return;
    const t = setTimeout(() => { if (stepBot(S)) push(); }, S.phase === 'setup' ? 900 : S.offer ? 800 : pause(S, 1050)); return () => clearTimeout(t);
  }, [view, push]);
  const act = useCallback(async (a) => { apply(ref.current.state, 0, a); push(); }, [push]);
  return { view, act };
}

export function useRoom(id, onClosed, sup) {
  const [data, setData] = useState(null), [view, setView] = useState(null), [lost, setLost] = useState(false), [says, setSays] = useState([]), seat = useRef(-1), v = useRef(0), busy = useRef(false), again = useRef(false), closed = useRef(onClosed); closed.current = onClosed; const peek = useRef(sup); peek.current = sup || undefined;
  const take = useCallback((d) => { if (!d?.room) return; setLost(false); seat.current = d.room.seat; setData({ ...d.room, skew: Date.now() - d.now, at: Date.now() }); if (d.game && d.room.version >= v.current) { v.current = d.room.version; setView(d.game); } }, []);
  const sync = useCallback(async () => {
    if (!id) return; if (busy.current) { again.current = true; return; } busy.current = true;
    try { take(await call({ op: 'sync', room: id, v: v.current, peek: peek.current })); } catch (e) { if (e.code === 'closed') closed.current?.(e.message); else setLost(true); } finally { busy.current = false; if (again.current) { again.current = false; setTimeout(sync, 60); } }
  }, [id, take]);
  // One reaction per seat at a time, gone after a few seconds. Yours shows at once; the echo from the server is ignored.
  const hear = useCallback((x) => { const id = Math.random(); setSays((l) => [{ id, seat: x.seat, say: x.say }, ...l.filter((s) => s.seat !== x.seat)]); setTimeout(() => setSays((l) => l.filter((s) => s.id !== id)), 4000); }, []);
  const react = useCallback((say) => { hear({ seat: seat.current, say }); call({ op: 'react', room: id, say }).catch(() => {}); }, [id, hear]);
  useEffect(() => {
    setData(null); setView(null); setSays([]); v.current = 0; if (!id) return; sync(); const off = listen(id, sync, (x) => x && x.seat !== seat.current && hear(x)), t = setInterval(sync, 8000), vis = () => !document.hidden && sync();
    document.addEventListener('visibilitychange', vis); return () => { off(); clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [id, sync, hear]);
  // Switching Super AI on or off asks for the same position again, with or without the other hands.
  const had = useRef(sup); useEffect(() => { if (had.current === sup) return; had.current = sup; v.current = 0; sync(); }, [sup, sync]);
  // Whoever is present nudges the server when an AI, an absent player or an expired turn is due.
  useEffect(() => {
    if (!data || !view || data.status !== 'playing') return; const auto = actors(view).some((s) => view.players[s].bot || data.members.find((m) => m.seat === s)?.away);
    const wait = auto ? pause(view, 1150) + data.seat * 180 : Math.max(500, data.idleAt + data.skew - Date.now() + 300 + data.seat * 300), t = setTimeout(sync, wait); return () => clearTimeout(t);
  }, [data, view, sync]);
  const send = useCallback(async (op, extra) => { try { const d = await call({ op, room: id, peek: peek.current, ...extra }); take(d); return d; } catch (e) { if (e.code === 'stale') sync(); throw e; } }, [id, take, sync]);
  const act = useCallback((action) => send('act', { action }), [send]);
  const here = data?.id === id; // for a moment after changing rooms, the old one is still loaded
  return { view: here ? view : null, act, room: here ? data : null, send, lost, says, react };
}
