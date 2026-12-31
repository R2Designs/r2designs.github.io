import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { COST, LIMIT, GOAL, actors, cards, has, pieces, pips, points, rates, roads, sites, sum, towns, victims, RES } from '../shared/engine.js';
import { advise, dress, stats, DNAME, DTEXT, RNAME, WORD, list } from '../shared/helper.js';
import { COLORS, PIECE, PNAME } from '../three/models.js';
import { T, artUrl } from '../theme.js';
import { VIEWS } from '../three/board.js';
import { choose, fallback } from '../shared/bot.js';
import { pause } from '../play.js';
import { play, soundOn, setSound } from '../sound.js';
import { track } from '../track.js';
import { CardFace, HUE, Reveal, awards, loot, preload, reveals, specialUrl } from './Cards.jsx';
import Over from './Over.jsx';
import { Said, SayButton } from './Say.jsx';
import { LogList, LogPanel, useLog } from './Log.jsx';
import { Avatar, Bundle, Die, Icon, Picker, PieceIcon, ResIcon, Sheet, ThemePick } from './bits.jsx';

const Z = [0, 0, 0, 0, 0];
const useMedia = (q) => { const [w, set] = useState(() => matchMedia(q).matches); useEffect(() => { const m = matchMedia(q), f = () => set(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []); return w; };
const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

// Plays incoming states in order. Results wait until the dice land, or until everyone has seen the card that was played.
function useStage(live, board) {
  const [view, setView] = useState(null), [events, setEvents] = useState([]), [show, setShow] = useState(null), q = useRef([]), busy = useRef(false), seen = useRef(null), gone = useRef(false), skip = useRef(null);
  const run = useCallback(async () => {
    if (busy.current) return; busy.current = true; const rest = (ms) => new Promise((r) => setTimeout(r, ms));
    while (q.current.length && !gone.current) {
      const S = q.current.shift(), fresh = seen.current == null ? [] : S.log.filter((l) => l.i > seen.current), roll = fresh.find((l) => l.k === 'roll'); seen.current = S.logN - 1;
      if (roll) { board.roll(roll.d); play('dice'); await rest(1250); }
      const late = document.hidden || q.current.length > 8, cards = late ? [] : reveals(fresh, S), prizes = late ? [] : awards(fresh, S); // never hold up someone who is catching up
      const present = async (v) => { setShow({ v, S }); play('card'); await Promise.race([rest(v.p === S.me ? 2400 : 3200), new Promise((r) => { skip.current = r; })]); };
      for (const v of cards) await present(v);
      if (gone.current) break; if (cards.length) setShow((x) => ({ ...x, leaving: true }));
      board.setState(S); setView(S); if (fresh.length) setEvents(fresh);
      if (cards.length) { await rest(1100); setShow(null); } else if (roll) await rest(800); else if (fresh.some((l) => l.k === 'robber')) await rest(1300); else if (q.current.length) await rest(60);
      if (!gone.current) for (const v of prizes) { await rest(cards.length ? 100 : 700); await present(v); setShow((x) => ({ ...x, leaving: true })); await rest(700); setShow(null); }
    }
    busy.current = false;
  }, [board]);
  useEffect(() => { gone.current = false; return () => { gone.current = true; }; }, []);
  useEffect(() => { if (!live) return; q.current.push(live); run(); }, [live, run]);
  return [view, events, show, useCallback(() => skip.current?.(), [])];
}

const spotOf = (q) => { const b = document.querySelector(q)?.getBoundingClientRect(); return b && { x: b.left + b.width / 2, y: b.top + b.height / 2 }; };
const panel = (i) => spotOf(`[data-seat="${i}"]`), purse = (S, i, r) => (i === S.me && r != null ? spotOf(`[data-res="${r}"]`) : panel(i));
// Little cards gliding from one place on screen to another. r is the resource, or null for a card nobody may see.
function toss(list) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; let k = 0;
  for (const { a, b, r } of list) {
    if (!a || !b) continue; const d = document.createElement('div'), t = (p, up, s) => `translate(${p.x - 24}px, ${p.y - 36 - up}px) scale(${s})`; d.className = 'flyer'; d.style.backgroundImage = `url(${artUrl(r == null ? 'cards/card-back' : 'cards/card-' + RES[r])})`; document.body.append(d);
    d.animate([{ transform: t(a, 0, 0.2), opacity: 0 }, { transform: t(a, 56, 1), opacity: 1, offset: 0.3 }, { transform: t(b, 0, 0.45), opacity: 0.9 }], { duration: 950, delay: k++ * 70, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both' }).onfinish = () => d.remove();
  }
}
const fly = (board, S, l) => toss(l.from.flatMap(([h, seat, r, n]) => Array.from({ length: n }, () => ({ a: board.hexPoint(h), b: purse(S, seat, r), r }))));
// What a played card does to the table, once it has been shown.
function aftermath(board, S, l, mid) {
  if (l.k === 'play' && l.c === 0) board.charge(); if (l.k === 'play' && l.c === 2) { board.arcs(HUE[2]); play('arcs'); }
  if (l.k === 'play' && l.c === 3) { toss(loot(l).map((r) => ({ a: mid, b: purse(S, l.p, r), r }))); play('grab'); }
  if (l.k === 'embargo' && l.n) { toss((l.by ?? S.players.map((_, i) => +(i !== l.p))).flatMap((n, i) => Array.from({ length: Math.min(n, 4) }, () => ({ a: purse(S, i, l.r), b: purse(S, l.p, l.r), r: l.r })))); play('grab'); }
  if (l.k === 'steal') { toss([{ a: purse(S, l.o, l.r), b: purse(S, l.p, l.r), r: l.r }]); play('grab'); }
}

function tell(l, S) {
  const n = (i) => (i === S.me ? 'You' : S.players[i].name), me = l.p === S.me, r = (i) => RNAME[i].toLowerCase();
  switch (typeof l.k === 'number' ? 'bank' : l.k) {
    case 'settle': return me ? null : `${n(l.p)} built an outpost`; case 'city': return me ? null : `${n(l.p)} raised a citadel`;
    case 'dev': return me ? null : `${n(l.p)} bought a discovery`; case 'play': case 'embargo': case 'longest': case 'army': return null; // the card itself was just shown
    case 'steal': return me || l.o === S.me ? `${n(l.p)} took ${l.r == null ? 'a card' : '1 ' + r(l.r)} from ${l.o === S.me ? 'you' : n(l.o)}` : `${n(l.p)} took a card from ${n(l.o)}`;
    case 'bank': return me ? null : `${n(l.p)} traded ${r(l.give)} for ${r(l.get)} with the bank`; case 'deal': return `${n(l.p)} traded ${list(l.give)} for ${list(l.get)} with ${l.o === S.me ? 'you' : n(l.o)}`;
    case 'gain': { const g = l.all[S.me]; return sum(g) ? `${S.turnNo ? 'You collected' : 'Your starting cards:'} ${list(g)}` : null; }
    default: return null;
  }
}

export default function Game({ live, act, board, room, lost, says, onSay, onLeave, onAgain, onRematch, solo, sup, onSuper }) {
  const [S, events, show, skip] = useStage(live, board), log = useLog(S), wide = useMedia('(min-width: 960px)'), short = useMedia('(max-width: 959px) and (max-height: 480px)'), [mode, setMode] = useState(null), [sheet, setSheet] = useState(null), [pend, setPend] = useState(null), [vic, setVic] = useState(null);
  const [help, setHelp] = useState(() => localStorage.arcHelp !== 'off'), [open, setOpen] = useState(false), [toasts, setToasts] = useState([]), [view, setCam] = useState('orbit'), [views, setViews] = useState(false), [hand, setHand] = useState(false), [lit, setLit] = useState(null), [over, setOver] = useState(null), [busy, setBusy] = useState(false), [odds, setOdds] = useState(null);
  const was = useRef(null); useEffect(() => { if (S && was.current && was.current !== 'over' && S.phase === 'over') track('game_end', { mode: solo ? 'ai' : 'friends', result: S.winner === S.me ? 'won' : 'lost', turns: S.turnNo }); was.current = S?.phase ?? null; }, [S?.phase]);
  const [, beat] = useState(0); useEffect(() => { if (!room) return; const t = setInterval(() => beat((n) => n + 1), 1000); return () => clearInterval(t); }, [!!room]);
  const toast = useCallback((text, bad) => { if (!text) return; const id = Math.random(); setToasts((t) => [...t.slice(-2), { id, text, bad }]); setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), bad ? 4200 : 3600); }, []);
  const go = useCallback(async (a) => { if (busy) return false; setBusy(true); setPend(null); setVic(null); try { await act(a); play('tap'); return true; } catch (e) { play('no'); toast(e.message, true); return false; } finally { setBusy(false); } }, [act, busy, toast]);
  useEffect(() => { board.setHand(hand); return () => board.setHand(false); }, [board, hand]);
  const ban = show?.v.c === 4 ? show.v.r : null; useEffect(() => { board.spot(ban ?? over ?? lit); }, [board, over, lit, ban]); useEffect(() => () => board.spot(null), [board]);
  const cam = useCallback((id) => { setCam(id); setViews(false); setLit(null); setOver(null); board.go(id); }, [board]);

  const stale = !!S && !!live && live.v > S.v; // results still landing on the board
  const mine = !!S && !stale && actors(S).includes(S.me), turn = !!S && S.turn === S.me, me = S?.players[S.me];
  const canHelp = !(room?.forfeited), usual = useMemo(() => (S && help && canHelp ? advise(S) : null), [S, help, canHelp, T.id]);
  // Super AI thinks in its own worker. Until it answers there is no suggestion, so the helper never changes its mind on screen.
  const alone = !room || room.members.length === 1, auto = !!sup && canHelp && alone;
  const deep = !!sup && canHelp && (help || auto) && mine && S.phase !== 'over' && !(S.offer && turn), brain = useRef(null), [pick, setPick] = useState(null);
  useEffect(() => { if (!sup || !canHelp || !(help || auto)) return; const w = (brain.current = new Worker(new URL('../super.worker.js', import.meta.url), { type: 'module' })); w.onmessage = (e) => setPick(e.data); w.onerror = () => setPick({ v: 'failed' }); return () => { w.terminate(); brain.current = null; setPick(null); }; }, [sup, help || auto, canHelp]);
  useEffect(() => { if (deep) brain.current?.postMessage({ S: { ...S, log: [], players: S.players.map((p, i) => (i === S.me ? { ...p, level: 2 } : p)) }, me: S.me, ms: S.phase === 'setup' ? 3000 : S.offer ? 900 : 1500 }); }, [deep, S]);
  const ready = pick && (pick.v === 'failed' || pick.v === S?.v), advice = useMemo(() => (!usual || !deep ? usual : ready ? dress(S, usual, pick.act) : { ...usual, title: 'Thinking', why: 'Playing out every option.', act: null, mark: null, others: [] }), [deep, usual, ready, pick, S]);
  const flip = async () => { const v = await onSuper?.(); if (v && !help) { setHelp(true); localStorage.arcHelp = 'on'; } if (v != null) toast(!v ? "Super AI is off. You're playing" : alone ? 'Super AI is on and playing for you' : 'Super AI is on. You make the moves when other people are playing'); };
  // Five quick taps on the hand button or the helper's title. True on the fifth, so that tap does nothing else.
  const taps = useRef([]), tap = () => { const t = Date.now(); taps.current = [...taps.current.filter((x) => t - x < 3000), t]; if (taps.current.length < 5) return false; taps.current = []; flip(); return true; };
  // Super AI plays the seat itself, but never against other people. A refused or lost move is tried again, then replaced by a safe one.
  const tries = useRef({ v: -1, n: 0 });
  useEffect(() => {
    if (!auto || !mine || busy || S.phase === 'over' || (deep && !ready)) return; if (tries.current.v !== S.v) tries.current = { v: S.v, n: 0 };
    const n = tries.current.n, act = n % 4 === 3 ? fallback(S, S.me) : (deep && pick.act) || choose(S, S.me, Math.random, false);
    const t = setTimeout(() => { tries.current.n++; setMode(null); setSheet((x) => (x === 'trade' || x === 'dev' ? null : x)); go(act); }, n ? Math.min(8000, 1000 * 2 ** n) : pause(S, 700)); return () => clearTimeout(t);
  }, [auto, mine, busy, S, deep, ready, pick, go]);

  useEffect(() => { const t = setTimeout(preload, 2500); return () => clearTimeout(t); }, [T.id]);
  const cine = view === 'cinema', inset = useMemo(() => (cine ? { l: 0, r: 0, t: 0, b: 0 } : wide ? { l: 232, r: help && canHelp ? 336 : 0, t: 68, b: 92 } : short ? { l: 0, r: 0, t: 56, b: 80 } : { l: 0, r: 0, t: 140, b: 184 }), [cine, wide, short, help, canHelp]);
  useEffect(() => { if (!S || !events.length) return; for (const l of events) { if (!wide || l.k === 'gain' || l.p === S.me || l.o === S.me || l.k === 'steal') toast(tell(l, S)); /* on wide screens the log covers the rest */ if (l.k === 'gain') { board.flashHexes([...new Set(l.from.map((f) => f[0]))]); fly(board, S, l); if (sum(l.all[S.me])) play('gain'); } aftermath(board, S, l, { x: inset.l + (innerWidth - inset.l - inset.r) / 2, y: inset.t + (innerHeight - inset.t - inset.b) / 2 }); if (['settle', 'road', 'city'].includes(l.k)) play('build'); if (l.k === 'robber') play('rift'); if (l.k === 'turn' && l.p === S.me) play('turn'); if (l.k === 'win') play('win'); } }, [events]);
  useEffect(() => { setMode(null); setPend(null); setVic(null); setLit(null); }, [S?.turn, S?.phase, S?.offer]);
  useEffect(() => { if (S && turn && S.phase !== 'main') setSheet((s) => (s === 'trade' ? null : s)); }, [S?.phase, turn]);

  // win odds run in a worker so the board never stutters
  const worker = useRef(null);
  useEffect(() => { if (!help || !canHelp) return; const w = (worker.current = new Worker(new URL('../odds.worker.js', import.meta.url), { type: 'module' })); w.onmessage = (e) => setOdds(e.data); return () => { w.terminate(); worker.current = null; }; }, [help, canHelp]);
  useEffect(() => { if (!S || !worker.current || S.phase === 'over' || !me?.res) return; const t = setTimeout(() => worker.current?.postMessage(S), 350); return () => clearTimeout(t); }, [S, help, canHelp]);

  // what may be tapped on the board right now
  const target = useMemo(() => {
    if (!S || !mine || !me.res || auto) return null; const color = me.color;
    if (S.phase === 'setup') return S.need === 'settle' ? { kind: 'vert', piece: 'settle', t: 'settle', ids: sites(S, S.me), color } : { kind: 'edge', piece: 'road', t: 'road', ids: roads(S, S.me), color };
    if (S.phase === 'robber') return { kind: 'hex', t: 'robber', ids: S.hexes.map((_, i) => i).filter((i) => i !== S.robber), color };
    if (S.free > 0 || mode === 'road') return { kind: 'edge', piece: 'road', t: 'road', ids: roads(S, S.me), color };
    if (mode === 'settle') return { kind: 'vert', piece: 'settle', t: 'settle', ids: sites(S, S.me), color }; if (mode === 'city') return { kind: 'vert', piece: 'city', t: 'city', ids: towns(S, S.me), color }; return null;
  }, [S, mine, mode, auto]);
  const place = useCallback(async (id) => {
    if (target.t !== 'robber') { if (await go({ t: target.t, at: id })) setMode(null); return; }
    const v = victims(S, S.me, id); if (v.length > 1) { setPend(null); setVic({ hex: id, v }); } else go({ t: 'robber', hex: id, ...(v.length && { from: v[0] }) });
  }, [target, go, S]);
  useEffect(() => { board.setTargets(target, (id, touch) => (touch ? setPend(id) : place(id))); }, [target, place, board]);
  useEffect(() => { if (pend == null) board.setGhost?.(null); }, [pend, board]);
  useEffect(() => { board.setHints(advice && mine ? advice.mark : null); }, [advice, mine, board]);
  useEffect(() => () => { board.setTargets(null); board.setHints(null); }, [board]);

  const showHelp = S?.phase !== 'over' && help && canHelp && !cine && (wide || open);
  useEffect(() => { board.setInset(inset); }, [inset, board]);
  useEffect(() => { const f = (e) => { if (e.metaKey || e.ctrlKey || /INPUT|TEXTAREA/.test(e.target.tagName)) return; const v = VIEWS[+e.key - 1]; if (v) cam(v.id); else if (e.key === 'Escape') { setMode(null); setLit(null); setViews(false); if (cine) cam('orbit'); } else if (e.key === 'h') toggleHelp(); else if (e.key === 'm') setHand((v) => !v); }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); });
  const toggleHelp = () => { if (!wide && help) return setOpen((o) => !o); const v = !help; setHelp(v); localStorage.arcHelp = v ? 'on' : 'off'; setOpen(v); if (!v) setOdds(null); };

  if (!S) return <div className="center"><p className="pill glass">Setting up the board</p></div>;
  const who = S.players[S.turn], status = auto && (mine || turn) && S.phase !== 'over' ? 'Super AI is playing for you' : say(S, mine, turn, mode, room);
  const kit = pieces(S, S.me), build = [
    { k: 'road', name: 'Arc', ok: kit.road < LIMIT.road && roads(S, S.me).length > 0 }, { k: 'settle', name: 'Outpost', ok: kit.settle < LIMIT.settle && sites(S, S.me).length > 0 && S.phase !== 'setup' },
    { k: 'city', name: 'Citadel', ok: kit.city < LIMIT.city && kit.settle > 0 }, { k: 'dev', name: 'Discovery', ok: S.deckN > 0 }];
  const free = turn && !auto && !stale && S.phase === 'main' && !S.offer && !S.free && !busy, mem = (i) => room?.members.find((m) => m.seat === i);
  const idle = room && room.status === 'playing' ? room.idleAt + room.skew - Date.now() : null;
  const doHint = async (a) => { if (a.t === 'offer') { setSheet('trade'); return; } await go(a); setMode(null); };
  const devs = me?.dev ? sum(me.dev) + sum(me.fresh) : 0;

  const lastRoll = S.dice && S.phase !== 'setup' && <span className="status__roll" role="img" aria-label={`Last roll: ${S.dice[0]} and ${S.dice[1]}, total ${sum(S.dice)}`}><Die n={S.dice[0]} /><Die n={S.dice[1]} /><b className="status__dice">{sum(S.dice)}</b></span>;

  const handBtn = <button className={'ib glass ib--hand' + (hand ? ' on' : '')} aria-pressed={hand} aria-label="Move the map" title="Drag to move the map (M). Pick a view to centre it again." onClick={() => { setViews(false); if (!tap()) setHand(!hand); }}><Icon n="hand" /></button>;

  const chat = room?.members.length > 1, sayBtn = chat && <SayButton onSay={onSay} color={me.color} />;
  const tools = <><button className="tool glass" disabled={!free} onClick={() => setSheet('trade')}><Icon n="swap" s={18} />Trade</button><button className="tool glass" onClick={() => setSheet('dev')}><Icon n="card" s={18} />Cards{devs > 0 && <i className="dot">{devs}</i>}</button></>;

  return <div className={'game' + (cine ? ' game--cine' : '') + (help && canHelp && wide ? ' game--help' : '')} style={{ '--me': COLORS[me.color] }}>
    <header className="top">
      <button className="ib glass" onClick={() => setSheet('menu')} aria-label="Menu"><Icon n="menu" /></button>
      <div className={'status glass' + (mine ? ' status--me' : '')} style={{ '--c': COLORS[who.color] }} role="status" aria-live="polite"><i /><span>{status}</span>{wide && lastRoll}{idle != null && idle < 45000 && idle > 0 && !who.bot && <b className="status__time">{clock(idle)}</b>}</div>
      {wide ? <nav className="views glass" aria-label="Camera">{VIEWS.map((v, i) => <button key={v.id} aria-pressed={view === v.id} title={`${v.hint} (${i + 1})`} onClick={() => cam(v.id)}><Icon n={v.id} s={18} />{v.name}</button>)}</nav> : <button className="ib glass" aria-label="Change camera" aria-expanded={views} onClick={() => setViews(!views)}><Icon n="eye" /></button>}
      {wide && handBtn}{wide && sayBtn}
      {canHelp && <button className={'ib glass ib--help' + (help ? ' on' : '')} onClick={toggleHelp} aria-pressed={wide ? help : open} aria-label="AI helper"><Icon n="spark" /></button>}
    </header>
    {!wide && !cine && handBtn}{!wide && !cine && sayBtn}
    {views && !wide && <div className="viewmenu glass">{VIEWS.map((v) => <button key={v.id} aria-pressed={view === v.id} onClick={() => cam(v.id)}><Icon n={v.id} /><span><b>{v.name}</b><small>{v.hint}</small></span></button>)}</div>}

    <div className="side"><ul className="players">{S.players.map((p, i) => { const m = mem(i), pts = points(S, i, i === S.me || S.phase === 'over'); return <li key={i} data-seat={i} className={'pl glass' + (i === S.turn ? ' pl--turn' : '') + (i === S.me ? ' pl--me' : '')} style={{ '--c': COLORS[p.color], '--p': PIECE[p.color] }}>
      <Avatar p={p} src={m?.avatar} s={wide ? 32 : 24} /><div className="pl__name"><b><i className="pip" />{p.name}</b><small>{m?.gone ? 'AI took over' : m?.away ? `Away, ${clock(m.back - (Date.now() - room.at))} left` : `${i === S.me && p.name !== 'You' ? 'You' : p.bot ? 'AI' : 'Player'}, ${PNAME[p.color].toLowerCase()}`}</small></div>
      <strong className="pl__pts" aria-label={`${pts} points`}>{pts}</strong>
      <div className="pl__facts"><span title="Cards in hand"><Icon n="cards" s={16} />{cards(p)}</span><span title="Discoveries"><Icon n="card" s={16} />{p.dev ? sum(p.dev) + sum(p.fresh) : p.devN}</span><span title={`${pieces(S, i).road} arcs on the board, ${p.road} in a row at most`} className={S.longest === i ? 'hot' : ''}><Icon n="road" s={16} /><i className="pl__built">{pieces(S, i).road}</i><small>{p.road}<em> long</em></small></span><span title="Sentinels played" className={S.army === i ? 'hot' : ''}><Icon n="fleet" s={16} />{p.used[0]}</span></div>
      {S.phase !== 'over' && <Said says={says} seat={i} color={p.color} />}</li>; })}</ul>
      {wide && !cine && <LogPanel items={log} S={S} />}</div>

    {!wide && !cine && lastRoll && <div className="lastroll glass">{lastRoll}</div>}
    <div className="toasts" aria-live="polite">{lost && <p className="toast glass toast--bad">Connection lost. Reconnecting.</p>}{toasts.filter((t) => !t.bad).map((t) => <p key={t.id} className="toast glass">{t.text}</p>)}</div>
    <div className="toasts toasts--bad" role="alert">{toasts.filter((t) => t.bad).map((t) => <p key={t.id} className="toast glass toast--bad">{t.text}</p>)}</div>

    {!cine && <footer className="dock">
      {pend != null && <div className="confirm glass"><span>{target?.t === 'robber' ? `Move the ${WORD.thief} here?` : `Build ${target?.t === 'road' ? 'an arc' : target?.t === 'city' ? 'a citadel' : 'an outpost'} here?`}</span><button className="btn btn--ghost" onClick={() => setPend(null)}>Cancel</button><button className="btn" disabled={busy} onClick={() => place(pend)}>Confirm</button></div>}
      {!wide && pend == null && <div className="tips">{help && canHelp && !open && advice?.title && <button className="tip glass" onClick={() => setOpen(true)}><Icon n="spark" s={18} /><span><b>{advice.title}</b></span></button>}<span className="tools">{tools}<button className="tool glass" onClick={() => setSheet('log')}><Icon n="log" s={18} />Log</button></span></div>}
      <div className="bar glass">
        <div className="hand" aria-label="Your resources">{(me.res ?? Z).map((n, r) => <button key={r} data-res={r} className={'cardx' + (n ? '' : ' cardx--0') + (lit === r ? ' cardx--lit' : '')} style={{ backgroundImage: `url(${artUrl('cards/card-' + RES[r])})`, '--t': T.tint[r] }} aria-pressed={lit === r} aria-label={`${n} ${RNAME[r]}. Show its worlds on the map`} title={`Show ${RNAME[r].toLowerCase()} worlds`} onPointerEnter={(e) => e.pointerType === 'mouse' && setOver(r)} onPointerLeave={() => setOver(null)} onClick={() => { setLit(lit === r ? null : r); setOver(null); }}><b>{n}</b><small>{RNAME[r]}</small>{advice?.reserve?.hold[r] > 0 && <em title="Worth keeping">Keep {advice.reserve.hold[r]}</em>}</button>)}</div>
        <div className="builds">{build.map((b) => { const pay = me.res && has(me, COST[b.k]), ok = free && pay && b.ok; return <button key={b.k} className={'bld' + (ok ? ' bld--ok' : '') + (mode === b.k ? ' bld--on' : '')} disabled={!ok} onClick={() => (b.k === 'dev' ? go({ t: 'dev' }) : setMode(mode === b.k ? null : b.k))} aria-pressed={mode === b.k}>{b.k === 'dev' ? <img src={specialUrl('back')} alt="" /> : <PieceIcon k={b.k} color={me.color} />}<b>{b.name}</b><span className="bld__cost">{COST[b.k].map((n, r) => n > 0 && <span key={r}>{n > 1 && n}<ResIcon r={r} s={14} /></span>)}</span></button>; })}</div>
        <div className="acts">
          {wide && tools}
          {turn && S.phase === 'roll' ? <button className="btn btn--main" disabled={busy || stale || auto} onClick={() => go({ t: 'roll' })}>Roll dice</button> : S.free > 0 && turn ? <button className="btn btn--main" disabled={busy || stale || auto} onClick={() => go({ t: 'skip' })}>Skip arcs</button> : <button className="btn btn--main" disabled={!free} onClick={() => go({ t: 'end' })}>End turn</button>}
        </div>
      </div>
    </footer>}
    {cine && <button className="btn cineout glass" onClick={() => cam('orbit')}>Show controls</button>}

    {showHelp && <Helper sup={sup} auto={auto} onTap={tap} onStop={flip} S={S} a={advice} odds={odds} mine={mine} busy={busy} onDo={doHint} onClose={() => (wide ? toggleHelp() : setOpen(false))} onOff={wide ? null : () => { setHelp(false); setOpen(false); localStorage.arcHelp = 'off'; setOdds(null); }} />}
    {show && <div className="stage" style={{ paddingLeft: inset.l, paddingRight: inset.r, paddingTop: short ? 8 : inset.t, paddingBottom: short ? 8 : inset.b }}><Reveal key={show.v.id} v={show.v} S={show.S} room={room} leaving={show.leaving} onSkip={skip} to={() => (show.v.c === 0 ? board.hexPoint(show.S.robber) : panel(show.v.p))} /></div>}
    {vic && <Sheet title="Take a card from" onClose={() => setVic(null)}><div className="rows">{vic.v.map((i) => <button key={i} className="row" onClick={() => go({ t: 'robber', hex: vic.hex, from: i })}><Avatar p={S.players[i]} /><b>{S.players[i].name}</b><span className="muted">{cards(S.players[i])} cards, {points(S, i, false)} points</span></button>)}</div></Sheet>}
    {S.phase === 'discard' && S.discard[S.me] && !auto && <Discard key={S.turnNo} n={S.discard[S.me]} me={me} go={go} busy={busy} tip={advice?.act?.t === 'discard' ? advice.act.res : null} />}
    {S.offer && (turn ? <Outgoing S={S} go={go} busy={busy} /> : S.offer.reply[S.me] == null && me.res && !auto && <Incoming key={S.logN} S={S} go={go} busy={busy} tip={advice} />)}
    {sheet === 'log' && <Sheet title="Game log" onClose={() => setSheet(null)}><div className="log log--sheet"><LogList items={log} S={S} /></div></Sheet>}
    {sheet === 'trade' && free && <Trade S={S} go={go} busy={busy} onClose={() => setSheet(null)} start={advice?.act?.t === 'offer' ? advice.act : null} />}
    {sheet === 'dev' && <Devs S={S} me={me} go={go} can={turn && !auto && !S.devPlayed && !S.offer && !S.free && ['roll', 'main'].includes(S.phase) && !busy && !stale} onClose={() => setSheet(null)} />}
    {sheet === 'menu' && <Menu room={room} solo={solo} onRules={() => setSheet('rules')} onLeave={onLeave} onClose={() => setSheet(null)} />}
    {sheet === 'rules' && <Rules onClose={() => setSheet(null)} />}
    {S.phase === 'over' && sheet !== 'board' && <Over S={S} room={room} says={says} onSay={chat && onSay} onRematch={room && onRematch} onAgain={onAgain} onLeave={onLeave} onLook={() => { setSheet('board'); cam('orbit'); }} />}
    {S.phase === 'over' && sheet === 'board' && <button className="btn cineout" onClick={() => setSheet(null)}>Back to results</button>}
  </div>;
}

