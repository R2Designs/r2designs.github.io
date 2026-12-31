import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Board } from './three/board.js';
import { PIECE, PNAME } from './three/models.js';
import { cleanName, newGame, viewFor } from './shared/engine.js';
import { BOTS, myName, newSolo, saved, stepBot, useRoom, useSolo } from './play.js';
import { amOwner, call, invite, inviteLink, signIn, signOut, watchUser } from './net.js';
import { play } from './sound.js';
import { useTheme } from './theme.js';
import { track } from './track.js';
import History from './ui/History.jsx';
import Game, { Rules } from './ui/Game.jsx';
import { Avatar, Choice, Google, Icon, Mark, NameField, Sheet, ThemePick } from './ui/bits.jsx';

// "Coach a real board" is parked. Set COACH to true to bring it back; see the README for the privacy text it needs.
const COACH = false;
const Coach = COACH && lazy(() => import('./coach/Coach.jsx')), CoachSetup = COACH && lazy(() => import('./coach/Coach.jsx').then((m) => ({ default: m.CoachSetup })));
const LEVEL = [[0, 'Cadet'], [1, 'Captain'], [2, 'Admiral']];
const demo = () => newGame(['Vega', 'Orion', 'Lyra', 'Atlas'].map((name, color) => ({ name, color, bot: true, level: 2 })), (Math.random() * 2 ** 31) | 0);

