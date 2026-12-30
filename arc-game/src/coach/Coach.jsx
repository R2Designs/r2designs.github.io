// Coach for a real board: the camera finds it, reads it and keeps suggesting the best move. Nothing leaves this device.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EDGE, HEX, VERT, sum } from '../shared/engine.js';
import { play, setSound, soundOn } from '../sound.js';
import { Choice, Icon, Sheet } from '../ui/bits.jsx';
import { CARDS, LAND, coach, confirm, deal, didIt, missing, newCoach, rolled, seePieces, setHand, setKnights, toView } from './state.js';

export const TEAMS = [['Red', '#d8322f'], ['Blue', '#2360c9'], ['White', '#f3f1ea'], ['Orange', '#f08a24']];
const LANDC = ['#2f8a42', '#c8562c', '#9ccb48', '#edb92e', '#9aa0ae', '#dcc48e'], NUMS = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12], MARK = '#67e8f9';
const at = (H, x, y) => { const w = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]; };
const words = (a) => a.map((n, r) => (n ? `${n} ${LAND[r].toLowerCase()}` : 0)).filter(Boolean).join(', ');
const dark = (t) => t === 2;

// ---------- before the camera ----------
export function CoachSetup({ onStart, onClose }) {
  const old = (() => { try { return JSON.parse(localStorage.arcCoach); } catch { return null; } })(), [me, setMe] = useState(old?.me ?? null), [teams, setTeams] = useState(old?.teams ?? [0, 1, 2, 3]);
  const flip = (t) => setTeams(teams.includes(t) ? teams.filter((x) => x !== t) : [...teams, t].sort()), others = teams.filter((t) => t !== me);
  const go = () => { const o = { me, teams: [...new Set([...others, me])].sort() }; localStorage.arcCoach = JSON.stringify(o); try { speechSynthesis.speak(new SpeechSynthesisUtterance(' ')); } catch { /* no voice here */ } onStart(o); };
  const Swatch = ({ t, on, onClick, label }) => <button type="button" style={{ '--c': TEAMS[t][1], color: dark(t) ? '#14151a' : '#fff' }} aria-pressed={on} aria-label={label} onClick={onClick}>{on && <Icon n="check" />}</button>;
  return <Sheet title="Coach a real board" onClose={onClose}><p className="muted">Playing Catan at a table? Point your camera at the board. Arc reads the tiles and pieces, then keeps telling you your best move.</p>
    <fieldset className="choice"><legend>Your colour</legend><div className="swatches">{TEAMS.map(([n], t) => <Swatch key={t} t={t} on={me === t} label={n} onClick={() => setMe(t)} />)}</div></fieldset>
    {me != null && <fieldset className="choice"><legend>Who else is playing?</legend><div className="swatches">{TEAMS.map(([n], t) => t !== me && <Swatch key={t} t={t} on={teams.includes(t)} label={n} onClick={() => flip(t)} />)}</div></fieldset>}
    <p className="muted small">Works with the standard 19-tile board for 3 or 4 players. The video stays on this device.</p>
    <footer className="sheet__foot"><button className="btn btn--wide" disabled={me == null || !others.length} onClick={go}><Icon n="camera" />{me == null ? 'Pick your colour' : others.length ? 'Start camera' : 'Pick who else is playing'}</button></footer></Sheet>;
}