function say(S, mine, turn, mode, room) {
  const w = S.players[S.turn], n = w.name; if (S.phase === 'over') return S.winner === S.me ? 'You won' : `${S.players[S.winner].name} won`; if (room?.forfeited) return `AI has your seat. ${n}'s turn`;
  if (S.phase === 'setup') return turn ? (S.need === 'settle' ? 'Choose a corner for your outpost' : 'Now place an arc beside it') : `${n} is settling`;
  if (S.phase === 'discard') return mine ? 'Discard half your cards' : 'Waiting for others to discard'; if (S.phase === 'robber') return turn ? `Move the ${WORD.thief} to a world` : `${n} is moving the ${WORD.thief}`;
  if (S.offer) return turn ? 'Waiting for answers' : mine ? `${n} wants to trade` : `${n} is trading`; if (!turn && S.free) return `${n} is placing ${S.free} free ${S.free > 1 ? 'arcs' : 'arc'}`; if (!turn) return S.phase === 'roll' ? `${n} is about to roll` : `${n}'s turn`;
  if (S.free) return `Place ${S.free} free ${S.free > 1 ? 'arcs' : 'arc'}`; if (S.phase === 'roll') return 'Your turn. Roll the dice'; if (mode) return `Choose where to build your ${mode === 'road' ? 'arc' : mode === 'city' ? 'citadel' : 'outpost'}`; return 'Build, trade or end your turn';
}