export default function App() {
  const host = useRef(null), [board, setBoard] = useState(null), [pct, setPct] = useState(0), [fail, setFail] = useState(''), [user, setUser] = useState(undefined);
  const [solo, setSolo] = useState(null), [roomId, setRoomId] = useState(null), [sheet, setSheet] = useState(null), [msg, setMsg] = useState(''), [back, setBack] = useState(null), [busy, setBusy] = useState(false), [coach, setCoach] = useState(null), [sup, setSup] = useState(false);

  useEffect(() => {
    let b, dead = false;
    try { b = new Board(host.current); } catch { setFail('This browser cannot show 3D graphics. Turn on hardware acceleration or try another browser.'); return; }
    if (import.meta.env.DEV) window.__board = b;
    b.load((p) => !dead && setPct(p)).then(() => { if (dead) return; setBoard(b); }).catch((e) => !dead && setFail(e.message + '. Check your connection and reload.'));
    return () => { dead = true; b.dispose(); };
  }, []);
  useEffect(() => watchUser(setUser), []);
  // Super AI belongs to the owner's account: checked when it is switched on and again at every sign-in.
  useEffect(() => { let on = true; if (!user || localStorage.arcSuper !== 'on') setSup(false); else amOwner().then((ok) => on && setSup(ok)).catch(() => {}); return () => { on = false; }; }, [user]);
  const flipSuper = useCallback(async () => { if (!(await amOwner().catch(() => false))) return null; const v = localStorage.arcSuper !== 'on'; if (v) localStorage.arcSuper = 'on'; else delete localStorage.arcSuper; setSup(v); return v; }, []);
  const theme = useTheme(); useEffect(() => { document.documentElement.style.setProperty('--deep', theme.deep); document.documentElement.dataset.theme = theme.id; board?.setTheme().catch(() => setMsg('Could not load that theme. Check your connection.')); }, [board, theme]);

  const closed = useCallback((m) => { setRoomId(null); setMsg(m); }, []);
  const S = useSolo(solo, sup), R = useRoom(roomId, closed, sup), playing = (roomId && R.room && R.room.status !== 'lobby' && R.view) || solo, home = !playing;

  // AI players keep a game going behind the menus
  useEffect(() => {
    if (!board || !home || coach) return; let g = demo(); for (let i = 0; i < 40; i++) stepBot(g); const wide = innerWidth >= 960;
    board.setInset(wide ? { l: 520, r: 0, t: 0, b: 0 } : { l: 0, r: 0, t: 0, b: innerHeight * 0.56 }); board.setState(viewFor(g, 0)); board.go('cinema', 0);
    const t = setInterval(() => { if (document.hidden) return; if (!stepBot(g)) g = demo(); board.setState(viewFor(g, 0)); }, 1400); return () => clearInterval(t);
  }, [board, home, !!coach]);
  useEffect(() => { if (board && coach) { board.sleep(true); return () => board.sleep(false); } }, [board, !!coach]);
  useEffect(() => { if (board && playing) board.go('orbit', 1800); }, [board, !!playing]);

  const refresh = useCallback(() => { if (user) call({ op: 'active' }).then((r) => setBack(r.room && { ...r.room, at: Date.now() })).catch(() => {}); else setBack(null); }, [user]);
  useEffect(() => { if (home && !roomId) refresh(); }, [home, roomId, refresh]);
  useEffect(() => { if (user && invite.get()) join(invite.get()); else if (user === null && invite.get()) setSheet('join'); }, [user]);

  const run = async (f) => { setBusy(true); setMsg(''); try { await f(); } catch (e) { play('no'); setMsg(e.message); } finally { setBusy(false); } };
  const enter = (d) => { setSheet(null); setRoomId(d.room.id); };
  const create = () => (user ? run(async () => { enter(await call({ op: 'create', name: myName.get(), config: { bots: 0, level: 1 } })); track('room_create'); }) : setSheet('signin'));
  const join = (code) => run(async () => { try { enter(await call({ op: 'join', name: myName.get(), code })); track('room_join'); } finally { invite.clear(); } });
  const leave = async () => { if (roomId) { const id = roomId; setRoomId(null); await call({ op: 'leave', room: id }).catch(() => {}); refresh(); } else setSolo(null); };
  const startSolo = (o) => { localStorage.arcOpts = JSON.stringify(o); setSheet(null); track('game_start', { mode: 'ai', opponents: o?.rivals, level: LEVEL[o?.level]?.[1] }); setSolo(newSolo({ ...o, name: myName.get() || user?.name.split(' ')[0] })); };
  const again = saved();
  // Counted once, when a room we were waiting in begins.
  const was = useRef(null), now = R.room?.status; useEffect(() => { if (was.current === 'lobby' && now === 'playing') track('game_start', { mode: 'friends', people: R.room.members.length, opponents: R.view ? R.view.players.length - 1 : undefined }); was.current = roomId ? now ?? was.current : null; }, [roomId, now]);

  if (COACH && coach) return <><div className="space" ref={host} aria-hidden="true" /><Suspense fallback={null}><Coach setup={coach} onLeave={() => setCoach(null)} /></Suspense></>;
  return <><div className="space" ref={host} aria-hidden="true" />
    {!board && !fail && <div className="center"><Mark s={64} /><div className="load"><i style={{ transform: `scaleX(${pct})` }} /></div></div>}
    {!board && fail && <main className="home"><div className="hero"><Title /><p>A 3D strategy board game in space. Settle worlds, trade what you find, and be first to 10 points, against AI or with friends.</p><p className="alert" role="alert">{fail}</p><nav className="hero__links"><a className="link" href="how-to-play/">How to play</a><a className="link" href="privacy.html">Privacy</a></nav></div></main>}
    {board && playing && (roomId ? <Game key={roomId} sup={sup && !!R.room.peek} onSuper={flipSuper} live={R.view} act={R.act} room={R.room} lost={R.lost} says={R.says} onSay={R.react} board={board} onLeave={leave} onRematch={async () => { enter(await call({ op: 'rematch', room: roomId })); track('rematch'); }} /> : <Game key={solo.state.seed0 ?? 'solo'} sup={sup} onSuper={flipSuper} live={S.view} act={S.act} board={board} solo onLeave={leave} onAgain={() => { setSolo(null); setTimeout(() => startSolo(JSON.parse(localStorage.arcOpts)), 0); }} />)}
    {board && home && roomId && <Lobby R={R} user={user} onLeave={leave} />}
    {board && home && !roomId && <main className="home">
      <header className="home__top">{user ? <div className="me glass"><Avatar p={{ name: user.name }} src={user.avatar} s={32} /><b>{user.name}</b><button className="ib" onClick={() => signOut()} aria-label="Sign out"><Icon n="out" /></button></div> : user === null && <button className="btn btn--glass" disabled={busy} onClick={() => run(signIn)}><Google />Sign in with Google</button>}</header>
      <div className="hero"><Title /><p>Settle a star system. Build arcs between worlds, trade what you find, and be first to 10 points.</p>
        {back && <button className="resume glass" onClick={() => setRoomId(back.id)}><span><b>Return to room {back.code}</b><small>{back.status === 'playing' ? <Left ms={back.back} at={back.at} done={() => setBack(null)} /> : 'Your room is waiting'}</small></span><span className="btn btn--sm">Rejoin</span></button>}
        {again && !back && <button className="resume glass" onClick={() => setSolo(again)}><span><b>Continue your game</b><small>Turn {again.state.turnNo || 1} against AI</small></span><span className="btn btn--sm">Continue</span></button>}
        <div className="hero__acts"><button className="btn btn--big" onClick={() => setSheet('solo')}>Play against AI</button><button className="btn btn--big btn--glass" disabled={busy} onClick={create}>Create a room</button><button className="btn btn--big btn--glass" onClick={() => setSheet(user ? 'join' : 'signin')}>Join with a code</button>{COACH && <button className="btn btn--big btn--glass" onClick={() => setSheet('coach')}><Icon n="camera" />Coach a real board</button>}</div>
        {msg && <p className="alert" role="alert">{msg}</p>}<nav className="hero__links"><a className="link" href="how-to-play/" onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); setSheet('rules'); }}>How to play</a><button className="link" onClick={() => setSheet(user ? 'history' : 'signin')}>History</button><button className="link" onClick={() => setSheet('theme')}>Theme</button><a className="link" href="privacy.html">Privacy</a></nav></div>
      {COACH && sheet === 'coach' && <Suspense fallback={null}><CoachSetup onClose={() => setSheet(null)} onStart={(o) => { setSheet(null); setCoach(o); track('coach_start'); }} /></Suspense>}
      {sheet === 'solo' && <SoloSetup user={user} onStart={startSolo} onClose={() => setSheet(null)} />}
      {sheet === 'join' && (user ? <Join onJoin={join} busy={busy} msg={msg} onClose={() => { setSheet(null); setMsg(''); }} /> : <SignIn invited={invite.get()} busy={busy} msg={msg} onGo={() => run(signIn)} onClose={() => { setSheet(null); setMsg(''); }} />)}
      {sheet === 'signin' && <SignIn busy={busy} msg={msg} onGo={() => run(signIn)} onClose={() => { setSheet(null); setMsg(''); }} />}{sheet === 'theme' && <Sheet title="Theme" onClose={() => setSheet(null)}><ThemePick bare /></Sheet>}{sheet === 'history' && <History onClose={() => setSheet(null)} />}{sheet === 'rules' && <Rules onClose={() => setSheet(null)} />}
    </main>}</>;
}