// ---------- the camera, and the worker that looks through it ----------
function useCamera(on) {
  const video = useRef(null), [err, setErr] = useState(''), [ready, setReady] = useState(false);
  const open = useCallback(async () => {
    setErr(''); if (!navigator.mediaDevices?.getUserMedia) { setErr('This browser cannot open a camera. Try Chrome or Safari on your phone.'); return null; }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } });
      return s;
    } catch (e) { setErr(e.name === 'NotAllowedError' ? 'The camera is blocked. Allow it for this site in your browser settings, then try again.' : e.name === 'NotFoundError' ? 'No camera found on this device. Open this page on your phone instead.' : 'The camera could not start. Close other apps that use it, then try again.'); return null; }
  }, []);
  const [n, again] = useState(0);
  useEffect(() => {
    if (!on) return; let s, dead = false, lock; const wake = () => navigator.wakeLock?.request('screen').then((l) => (dead ? l.release() : (lock = l))).catch(() => {});
    open().then(async (x) => { if (!x) return; if (dead) return x.getTracks().forEach((t) => t.stop()); s = x; video.current.srcObject = x; await video.current.play().catch(() => {}); if (!dead) { setReady(true); wake(); } });
    const back = () => { if (!document.hidden) { wake(); video.current?.play().catch(() => {}); } }; document.addEventListener('visibilitychange', back);
    return () => { dead = true; setReady(false); document.removeEventListener('visibilitychange', back); s?.getTracks().forEach((t) => t.stop()); lock?.release?.().catch(() => {}); };
  }, [on, n, open]);
  return { video, err, ready, retry: () => again((x) => x + 1) };
}
const grab = (v, w, h, c) => { if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(v, 0, 0, w, h); return g.getImageData(0, 0, w, h); };

function useEyes(video, ready, onMessage) {
  const w = useRef(null), pose = useRef({ H: null, w: 1, h: 1 }), cb = useRef(onMessage); cb.current = onMessage; const send = useCallback((m) => w.current?.postMessage(m), []);
  useEffect(() => {
    if (!ready) return; const k = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); w.current = k; const big = document.createElement('canvas'), half = document.createElement('canvas'); let busy = false, gap = 400, looks = 0, looked = 0, t, dead = false, sent = 0;
    k.onmessage = ({ data: m }) => { if (m.k === 'pose') { pose.current = { H: m.H, w: pose.current.w, h: pose.current.h, shaky: m.shaky }; busy = false; } if (m.took) gap = Math.max(400, m.took * (++looks > 6 ? 2 : 1.2)); cb.current(m); };
    k.onerror = () => { busy = false; };
    const tick = () => {
      if (dead) return; const v = video.current; t = setTimeout(tick, 40); if (busy && performance.now() - sent < 4000) return; if (document.hidden || !v?.videoWidth) return;
      const f = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight)), W = Math.round((v.videoWidth * f) / 2) * 2, Hh = Math.round((v.videoHeight * f) / 2) * 2, look = performance.now() - looked > gap, full = look || !pose.current.H; pose.current.w = W; pose.current.h = Hh;
      const m = { k: 'frame', w: W, look, now: performance.now() }, move = [], put = (n, i) => { m[n] = { d: i.data, w: i.width, h: i.height }; move.push(i.data.buffer); }; put('small', grab(v, W / 2, Hh / 2, half)); if (full) put('im', grab(v, W, Hh, big)); if (look) looked = performance.now(); busy = true; sent = performance.now(); k.postMessage(m, move);
    }; cb.current({ k: 'up' }); tick(); return () => { dead = true; clearTimeout(t); k.terminate(); w.current = null; pose.current = { H: null, w: 1, h: 1 }; };
  }, [ready]);
  return { pose, send };
}