function Helper({ sup, auto, onTap, onStop, S, a, odds, mine, busy, onDo, onClose, onOff }) {
  const st = useMemo(() => stats(S), [S]), max = Math.max(1, ...S.rolls.slice(2)), exp = (i) => (pips(i) / 36) * st.count;
  return <aside className="helper glass" aria-label="AI helper">
    <header className="sheet__head"><h2 onClick={onTap}><Icon n="spark" />{sup ? 'Super AI' : 'AI helper'}</h2><button className="ib" onClick={onClose} aria-label="Close helper"><Icon n="close" /></button></header>
    <div className="helper__body">
      {a?.title && <section className="best"><small>{mine ? (auto ? 'Next move' : 'Best move') : 'While you wait'}</small><h3>{a.title}</h3>{a.why && <p>{a.why}</p>}{mine && !auto && a.act && <button className="btn btn--wide" disabled={busy} onClick={() => onDo(a.act)}>{a.act.t === 'offer' ? 'Set up this trade' : 'Do this for me'}</button>}
        {mine && !auto && a.others.length > 0 && <div className="rows rows--tight">{a.others.map((o, i) => <button key={i} className="row row--alt" disabled={busy} onClick={() => onDo(o.act)}><span><b>{o.title}</b><small>{o.why}</small></span></button>)}</div>}</section>}
      {auto && S.phase !== 'over' && <button className="btn btn--soft btn--wide" onClick={onStop}>Play it myself</button>}
      {a?.alerts.map((t) => <p key={t} className="alert">{t}</p>)}
      {a?.reserve && <section><h4>Save for {a.reserve.goal}</h4><div className="save">{a.reserve.hold.map((h, r) => (h + a.reserve.miss[r] > 0 ? Array.from({ length: h + a.reserve.miss[r] }, (_, i) => <span key={r + '-' + i} className={i < h ? '' : 'need'}><ResIcon r={r} s={32} /></span>) : null))}</div><p className="muted">{sum(a.reserve.miss) ? `Need ${list(a.reserve.miss)}. Likely ${a.reserve.when}.` : 'You have everything you need.'}{sum(a.reserve.spare) > 0 && ` Free to trade: ${list(a.reserve.spare)}.`}</p></section>}
      {sup && S.phase !== 'over' && <section><h4>Rivals' cards</h4>{S.players.map((p, i) => i !== S.me && p.res && <div key={i} className="spy" style={{ '--c': COLORS[p.color] }}><b>{p.name}</b><Bundle a={p.res} s={24} />{p.dev.some((n, k) => n + p.fresh[k]) && <small>{p.dev.map((n, k) => n + p.fresh[k] > 0 && DNAME[k] + (n + p.fresh[k] > 1 ? ' x' + (n + p.fresh[k]) : '')).filter(Boolean).join(', ')}</small>}</div>)}</section>}
      {S.phase !== 'over' && <section><h4>Chance to win</h4><div className="odds">{S.players.map((p, i) => { const o = odds?.odds[i] ?? null; return <div key={i} className="odds__r" style={{ '--c': COLORS[p.color] }}><span>{i === S.me ? 'You' : p.name}</span><i><b style={{ transform: `scaleX(${o ?? 0})` }} /></i><strong>{o == null ? '' : Math.round(o * 100) + '%'}</strong></div>; })}</div><p className="muted small">{odds ? `From ${odds.n} simulated games, ${sup ? 'using the real cards' : 'guessing hidden cards'}.` : 'Simulating games.'}</p></section>}
      {S.phase !== 'setup' && <section><h4>Before your next turn</h4><div className="chance">{st.mine.map((c, r) => <div key={r}><ResIcon r={r} s={32} /><b>{c}%</b></div>)}</div><p className="muted small">Chance of collecting each resource. You earn about {st.income[S.me].toFixed(1)} cards a round.</p></section>}
      {st.count > 0 && <section><h4>Dice so far</h4><div className="dice" role="img" aria-label={'Rolls: ' + S.rolls.map((n, i) => (i > 1 ? `${i}: ${n}` : '')).filter(Boolean).join(', ')}>{S.rolls.slice(2).map((n, k) => <div key={k} className={k === 5 ? 'seven' : ''}><i><b style={{ height: `${(n / Math.max(max, exp(7))) * 100}%` }} /><u style={{ bottom: `${(exp(k + 2) / Math.max(max, exp(7))) * 100}%` }} /></i><span>{k + 2}</span></div>)}</div><p className="muted small">Bars are actual rolls. Lines are the average you would expect.</p></section>}
      {S.phase !== 'setup' && S.deckN > 0 && <section><h4>Next discovery</h4><div className="deck">{st.dev.map((d, i) => d.n > 0 && <span key={i}>{DNAME[i]} <b>{Math.round(d.p)}%</b></span>)}</div></section>}
      {onOff && <button className="btn btn--ghost btn--wide" onClick={onOff}>Turn helper off</button>}
    </div></aside>;
}

function Discard({ n, me, go, busy, tip }) {
  const [v, set] = useState(Z), left = n - sum(v);
  return <Sheet title={`Discard ${n} cards`}><p className="muted">A 7 was rolled and you hold more than 7 cards.</p><Picker label="Cards to discard" value={v} max={me.res.map((c, r) => (left > 0 ? c : v[r]))} onChange={set} note={(r) => `of ${me.res[r]}`} />
    <footer className="sheet__foot">{tip && <button className="btn btn--ghost" onClick={() => set(tip)}>Use helper's pick</button>}<button className="btn" disabled={left !== 0 || busy} onClick={() => go({ t: 'discard', res: v })}>{left > 0 ? `Choose ${left} more` : 'Discard'}</button></footer></Sheet>;
}
function Trade({ S, go, busy, onClose, start }) {
  const me = S.players[S.me], rate = rates(S, S.me), [give, setG] = useState(start?.give ?? Z), [get, setT] = useState(start?.get ?? Z);
  const units = give.every((n, r) => n % rate[r] === 0) ? sum(give.map((n, r) => n / rate[r])) : -1, bankOk = units > 0 && units === sum(get) && get.every((n, r) => n <= S.bank[r] && !(n && give[r])), askOk = sum(give) > 0 && sum(get) > 0 && !give.some((n, r) => n && get[r]) && S.offers < 6;
  const bank = async () => { const g = give.flatMap((n, r) => Array(n / rate[r]).fill(r)), t = get.flatMap((n, r) => Array(n).fill(r)); for (let i = 0; i < g.length; i++) if (!(await go({ t: 'bank', give: g[i], get: t[i] }))) return; onClose(); };
  return <Sheet title="Trade" onClose={onClose} wide><h4>You give</h4><Picker label="You give" value={give} max={me.res} onChange={setG} note={(r) => `Bank ${rate[r]}:1`} /><h4>You get</h4><Picker label="You get" value={get} max={S.bank.map((n) => Math.min(n, 4))} onChange={setT} />
    <footer className="sheet__foot"><button className="btn btn--soft" disabled={!askOk || busy} onClick={async () => { if (await go({ t: 'offer', give, get })) onClose(); }}>Ask players</button><button className="btn" disabled={!bankOk || busy} onClick={bank}>Trade with bank</button></footer></Sheet>;
}
const Swap = ({ a, b, la, lb }) => <div className="swap"><div><small>{la}</small><Bundle a={a} s={40} /></div><Icon n="swap" /><div><small>{lb}</small><Bundle a={b} s={40} /></div></div>;
function Outgoing({ S, go, busy }) {
  return <Sheet title="Your offer"><Swap a={S.offer.give} b={S.offer.get} la="You give" lb="You get" /><div className="rows">{S.players.map((p, i) => i !== S.me && <div key={i} className="row"><Avatar p={p} /><b>{p.name}</b>{S.offer.reply[i] == null ? <span className="muted">Thinking</span> : S.offer.reply[i] ? <button className="btn btn--sm" disabled={busy} onClick={() => go({ t: 'deal', with: i })}>Trade</button> : <span className="muted">Said no</span>}</div>)}</div><footer className="sheet__foot"><button className="btn btn--ghost" disabled={busy} onClick={() => go({ t: 'cancel' })}>Withdraw offer</button></footer></Sheet>;
}
function Incoming({ S, go, busy, tip }) {
  const [left, set] = useState(7), can = has(S.players[S.me], S.offer.get), g = useRef(go); g.current = go;
  useEffect(() => { const t = setInterval(() => set((n) => n - 1), 1000); return () => clearInterval(t); }, []); useEffect(() => { if (left === 0) g.current({ t: 'reply', yes: false }); }, [left]);
  return <Sheet title={`${S.players[S.turn].name} offers a trade`}><Swap a={S.offer.get} b={S.offer.give} la="You give" lb="You get" />{tip?.act?.t === 'reply' && <p className="tipline"><Icon n="spark" s={18} /><span><b>{tip.title}.</b> {tip.why}</span></p>}{!can && <p className="muted">You do not have these cards.</p>}<footer className="sheet__foot"><button className="btn btn--ghost" disabled={busy} onClick={() => go({ t: 'reply', yes: false })}>Decline ({Math.max(0, left)})</button><button className="btn" disabled={!can || busy} onClick={() => go({ t: 'reply', yes: true })}>Accept</button></footer></Sheet>;
}
function Devs({ S, me, go, can, onClose }) {
  const [pick, setPick] = useState(null), [v, set] = useState(Z); const use = async (a) => { if (await go({ t: 'play', ...a })) onClose(); };
  if (pick === 3) return <Sheet title="Supply drop" onClose={() => setPick(null)}><p className="muted">Take any two resources.</p><Picker label="Resources" value={v} max={S.bank.map((n, r) => (sum(v) < 2 ? n : v[r]))} onChange={set} /><footer className="sheet__foot"><button className="btn" disabled={sum(v) !== 2} onClick={() => use({ card: 3, res: v })}>Take them</button></footer></Sheet>;
  if (pick === 4) return <Sheet title="Embargo" onClose={() => setPick(null)}><p className="muted">Everyone gives you all of the resource you name.</p><div className="rows">{RNAME.map((n, r) => <button key={r} className="row" onClick={() => use({ card: 4, r })}><ResIcon r={r} s={40} /><b>{n}</b></button>)}</div></Sheet>;
  const own = DNAME.map((n, i) => [i, me.dev?.[i] ?? 0, me.fresh?.[i] ?? 0]).filter(([, a, b]) => a + b);
  return <Sheet title="Discoveries" onClose={onClose}>{!own.length && <p className="muted">You have none yet. Buy one for {[2, 3, 4].map((r) => '1 ' + RNAME[r].toLowerCase()).join(', ').replace(/, (?=[^,]*$)/, ' and ')}.</p>}<div className="rows">{own.map(([i, a, b]) => <div key={i} className="row row--dev"><CardFace c={i} seat={S.me} /><span><b>{DNAME[i]}{a + b > 1 && ` x${a + b}`}</b><small>{DTEXT[i]}{!a && i !== 1 && ' You can play it next turn.'}</small></span>{i !== 1 && <button className="btn btn--sm" disabled={!can || !a} onClick={() => (i > 2 ? setPick(i) : use({ card: i }))}>Play</button>}</div>)}</div>{own.length > 0 && S.devPlayed && S.turn === S.me && <p className="muted">You have already played one this turn.</p>}</Sheet>;
}
function Menu({ room, solo, onRules, onLeave, onClose }) {
  const [snd, set] = useState(soundOn());
  return <Sheet title="Menu" onClose={onClose}><ThemePick /><div className="rows"><button className="row" onClick={onRules}><Icon n="book" /><b>How to play</b></button><button className="row" onClick={() => { setSound(!snd); set(!snd); }}><Icon n={snd ? 'sound' : 'mute'} /><b>Sound {snd ? 'on' : 'off'}</b></button><button className="row" onClick={onLeave}><Icon n="out" /><span><b>Leave game</b><small>{solo ? 'Your game is saved on this device.' : room?.status === 'playing' ? 'An AI plays for you. You have 5 minutes to come back.' : ''}</small></span></button></div></Sheet>;
}
export function Rules({ onClose }) {
  return <Sheet title="How to play" onClose={onClose} wide><div className="rules">
    <p>Be the first to reach <b>{GOAL} points</b> on your own turn. Outposts are worth 1 point and citadels are worth 2.</p>
    <h4>Your turn</h4><p>Roll the dice. Every world with that number pays each outpost beside it one resource, and each citadel two. Then trade and build as much as you like.</p>
    <h4>What things cost</h4><div className="costs">{[['Arc', 'road'], ['Outpost', 'settle'], ['Citadel', 'city'], ['Discovery', 'dev']].map(([n, k]) => <div key={k}><b>{n}</b><Bundle a={COST[k]} s={32} /></div>)}</div>
    <h4>Building</h4><p>Outposts sit on corners, touch one of your arcs, and stay at least two corners apart. A citadel replaces an outpost.</p>
    <h4>Rolling a 7</h4><p>Anyone with more than 7 cards discards half. The roller moves the {WORD.thief}, which stops that world from paying, and takes a card from a player beside it.</p>
    <h4>Trading</h4><p>The bank takes 4 of one resource for 1 of another. Build beside a dock to pay 3 or 2. You can also trade with players on your turn.</p>
    <h4>Bonus points</h4><p>The Longest Arc, 5 or more in a row, is worth 2 points. Only one unbroken line counts: side branches do not add to it, and a rival outpost in the middle cuts it. So on a player card, “9” and “6 long” means 9 arcs built, 6 of them in a row.</p><p>Also worth 2 points is the largest fleet, 3 or more Sentinels played. A Relic discovery is worth 1.</p><p><a className="link" href="how-to-play/" target="_blank" rel="noopener">Read the full guide</a></p></div></Sheet>;
}