const Title = () => <h1>Arc<span className="sr">, a free 3D strategy board game in space</span></h1>;
function Left({ ms, at, done }) { const [, t] = useState(0), n = ms - (Date.now() - at); useEffect(() => { const i = setInterval(() => t((x) => x + 1), 1000); return () => clearInterval(i); }, []); useEffect(() => { if (n <= 0) done(); }); const s = Math.max(0, Math.ceil(n / 1000)); return <>AI is playing for you. {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')} left</>; }
const SignIn = ({ onGo, onClose, busy, msg, invited }) => <Sheet title={invited ? `Join room ${invited}` : 'Play with friends'} onClose={onClose}><p className="muted">Sign in so your friends can see who joined, and so you can get your seat back if you drop out.</p>{msg && <p className="alert" role="alert">{msg}</p>}<footer className="sheet__foot"><button className="btn btn--wide" disabled={busy} onClick={onGo}><Google />Sign in with Google</button></footer></Sheet>;

function SoloSetup({ user, onStart, onClose }) {
  const old = (() => { try { return JSON.parse(localStorage.arcOpts); } catch { return null; } })(), [o, set] = useState({ rivals: 3, level: 1, color: 0, ...old }), up = (k) => (v) => set({ ...o, [k]: v }), [name, setName] = useState(myName.get() || user?.name.split(' ')[0] || ''), names = o.names ?? [];
  const start = () => { myName.set(name); onStart(o); };
  return <Sheet title="Play against AI" onClose={onClose}><NameField label="Your name" value={name} onChange={setName} placeholder="Type your name" /><Choice label="Opponents" value={o.rivals} onChange={up('rivals')} items={[[1, '1'], [2, '2'], [3, '3']]} /><fieldset className="choice"><legend>Their names</legend><div className="names">{BOTS.slice(0, o.rivals).map((n, i) => <NameField key={n} hide label={`Opponent ${i + 1} name`} placeholder={n} value={names[i] ?? ''} onChange={(v) => up('names')(BOTS.map((_, j) => (j === i ? v : names[j] ?? '')))} />)}</div></fieldset><Choice label="Difficulty" value={o.level} onChange={up('level')} items={LEVEL} />
    <fieldset className="choice"><legend>Your colour</legend><div className="swatches">{PIECE.map((c, i) => <button key={i} style={{ '--c': c, color: i === 1 ? '#14151a' : '#fff' }} aria-pressed={o.color === i} aria-label={PNAME[i]} onClick={() => up('color')(i)}>{o.color === i && <Icon n="check" />}</button>)}</div></fieldset>
    <footer className="sheet__foot"><button className="btn btn--wide" onClick={start}>Start game</button></footer></Sheet>;
}
function Join({ onJoin, onClose, busy, msg }) {
  const [c, set] = useState('');
  return <Sheet title="Join a room" onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); onJoin(c); }}><label className="code"><span className="muted">6-digit code from your friend</span><div className="code__box">{Array.from({ length: 6 }, (_, i) => <i key={i} className={i === c.length ? 'on' : ''}>{c[i] ?? ''}</i>)}<input autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={c} aria-label="Room code" onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 6); set(v); if (v.length === 6 && c.length < 6) onJoin(v); }} /></div></label>{msg && <p className="alert" role="alert">{msg}</p>}<footer className="sheet__foot"><button className="btn btn--wide" disabled={c.length !== 6 || busy}>{busy ? 'Joining' : 'Join room'}</button></footer></form></Sheet>;
}
function Lobby({ R, user, onLeave }) {
  const r = R.room, [msg, setMsg] = useState(''), [done, setDone] = useState(false), [busy, setBusy] = useState(false), [name, setName] = useState(null); if (!r) return <div className="center"><p className="pill glass">Opening the room</p></div>;
  const link = inviteLink(r.code), send = async (op, x) => { setBusy(true); setMsg(''); try { await R.send(op, x); } catch (e) { setMsg(e.message); } finally { setBusy(false); } }, cfg = (k) => (v) => send('config', { config: { [k]: v } });
  const share = async () => { try { if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'Arc', text: `Join my Arc game. Room code ${r.code}`, url: link }).then(() => track('invite_share')); else { await navigator.clipboard.writeText(link); track('invite_share'); setDone(true); setTimeout(() => setDone(false), 2000); } } catch { /* share sheet dismissed */ } };
  const mine = r.members.find((m) => m.seat === r.seat)?.name ?? '', typed = name ?? mine, changed = cleanName(typed) && cleanName(typed) !== mine;
  const rename = async (e) => { e.preventDefault(); if (!changed || busy) return; myName.set(typed); await send('rename', { name: typed }); setName(null); document.activeElement?.blur?.(); };
  const free = 4 - r.members.length, bots = Math.min(r.config.bots, free), total = r.members.length + bots;
  return <main className="lobby"><section className="sheet glass sheet--lobby"><header className="sheet__head"><button className="ib" onClick={onLeave} aria-label="Leave room"><Icon n="back" /></button><h2>Your room</h2></header>
    <div className="bigcode" aria-label={'Room code ' + r.code.split('').join(' ')}>{r.code.slice(0, 3)}<i />{r.code.slice(3)}</div><button className="btn btn--soft btn--wide" onClick={share}><Icon n={done ? 'check' : 'share'} />{done ? 'Link copied' : 'Invite friends'}</button>
    <form className="rename" onSubmit={rename}><NameField label="Your name" value={typed} onChange={setName} /><button className="btn btn--soft" disabled={!changed || busy}>Save</button></form>
    <ul className="seats">{r.members.map((m) => <li key={m.seat} className={m.away ? 'dim' : ''}><Avatar p={{ name: m.name, color: m.seat }} src={m.avatar} s={32} /><b>{m.name}</b><span className="muted">{[m.seat === r.seat && 'You', m.away ? 'Away' : m.host ? 'Host' : 'Ready'].filter(Boolean).join(', ')}</span></li>)}{Array.from({ length: free }, (_, i) => <li key={'f' + i} className={i < bots ? '' : 'empty'}><span className="avatar avatar--ai" style={{ width: 32, height: 32 }}><Icon n={i < bots ? 'spark' : 'plus'} /></span><b>{i < bots ? 'AI player' : 'Open seat'}</b></li>)}</ul>
    {r.host ? <><Choice label="AI players" value={bots} onChange={cfg('bots')} items={Array.from({ length: free + 1 }, (_, i) => [i, i ? String(i) : 'None'])} />{bots > 0 && <Choice label="AI difficulty" value={r.config.level} onChange={cfg('level')} items={LEVEL} />}</> : <p className="muted">Waiting for the host to start.</p>}
    {msg && <p className="alert" role="alert">{msg}</p>}{r.host && <footer className="sheet__foot"><button className="btn btn--wide" disabled={busy || total < 2} onClick={() => send('start')}>{total < 2 ? 'Invite a friend or add an AI' : `Start with ${total} players`}</button></footer>}</section></main>;
}