// ---------- drawing on top of the picture ----------
function paint(g, W, Hh, pose, S, now) {
  g.clearRect(0, 0, W, Hh); if (!pose.H) return; const f = Math.max(W / pose.w, Hh / pose.h), ox = (W - pose.w * f) / 2, oy = (Hh - pose.h * f) / 2, H = pose.H, p = (x, y) => { const q = at(H, x, y); return [q[0] * f + ox, q[1] * f + oy]; }, u = Math.hypot(...p(1, 0).map((v, i) => v - p(0, 0)[i])), { C, step, fix, mark, unsure } = S;
  const line = (a, b, w, c) => { g.lineWidth = w; g.strokeStyle = c; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); }, ends = (e, k = 0.2) => { const A = VERT[EDGE[e].a], B = VERT[EDGE[e].b]; return [p(A.x + (B.x - A.x) * k, A.z + (B.z - A.z) * k), p(B.x + (A.x - B.x) * k, B.z + (A.z - B.z) * k)]; }; g.lineCap = g.lineJoin = 'round'; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (!C.hexes) { HEX.forEach((h) => { g.beginPath(); h.v.forEach((v, i) => g[i ? 'lineTo' : 'moveTo'](...p(VERT[v].x, VERT[v].z))); g.closePath(); g.lineWidth = 2; g.strokeStyle = 'rgba(103,232,249,.8)'; g.stroke(); }); return; }
  const tiles = step === 'check' || fix === 'tiles', size = Math.max(11, Math.min(18, u * 0.3)), tag = (x, y, t, bg, fg, ring) => { g.font = `700 ${size}px "Archivo Variable", sans-serif`; const w = g.measureText(t).width + size, h = size * 1.6; g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, h / 2); g.fillStyle = bg; g.fill(); g.lineWidth = ring ? 3 : 1.5; g.strokeStyle = ring ?? 'rgba(0,0,0,.6)'; g.stroke(); g.fillStyle = fg; g.fillText(t, x, y + 1); };
  if (tiles) HEX.forEach((h, i) => { const [x, y] = p(h.x, h.z), t = C.hexes[i]; tag(x, y + u * 0.5, t.t === 5 ? 'Desert' : `${t.n} ${LAND[t.t]}`, LANDC[t.t], [0, 1].includes(t.t) ? '#fff' : '#14151a', unsure?.has(i) ? '#ffe066' : null); });
  if (!tiles && step !== 'check') {
    for (const e in C.edge) { const [a, b] = ends(e, 0.24), c = TEAMS[C.edge[e]][1]; line(a, b, 7, 'rgba(6,8,14,.85)'); line(a, b, 3.5, c); }
    for (const v in C.vert) { const [x, y] = p(VERT[v].x, VERT[v].z), r = C.vert[v][1] === 2 ? 9 : 6; g.beginPath(); if (C.vert[v][1] === 2) g.roundRect(x - r, y - r, r * 2, r * 2, 4); else g.arc(x, y, r, 0, 7); g.fillStyle = TEAMS[C.vert[v][0]][1]; g.fill(); g.lineWidth = 2.5; g.strokeStyle = 'rgba(6,8,14,.85)'; g.stroke(); }
    if (fix === 'pieces') VERT.forEach((v, i) => { if (C.vert[i]) return; const [x, y] = p(v.x, v.z); g.beginPath(); g.arc(x, y, 3, 0, 7); g.fillStyle = 'rgba(255,255,255,.9)'; g.fill(); });
    if (fix === 'harbours' || !fix) C.docks.forEach((d) => { const E = EDGE[d.e], [x, y] = p(E.x * 1.13, E.z * 1.13); if (fix) tag(x, y, d.t === 5 ? '3:1' : '2:1 ' + LAND[d.t], d.t === 5 ? '#fff' : LANDC[d.t], d.t < 2 ? '#fff' : '#14151a'); });
    if (fix === 'harbours') EDGE.forEach((E, e) => { if (E.h.length > 1 || C.docks.some((d) => d.e === e)) return; const [x, y] = p(E.x * 1.1, E.z * 1.1); g.beginPath(); g.arc(x, y, 4, 0, 7); g.fillStyle = 'rgba(255,255,255,.9)'; g.fill(); });
    const rb = C.robber < 0 ? C.hexes.findIndex((h) => h.t === 5) : C.robber; if (fix === 'robber' && rb >= 0) { const [x, y] = p(HEX[rb].x, HEX[rb].z); tag(x, y, 'Robber', '#14151a', '#fff', '#fff'); }
  }
  if (!mark || fix || step === 'check') return; const k = 0.5 + 0.5 * Math.sin(now / 260), glow = (f) => { g.save(); g.shadowColor = MARK; g.shadowBlur = 8 + k * 16; f(); g.restore(); };
  mark.edge?.forEach((e) => { const [a, b] = ends(e, 0.14); line(a, b, 16, 'rgba(6,8,14,.75)'); glow(() => line(a, b, 8 + k * 2, MARK)); });
  mark.vert?.forEach((v, i) => { const [x, y] = p(VERT[v].x, VERT[v].z), r = Math.max(12, u * 0.22) * (i ? 0.75 : 1) + (i ? 0 : k * 4); g.beginPath(); g.arc(x, y, r, 0, 7); g.lineWidth = 9; g.strokeStyle = 'rgba(6,8,14,.75)'; g.stroke(); glow(() => { g.lineWidth = i ? 3 : 5; g.strokeStyle = i ? 'rgba(255,255,255,.9)' : MARK; g.stroke(); }); });
  mark.hex?.forEach((h) => { g.beginPath(); HEX[h].v.forEach((v, i) => { const a = VERT[v], [x, y] = p(HEX[h].x + (a.x - HEX[h].x) * 0.88, HEX[h].z + (a.z - HEX[h].z) * 0.88); g[i ? 'lineTo' : 'moveTo'](x, y); }); g.closePath(); g.lineWidth = 9; g.strokeStyle = 'rgba(6,8,14,.75)'; g.stroke(); glow(() => { g.lineWidth = 5; g.strokeStyle = MARK; g.stroke(); }); });
}

// ---------- the screen ----------
const NAMES = { road: 'a road', settle: 'a settlement', city: 'a city' };
export default function Coach({ setup, onLeave }) {
  const cam = useCamera(true), layer = useRef(null), [C, setC] = useState(() => newCoach(setup)), [step, setStep] = useState('find'), [seen, setSeen] = useState({ found: 0, reads: 0, lost: false, other: false }), [unsure, setUnsure] = useState(null), [fix, setFix] = useState(null), [edit, setEdit] = useState(null), [pane, setPane] = useState(null), [note, setNote] = useState(''), [loud, setLoud] = useState(soundOn()), [odds, setOdds] = useState(null), [undo, setUndo] = useState(null), [ok, setOk] = useState(false);
  const now = useRef(null); now.current = { C, step }; const fixed = useRef({ v: {}, e: {} }), tally = useRef({}), synced = useRef(false), lostAt = useRef(0), shown = useRef({}), gone = useRef(0), sees = useRef(undefined), pin = useRef(undefined);
  const say = useCallback((t) => { try { if (!soundOn()) return; speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.rate = 1.05; u.lang = 'en'; speechSynthesis.speak(u); } catch { /* no voice here */ } }, []);
  const tell = useCallback((t) => { setNote(t); clearTimeout(tell.t); tell.t = setTimeout(() => setNote(''), 3200); }, []);
  const change = useCallback((D, words) => { setUndo(now.current.C); setC(D); if (words) tell(words); }, [tell]);

  const eyes = useEyes(cam.video, cam.ready, (m) => {
    const { C, step } = now.current; if (m.k === 'up') { eyes.send({ k: 'know', teams: C.teams, board: C.hexes, fixed: fixed.current, keep: { vert: C.vert, edge: C.edge } }); return; }
    if (m.k === 'pose') { if (m.H) { lostAt.current = 0; setSeen((s) => (s.lost || s.found !== 18 || s.other ? { ...s, lost: false, other: false, found: 18 } : s)); if (step === 'find') setStep('read'); } else { lostAt.current ||= performance.now(); const lost = performance.now() - lostAt.current > 900; setSeen((s) => (s.found === m.found && s.lost === lost && s.other === !!m.other ? s : { ...s, found: m.found ?? 0, lost, other: !!m.other })); if (step === 'read' && lost) setStep('find'); } }
    if (m.k === 'reading') setSeen((s) => ({ ...s, reads: m.n }));
    if (m.k === 'board' && !C.hexes) { setUnsure(new Set(m.hexes.map((h, i) => (h.sure < 0.45 ? i : -1)).filter((i) => i >= 0))); setC({ ...C, hexes: m.hexes.map(({ t, n }) => ({ t, n })) }); setStep('check'); play('gain'); say('I have read the board. Check the tiles.'); }
    if (m.k === 'pieces' && step === 'play' && C.hexes) {
      const on = C.robber < 0 ? C.hexes.findIndex((h) => h.t === 5) : C.robber; sees.current = m.robber; if (m.robber !== pin.current) pin.current = undefined; // what you say wins until the robber moves again
      if (m.robber != null && pin.current === undefined && m.robber !== on) { gone.current++; if (gone.current > 2) { gone.current = 0; setC((c) => ({ ...c, robber: m.robber, seven: c.seven === 'move' ? null : c.seven })); tell(`Robber on ${LAND[C.hexes[m.robber].t].toLowerCase()}${C.hexes[m.robber].n ? ` ${C.hexes[m.robber].n}` : ''}`); return; } } else gone.current = 0;
      if (!synced.current) { tally.current.n = (tally.current.n ?? 0) + 1; if (tally.current.n < 4) return; synced.current = true; setOk(true); tally.current = {}; const [D, news] = seePieces(C, { vert: m.vert, edge: m.edge }, { quiet: true }); setC(D); if (news.length) tell(`I can see ${news.length} ${news.length === 1 ? 'piece' : 'pieces'}`); return; }
      const P = confirm(C, m, tally.current, { steady: m.tokens >= 13 }); if (!P) return; const [D, news] = seePieces(C, P); setC(D); if (news.length) { play('build'); const n = news[0]; tell(news.length > 1 ? `${news.length} new pieces` : `${n.t === C.me ? 'You' : TEAMS[n.t][0]} built ${NAMES[n.k]}`); }
    }
  });
  useEffect(() => { eyes.send({ k: 'know', board: step === 'play' || step === 'check' ? C.hexes : null, keep: { vert: C.vert, edge: C.edge }, fixed: fixed.current }); }, [C.hexes, C.vert, C.edge, step]);

  const A = useMemo(() => (step !== 'play' ? null : ok ? coach(C) : { title: 'Looking for pieces', why: 'Keep the board in view for a moment.', others: [], alerts: [] }), [C, step, ok]);
  const spoken = useRef(''), text = A && `${A.title}. ${A.why}`; useEffect(() => { if (!text || !ok || pane || fix) return; const t = setTimeout(() => { if (spoken.current !== text) { spoken.current = text; say(text); } }, 900); return () => clearTimeout(t); }, [text, pane, fix, loud]);
  useEffect(() => () => { try { speechSynthesis.cancel(); } catch { /* no voice here */ } }, []);
  useEffect(() => { if (step !== 'play' || !C.going || missing(C).length) { setOdds(null); return; } const w = new Worker(new URL('../odds.worker.js', import.meta.url), { type: 'module' }), t = setTimeout(() => w.postMessage(toView({ ...C, seven: null })), 500); w.onmessage = ({ data: m }) => { if (m.n > 60) setOdds(m.odds[C.teams.indexOf(C.me)]); if (m.n >= 300) w.terminate(); }; return () => { clearTimeout(t); w.terminate(); }; }, [C, step]);

  // draw every frame, easing towards the latest position so the marks do not jump
  useEffect(() => { let id, H = null; const go = (t) => { id = requestAnimationFrame(go); const c = layer.current; if (!c) return; const d = Math.min(2, devicePixelRatio || 1), W = c.clientWidth, Hh = c.clientHeight; if (c.width !== Math.round(W * d) || c.height !== Math.round(Hh * d)) { c.width = Math.round(W * d); c.height = Math.round(Hh * d); } const p = eyes.pose.current, T = p.H && p.H.map((v) => v / p.H[8]); H = T && (H ? H.map((v, i) => v + (T[i] - v) * 0.7) : T); const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); paint(g, W, Hh, { ...p, H }, shown.current, t); }; id = requestAnimationFrame(go); return () => cancelAnimationFrame(id); }, []);
  shown.current = { C, step, fix, unsure, mark: pane ? null : A?.mark };

  // tapping the picture while checking or fixing
  const tap = (e) => {
    const mode = step === 'check' ? 'tiles' : fix, p = eyes.pose.current; if (!mode || !p.H) return; const b = layer.current.getBoundingClientRect(), f = Math.max(b.width / p.w, b.height / p.h), X = e.clientX - b.left, Y = e.clientY - b.top, to = (x, y) => { const q = at(p.H, x, y); return Math.hypot(q[0] * f + (b.width - p.w * f) / 2 - X, q[1] * f + (b.height - p.h * f) / 2 - Y); };
    const best = (l) => l.reduce((m, [id, x, y, k = 1]) => { const d = to(x, y) * k; return d < m[1] ? [id, d] : m; }, [null, 64])[0];
    if (mode === 'tiles' || mode === 'robber') { const i = best(HEX.map((h, i) => [i, h.x, h.z])); if (i == null) return; play('tap'); if (mode === 'robber') pin.current = sees.current, change({ ...C, robber: i, seven: C.seven === 'move' ? null : C.seven }, 'Robber moved'); else setEdit({ k: 'tile', i }); }
    if (mode === 'pieces') { const i = best([...VERT.map((v, i) => ['v' + i, v.x, v.z]), ...EDGE.map((x, i) => ['e' + i, x.x, x.z])]); if (i) { play('tap'); setEdit({ k: i[0], i: +i.slice(1) }); } }
    if (mode === 'harbours') { const i = best(EDGE.map((x, i) => [i, x.x * 1.1, x.z * 1.1]).filter(([i]) => EDGE[i].h.length === 1)); if (i != null) { play('tap'); setEdit({ k: 'dock', i }); } }
  };
  const put = (value) => { const { k, i } = edit; setEdit(null); fixed.current[k][i] = value; const next = { vert: { ...C.vert }, edge: { ...C.edge } }, map = k === 'v' ? next.vert : next.edge; if (value == null) delete map[i]; else map[i] = value; setUndo(C); setC(seePieces(C, next, { quiet: true })[0]); };
  const roll = (n) => { const D = rolled(C, n), got = D.hand[C.me].map((v, r) => v - C.hand[C.me][r]); play('dice'); setPane(null); change(D, n === 7 ? 'A 7' : sum(got) ? `You got ${words(got)}` : `${n}. Nothing for you`); };
  const act = () => { play('tap'); if (A.act.t === 'robber') pin.current = sees.current; change(didIt(C, A.act), 'Done'); }, hidden = A?.act && ['bank', 'dev', 'play', 'discard', 'robber', 'offer'].includes(A.act.t);
  const status = cam.err ? '' : !cam.ready ? 'Starting the camera' : step === 'find' ? 'Looking for the board' : step === 'read' ? 'Reading the tiles' : seen.lost ? (seen.other ? 'This looks like a different board' : 'Point at the board') : note || (step === 'check' ? 'Check the tiles' : 'Watching the board');
  const live = step === 'play' && !seen.lost, mine = C.hand[C.me];

  return <div className="coach"><video ref={cam.video} playsInline muted autoPlay /><canvas ref={layer} className="coach__layer" onClick={tap} />
    <header className="coach__top"><button className="ib glass" onClick={onLeave} aria-label="Close the camera"><Icon n="back" /></button>{status && <p className={'coach__status glass' + (live ? ' is-live' : '')} role="status">{status}</p>}
      <button className="ib glass" aria-pressed={loud} aria-label={loud ? 'Turn voice off' : 'Turn voice on'} onClick={() => { const v = !loud; setSound(v); setLoud(v); if (!v) try { speechSynthesis.cancel(); } catch { /* no voice here */ } }}><Icon n={loud ? 'sound' : 'mute'} /></button></header>
    {cam.err ? <section className="coach__panel glass"><h2>Can't open the camera</h2><p>{cam.err}</p><button className="btn btn--wide" onClick={cam.retry}>Try again</button></section>
      : step === 'find' || step === 'read' ? <section className="coach__panel glass"><h2>{step === 'read' ? 'Hold still' : seen.found > 6 ? 'Almost there' : 'Show me the whole board'}</h2><p>{step === 'read' ? 'Reading each tile and number.' : seen.found > 6 ? `I can see ${Math.min(18, seen.found)} of the 18 numbers. Move so every tile fits.` : 'Hold your phone above the table so all 19 tiles fit in the picture. Good light helps.'}</p><div className="coach__bar"><i style={{ transform: `scaleX(${step === 'read' ? 0.6 + Math.min(5, seen.reads) * 0.08 : Math.min(1, seen.found / 18) * 0.6})` }} /></div></section>
      : step === 'check' ? <section className="coach__panel glass"><h2>Is this your board?</h2><p>{unsure?.size ? `I'm not sure about the ${unsure.size === 1 ? 'tile' : unsure.size + ' tiles'} ringed in yellow. Tap a tile to change it.` : 'Tap a tile to change it.'}</p><div className="coach__acts"><button className="btn btn--soft" onClick={() => { eyes.send({ k: 'know', board: null }); setUnsure(null); setC(newCoach(setup)); setSeen((s) => ({ ...s, reads: 0 })); setStep('read'); }}>Read again</button><button className="btn" onClick={() => { setStep('play'); play('turn'); }}>Looks right</button></div></section>
      : fix ? <section className="coach__panel glass"><h2>Fix what I see</h2><p>{{ pieces: 'Tap a corner or a side of a tile.', tiles: 'Tap a tile.', robber: 'Tap the tile with the robber.', harbours: 'Tap a shore to add its harbour. It makes trades cheaper.' }[fix]}</p><Choice label="What to fix" value={fix} onChange={setFix} items={[['pieces', 'Pieces'], ['tiles', 'Tiles'], ['robber', 'Robber'], ['harbours', 'Harbours']]} /><button className="btn btn--wide" onClick={() => setFix(null)}>Done</button></section>
      : pane === 'roll' ? <section className="coach__panel glass"><div className="coach__head"><h2>What was rolled?</h2><button className="ib" onClick={() => setPane(null)} aria-label="Close"><Icon n="close" /></button></div><div className="dicepad">{[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => <button key={n} onClick={() => roll(n)} className={n === 6 || n === 8 ? 'hot' : ''}>{n}</button>)}</div></section>
      : pane === 'cards' ? <Cards C={C} setC={setC} onClose={() => setPane(null)} />
      : <section className="coach__panel glass" aria-live="polite"><div className="coach__say"><h2>{A.title}</h2><p>{A.why}</p>{A.alerts.map((t) => <p key={t} className="coach__warn">{t}</p>)}</div>
        {A.ask === 'second' ? <div className="coach__pick">{A.pick.map((p) => <button key={p.v} className="btn btn--soft" onClick={() => { const D = deal(C, p.v); play('gain'); change(D, `You got ${words(p.res)}`); }}>{p.name}</button>)}<button className="btn btn--ghost" onClick={() => setC({ ...C, dealt: Object.fromEntries(C.teams.map((t) => [t, true])) })}>We are already playing</button></div>
          : A.ask === 'seven' ? <div className="coach__acts"><button className="btn btn--soft" onClick={() => setC({ ...C, seven: null })}>Someone else</button><button className="btn" onClick={() => setC({ ...C, seven: 'move' })}>I did</button></div>
          : A.wait ? <button className="btn btn--soft" onClick={() => change({ ...C, going: true }, 'Game on')}>Everyone has placed</button>
          : hidden ? <div className="coach__acts"><button className="btn" onClick={act}>{A.act.t === 'offer' ? 'They accepted' : A.act.t === 'robber' ? 'Moved it' : 'I did this'}</button></div> : A.others[0] && <p className="coach__or"><b>Or</b> {A.others[0].title[0].toLowerCase() + A.others[0].title.slice(1)}. {A.others[0].why}</p>}
        <button className="hand5" onClick={() => setPane('cards')} aria-label={`Your cards: ${words(mine) || 'none'}. Change`}>{mine.map((n, r) => <span key={r} className={n ? '' : 'none'} style={{ '--c': LANDC[r] }}><b>{n}</b><small>{LAND[r]}</small></span>)}</button>
        <nav className="coach__nav"><button className="btn" onClick={() => setPane('roll')}><Icon n="dice" />Dice rolled</button><button className="btn btn--soft" onClick={() => setFix('pieces')}>Fix</button>{undo && <button className="ib ib--soft" aria-label="Undo" onClick={() => { setC(undo); setUndo(null); tell('Undone'); }}><Icon n="undo" /></button>}{C.going && odds != null && <span className="coach__odds"><b>{Math.round(odds * 100)}%</b><small>win chance</small></span>}</nav></section>}
    {edit?.k === 'tile' && <TileEdit h={C.hexes[edit.i]} onClose={() => setEdit(null)} onSave={(h) => { const i = edit.i; setEdit(null); setC({ ...C, hexes: C.hexes.map((x, j) => (j === i ? h : x)) }); setUnsure((u) => { const s = new Set(u); s.delete(i); return s; }); }} />}
    {(edit?.k === 'v' || edit?.k === 'e') && <Sheet title={edit.k === 'v' ? 'What is on this corner?' : 'Whose road is this?'} onClose={() => setEdit(null)}><div className="rows">{C.teams.flatMap((t) => (edit.k === 'v' ? [[t, 1], [t, 2]] : [t]).map((x) => { const team = edit.k === 'v' ? x[0] : x; return <button key={String(x)} className="row row--alt" onClick={() => put(x)}><i className="blob" style={{ background: TEAMS[team][1] }} /><b>{TEAMS[team][0]} {edit.k === 'e' ? 'road' : x[1] === 2 ? 'city' : 'settlement'}</b></button>; }))}<button className="row row--alt" onClick={() => put(null)}><i className="blob blob--none" /><b>Nothing</b></button></div></Sheet>}
    {edit?.k === 'dock' && <Sheet title="Which harbour is here?" onClose={() => setEdit(null)}><div className="rows">{[5, 0, 1, 2, 3, 4, null].map((t) => <button key={t} className="row row--alt" onClick={() => { const e = edit.i; setEdit(null); setC({ ...C, docks: [...C.docks.filter((d) => d.e !== e), ...(t == null ? [] : [{ e, t }])] }); }}><i className={'blob' + (t == null ? ' blob--none' : '')} style={{ background: t == null ? undefined : t === 5 ? '#fff' : LANDC[t] }} /><b>{t == null ? 'No harbour' : t === 5 ? '3 of anything for 1' : `2 ${LAND[t].toLowerCase()} for 1`}</b></button>)}</div></Sheet>}
  </div>;
}

function TileEdit({ h, onSave, onClose }) {
  const [t, setT] = useState(h.t), [n, setN] = useState(h.n || null);
  return <Sheet title="Change this tile" onClose={onClose}><fieldset className="choice"><legend>Land</legend><div className="lands">{LAND.map((l, i) => <button key={l} type="button" aria-pressed={t === i} style={{ '--c': LANDC[i] }} onClick={() => setT(i)}>{l}</button>)}</div></fieldset>
    {t < 5 && <fieldset className="choice"><legend>Number</legend><div className="dicepad dicepad--5">{NUMS.map((x) => <button key={x} type="button" aria-pressed={n === x} className={x === 6 || x === 8 ? 'hot' : ''} onClick={() => setN(x)}>{x}</button>)}</div></fieldset>}
    <footer className="sheet__foot"><button className="btn btn--wide" disabled={t < 5 && !n} onClick={() => onSave({ t, n: t === 5 ? 0 : n })}>Save</button></footer></Sheet>;
}
const Step = ({ value, onChange, label }) => <span className="step"><button onClick={() => onChange(Math.max(0, value - 1))} disabled={!value} aria-label={`Fewer ${label}`}><Icon n="minus" s={16} /></button><b>{value}</b><button onClick={() => onChange(value + 1)} aria-label={`More ${label}`}><Icon n="plus" s={16} /></button></span>;
function Cards({ C, setC, onClose }) {
  const mine = C.hand[C.me];
  return <section className="coach__panel coach__panel--tall glass"><div className="coach__head"><h2>Your cards</h2><button className="btn btn--sm" onClick={onClose}>Done</button></div><p className="muted small">I add cards when you enter a roll and take them away when I see you build. Correct them here after trades.</p>
    <div className="cardrow">{mine.map((n, r) => <div key={r}><i className="blob" style={{ background: LANDC[r] }} /><span>{LAND[r]}</span><Step value={n} label={LAND[r]} onChange={(v) => setC(setHand(C, mine.map((x, i) => (i === r ? v : x))))} /></div>)}</div>
    <h4>Development cards you hold</h4><div className="cardrow">{CARDS.map((c, i) => <div key={c}><span>{c}</span><Step value={C.dev[i]} label={c} onChange={(v) => setC({ ...C, dev: C.dev.map((x, j) => (j === i ? v : x)) })} /></div>)}</div>
    <h4>Knights played</h4><div className="cardrow">{C.teams.map((t) => <div key={t}><i className="blob" style={{ background: TEAMS[t][1] }} /><span>{t === C.me ? 'You' : TEAMS[t][0]}</span><Step value={C.knights[t]} label="knights" onChange={(v) => setC(setKnights(C, t, v))} /></div>)}</div></section>;
}
