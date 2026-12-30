// The live 3D board: builds a game's map, animates changes, handles cameras and picking.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { HEX, VERT, EDGE } from '../shared/engine.js';
import { Space } from './space.js';
import { T } from '../theme.js';
import { loadArt, tileTop, rockBase, rng, piece, ghost, singularity, figure, token, dock, dockLabel, die, FACE_ROT, FACING, COLORS, tileMaterial, tileFrame, tileTrim } from './models.js';

export const VIEWS = [
  { id: 'orbit', name: 'Command', hint: 'Angled view of the whole board' },
  { id: 'top', name: 'Top', hint: 'Straight down, like a map' },
  { id: 'side', name: 'Side', hint: 'Low along the horizon' },
  { id: 'surface', name: 'Surface', hint: 'Stand beside your outpost' },
  { id: 'cinema', name: 'Cinematic', hint: 'Slow flight, controls hidden' },
];
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const out = (t) => 1 - (1 - t) ** 3;
const spring = (t) => 1 - Math.exp(-6 * t) * Math.cos(9 * t);

export class Board {
  constructor(el) {
    this.el = el; const lite = (this.lite = Math.min(innerWidth, innerHeight) < 700 || navigator.hardwareConcurrency <= 4);
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const r = (this.r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }));
    this.fine = this.best(); this.dpr = this.fine; r.setPixelRatio(this.dpr); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1; // keeps strong colours strong
    el.appendChild(r.domElement);
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(40, 1, 0.05, 400); this.cam.position.set(0, 9, 12); this.scene.add(this.cam);
    this.space = new Space(r, this.scene, lite);
    this.ctl = new OrbitControls(this.cam, r.domElement); Object.assign(this.ctl, { enableDamping: true, dampingFactor: 0.07, minDistance: 1.6, maxDistance: 34, maxPolarAngle: 1.52, rotateSpeed: 0.7, zoomSpeed: 0.8, screenSpacePanning: false, maxTargetRadius: 6 }); // sliding can never lose the board
    this.ctl.addEventListener('start', () => { this.fly = null; if (this.view === 'cinema' || this.hand) this.free = true; });
    this.comp = new EffectComposer(r, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
    this.comp.addPass(new RenderPass(this.scene, this.cam)); this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.14, 0.5, 0.92); this.comp.addPass(this.bloom); this.comp.addPass(new OutputPass());
    this.map = new THREE.Group(); this.built = new THREE.Group(); this.marks = new THREE.Group(); this.hints = new THREE.Group(); this.fx = new THREE.Group(); this.scene.add(this.map, this.built, this.marks, this.hints, this.fx);
    this.inset = { l: 0, r: 0, t: 0, b: 0 }; this.anim = new Set(); this.have = {}; this.targets = null; this.tokens = []; this.view = 'orbit'; this.slow = 0;
    this.makeDice(); this.input();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el); this.resize();
    this.clock = new THREE.Timer(); r.setAnimationLoop(() => this.frame());
  }
  async load(tick) { await Promise.all([document.fonts.load('900 100px "Archivo Variable"').catch(() => {}), this.setTheme(tick)]); this.frameGeo = tileFrame(); this.trimGeo = tileTrim(); this.rock = rockBase(); }
  // Fetch the current theme's art (once each), then redraw the map with it.
  async setTheme(tick) {
    const id = T.id, a = await ((this.arts ??= {})[id] ??= loadArt(this.r, this.lite, tick).catch((e) => { delete this.arts[id]; throw e; })); if (this.dead || T.id !== id || this.art === a) return;
    this.art = a; this.top = a.top ??= tileTop(T.hex); this.tileMat = a.mats ??= a.tiles.map((map, i) => tileMaterial(map, i, a.means[i])); this.space.dress();
    if (this.state && this.rock) { this.id = null; this.setState(this.state); }
  }
  sleep(on) { this.r.setAnimationLoop(on ? null : () => this.frame()); } // nothing to draw while the camera is open
  dispose() { this.dead = true; this.r.setAnimationLoop(null); this.ro.disconnect(); this.ctl.dispose(); this.unbind(); this.comp.dispose(); this.r.dispose(); this.r.domElement.remove(); }

  // ---------- sharpness ----------
  // Match the screen, and draw above it on ordinary (non-Retina) displays, within a sane pixel count.
  best() { const w = this.el.clientWidth || innerWidth, h = this.el.clientHeight || innerHeight, want = this.lite ? Math.min(devicePixelRatio, 2.25) : Math.max(2, Math.min(devicePixelRatio, 2.5)); return Math.max(1, Math.min(want, Math.sqrt((this.lite ? 4e6 : 9e6) / (w * h)))); }
  setDpr(v) { this.dpr = v; this.r.setPixelRatio(v); this.comp.setPixelRatio(v); this.space.starMat.uniforms.dpr.value = v; }
  // Only trade sharpness for speed when it truly helps: try one step down, keep it only if frames
  // get faster (a 30fps power-saving cap does not), and climb back once there is room again.
  govern(ms) {
    const q = (this.q ??= { n: -90, sum: 0, wait: 20, calm: 0, from: 0, hold: 0 }); if (document.hidden || ms > 400) { q.n = Math.min(q.n, 0); q.sum = 0; return; }
    if (++q.n <= 0) return; q.sum += ms; if (q.n < 60) return; const avg = q.sum / q.n; q.n = -6; q.sum = 0; q.hold -= (avg * 60) / 1000;
    if (q.from) { const { from, was } = q; q.from = 0; if (avg > was * 0.88) { this.setDpr(from); q.hold = 90; } return; }
    const low = this.fine * 0.7; if (avg > 30 && q.hold <= 0 && this.dpr > low + 0.01) { q.from = this.dpr; q.was = avg; q.calm = 0; this.setDpr(Math.max(low, this.dpr * 0.84)); if (q.up) { q.wait = Math.min(300, q.wait * 2); q.up = false; } return; }
    if (this.dpr < this.fine - 0.01 && avg < 21) { q.calm += (avg * 60) / 1000; if (q.calm > q.wait) { q.calm = 0; q.up = true; this.setDpr(Math.min(this.fine, this.dpr / 0.84)); } } else q.calm = 0;
  }

  resize() {
    const f = this.best(); if (Math.abs(f - this.fine) > 0.01) { this.dpr = f * (this.dpr / this.fine); this.fine = f; this.r.setPixelRatio(this.dpr); }
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1; this.w = w; this.h = h; this.r.setSize(w, h); this.comp.setPixelRatio(this.dpr); this.comp.setSize(w, h); this.space.starMat.uniforms.dpr.value = this.dpr;
    this.cam.aspect = w / h; this.offset(); if (!this.free) this.go(this.view, 0);
  }
  offset() { const i = this.inset; this.cam.setViewOffset(this.w, this.h, (i.r - i.l) / 2, (i.b - i.t) / 2, this.w, this.h); this.cam.updateProjectionMatrix(); }
  setInset(i) { const o = this.inset; if (o.l === i.l && o.r === i.r && o.t === i.t && o.b === i.b) return; this.inset = i; this.offset(); if (!this.free) this.go(this.view, 700); }

  // ---------- cameras ----------
  pose(id) {
    const i = this.inset, w = Math.max(120, this.w - i.l - i.r), h = Math.max(120, this.h - i.t - i.b);
    if (id === 'orbit' || id === 'top') return this.fit(id === 'top' ? 89.9 : Math.min(68, Math.max(50, 57 + (1.15 - w / h) * 32)), id === 'top' ? 34 : 38, w, h);
    const need = (fov, hw, hh) => { const f = Math.tan((fov * Math.PI) / 360) / (this.h / 2); return Math.max(hw / (f * (w / 2)), hh / (f * (h / 2))); };
    if (id === 'side') { const d = need(34, 5.4, 1.6); return { p: V(0, d * 0.2, d * 0.98), t: V(0, 0.2, 0), fov: 34 }; }
    if (id === 'surface') {
      const S = this.state, v = S && Object.keys(S.vert).filter((k) => S.vert[k][0] === S.me).sort((a, b) => S.vert[b][1] - S.vert[a][1])[0], a = v != null ? V(VERT[v].x, 0, VERT[v].z) : V(0, 0, 3.4);
      const o = a.clone().setY(0); if (o.length() < 0.8) o.set(0.3, 0, 1); o.normalize(); const side = V(-o.z, 0, o.x);
      return { p: a.clone().addScaledVector(o, 1.7).addScaledVector(side, 0.75).setY(1.0), t: a.clone().addScaledVector(o, -1.2).setY(0.2), fov: 56 };
    }
    const d = need(38, 4.9, 4.1); return { p: V(0, d * 0.72, d * 0.72), t: V(0, 0, 0.12), fov: 38 }; // cinematic
  }
  // The closest camera at this tilt that still shows every tile and dock sign inside the free part of the screen (w by h).
  fit(tilt, fov, w, h) {
    const a = (tilt * Math.PI) / 180, back = V(0, Math.sin(a), Math.cos(a)), up = V(0, Math.cos(a), -Math.sin(a)), k = Math.tan((fov * Math.PI) / 360) / this.h, tx = k * w, ty = k * h, pts = VERT.map((v) => V(v.x, 0, v.z));
    this.docks?.forEach((g) => { const l = g.userData.label.position; pts.push(V(l.x - 0.36, l.y + 0.16, l.z), V(l.x + 0.36, l.y - 0.16, l.z)); if (g.userData.still) pts.push(V(l.x, 0.45, l.z - 0.4)); });
    const span = (f, t) => { let hi = -1e9, lo = 1e9; for (const p of pts) { const s = f(p), z = p.dot(back) * t; hi = Math.max(hi, s + z); lo = Math.min(lo, s - z); } return [(hi - lo) / (2 * t), (hi + lo) / 2]; };
    const [dx, ox] = span((p) => p.x, tx), [dy, oy] = span((p) => p.dot(up), ty), d = Math.max(dx, dy) * 1.02, off = V(ox, 0, 0).addScaledVector(up, oy), t = off.clone().addScaledVector(back, -off.y / back.y);
    return { p: off.addScaledVector(back, d), t, fov };
  }
  go(id, ms = 1400) {
    this.view = id; this.free = false; const p = this.pose(id);
    if (!ms || this.calm) { this.cam.position.copy(p.p); this.ctl.target.copy(p.t); this.cam.fov = p.fov; this.cam.updateProjectionMatrix(); this.fly = null; this.ctl.update(); return; }
    const s = (c, t) => new THREE.Spherical().setFromVector3(c.clone().sub(t)); const a = s(this.cam.position, this.ctl.target), b = s(p.p, p.t); b.theta = a.theta + (((b.theta - a.theta + Math.PI) % 6.2832) + 6.2832) % 6.2832 - Math.PI;
    this.fly = { a, b, ta: this.ctl.target.clone(), tb: p.t, fa: this.cam.fov, fb: p.fov, t: 0, d: ms / 1000 };
  }
  // Hand tool: one finger or the left button slides the map; turning moves to two fingers or the right button.
  setHand(on) {
    this.hand = on; const { ROTATE, PAN, DOLLY } = THREE.MOUSE, T = THREE.TOUCH;
    this.ctl.mouseButtons = { LEFT: on ? PAN : ROTATE, MIDDLE: DOLLY, RIGHT: on ? ROTATE : PAN }; this.ctl.touches = { ONE: on ? T.PAN : T.ROTATE, TWO: on ? T.DOLLY_ROTATE : T.DOLLY_PAN }; this.cursor();
  }
  cursor(over, held) { this.el.style.cursor = this.hand && held ? 'grabbing' : over ? 'pointer' : this.hand ? 'grab' : ''; }
  project(x, y, z) { const v = V(x, y, z).project(this.cam); return { x: ((v.x + 1) / 2) * this.w, y: ((1 - v.y) / 2) * this.h, ok: v.z < 1 }; }
  hexPoint(h) { return this.project(HEX[h].x, 0.3, HEX[h].z); }

  // ---------- board ----------
  setState(S) {
    const id = JSON.stringify(S.hexes) + JSON.stringify(S.docks); this.state = S;
    if (id !== this.id) { this.id = id; this.buildMap(S); if (!this.free && (this.view === 'orbit' || this.view === 'top')) this.go(this.view, this.fly ? this.fly.d * (1 - this.fly.t) * 1000 : 0); }
    const keep = new Set();
    for (const v in S.vert) { const [p, l] = S.vert[v], k = 'v' + v; keep.add(k); this.put(k, l === 2 ? 'city' : 'settle', p, VERT[v].x, VERT[v].z, FACING); }
    for (const e in S.edge) { const k = 'e' + e, E = EDGE[e]; keep.add(k); this.put(k, 'road', S.edge[e], E.x, E.z, -Math.atan2(VERT[E.b].z - VERT[E.a].z, VERT[E.b].x - VERT[E.a].x)); }
    for (const k in this.have) if (!keep.has(k)) { this.built.remove(this.have[k]); delete this.have[k]; }
    this.moveRobber(S.robber); this.fresh = false;
  }
  put(k, kind, seat, x, z, ry) {
    const color = this.state.players[seat].color, old = this.have[k]; if (old?.userData.kind === kind) return; if (old) this.built.remove(old);
    const g = piece(kind, color), size = kind === 'road' ? 1 : 1.25; g.scale.setScalar(size); g.position.set(x, 0, z); g.rotation.y = ry; this.built.add(g); this.have[k] = g; if (this.fresh || this.calm) return;
    this.run(0.9, (t) => { g.scale.setScalar(size * Math.max(0.01, spring(t))); g.position.y = (1 - out(Math.min(1, t * 1.6))) * 1.3; }); this.pulse(x, z, COLORS[color], kind === 'city' ? 1.1 : 0.7);
  }
  buildMap(S) {
    this.map.clear(); this.built.clear(); this.have = {}; this.tokens = []; this.fresh = true; this.robAt = null; const r = rng(S.hexes.reduce((a, h, i) => (a * 31 + h.t * 13 + h.n + i) | 0, 7));
    const seen = {}, rock = new THREE.InstancedMesh(this.rock, new THREE.MeshStandardMaterial({ color: '#31383d', roughness: 0.92, metalness: 0.15, flatShading: true }), 19), m = new THREE.Matrix4(); rock.receiveShadow = true; rock.visible = !T.sea;
    const frames = new THREE.InstancedMesh(this.frameGeo, new THREE.MeshLambertMaterial(), 19), trims = new THREE.InstancedMesh(this.trimGeo, new THREE.MeshBasicMaterial(), 19), white = new THREE.Color('#ffffff'); frames.receiveShadow = frames.castShadow = true;
    this.tileMesh = S.hexes.map((h, i) => {
      const H = HEX[i], t = new THREE.Mesh(this.top, this.tileMat[h.t]); t.position.set(H.x, -0.045, H.z); if (((seen[h.t] = (seen[h.t] ?? 0) + 1) & 1) === 0) t.scale.x = -1; // pictures stay the right way up; every other one is mirrored
      t.receiveShadow = true; this.map.add(t);
      m.makeRotationY((Math.floor(r() * 6) * Math.PI) / 3).setPosition(H.x, -0.075, H.z); rock.setMatrixAt(i, m);
      m.makeTranslation(H.x, 0, H.z); frames.setMatrixAt(i, m); trims.setMatrixAt(i, m); frames.setColorAt(i, white); trims.setColorAt(i, white);
      if (h.n) { const k = token(h.n); k.position.set(H.x, 0.2, H.z); k.userData.hex = i; this.map.add(k); this.tokens.push(k); }
      return t;
    });
    this.map.add(rock, frames, trims); this.frames = frames; this.trims = trims; this.shade();
    // docks with light bridges to their two corners; where a theme has boats, the sign hangs below the boat
    this.docks = S.docks.map((d) => {
      const E = EDGE[d.e], h = HEX[E.h[0]], n = V(E.x - h.x, 0, E.z - h.z).normalize(), boat = this.art.figures[1], out = boat ? 0.68 : 0.5, g = boat ? figure(boat, 0.66) : dock(d.t); g.position.set(E.x + n.x * out, -0.02, E.z + n.z * out); this.map.add(g);
      const l = dockLabel(d.t); if (boat) l.position.set(g.position.x, 0, g.position.z + 0.2); else l.position.set(E.x + n.x * 0.62, 0.42, E.z + n.z * 0.62); this.map.add(l); g.userData.label = l;
      for (const v of [E.a, E.b]) { const a = g.position, b = VERT[v], dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) - 0.3, k = new THREE.Mesh(new THREE.BoxGeometry(L, 0.012, 0.03), new THREE.MeshBasicMaterial({ color: T.jetty ?? (d.t === 5 ? '#7f8fb8' : T.tint[d.t]), transparent: true, opacity: T.jetty ? 0.9 : 0.45 })); k.position.set(a.x + dx * 0.53, -0.01, a.z + dz * 0.53); k.rotation.y = -Math.atan2(dz, dx); this.map.add(k); }
      return g;
    });
    this.rob = this.art.figures[0] ? figure(this.art.figures[0], 0.98) : singularity(); this.robY = this.rob.userData.still ? 0.03 : 0.62; this.map.add(this.rob);
  }
  moveRobber(h) {
    if (this.robAt === h) return; const a = this.robAt == null ? null : this.rob.position.clone(), b = V(HEX[h].x, this.robY, HEX[h].z); const first = this.robAt == null; this.robAt = h;
    this.shade();
    if (first || this.calm) return void (this.robBase = b);
    this.robBase = b; this.run(1.3, (t) => { this.rob.position.lerpVectors(a, b, ease(t)); this.rob.position.y = this.robY + Math.sin(t * Math.PI) * 1.3; }, () => { for (const k of [1.5, 1]) this.pulse(b.x, b.z, T.glow ?? '#c084fc', k); });
  }
  // Light only the worlds that pay one resource; everything else steps back. null lights them all.
  spot(r) { if (this.lit === r) return; this.lit = r; if (this.frames) this.shade(); }
  shade() {
    const c = new THREE.Color(), white = new THREE.Color('#fff'), lit = this.lit ?? null, k = (t) => (lit == null || t === lit ? 1 : 0.16); this.tileMat.forEach((m, i) => { m.userData.u.dim.value = k(i); });
    this.state.hexes.forEach((h, i) => { this.frames.setColorAt(i, c.set(T.frame[h.t]).multiplyScalar(k(h.t))); this.trims.setColorAt(i, c.set(T.frame[h.t]).lerp(white, lit === h.t ? 1 : 0.55).multiplyScalar(k(h.t))); }); this.frames.instanceColor.needsUpdate = this.trims.instanceColor.needsUpdate = true;
    this.tokens.forEach((o) => o.userData.face.color.setScalar((o.userData.hex === this.robAt ? 0.35 : 0.92) * (k(this.state.hexes[o.userData.hex].t) < 1 ? 0.4 : 1)));
  }
  flashHexes(ids) { ids.forEach((h) => { this.pulse(HEX[h].x, HEX[h].z, T.tint[this.state.hexes[h].t], 1); const k = this.tokens.find((x) => x.userData.hex === h); if (k) { k.userData.pop = true; this.run(0.8, (t) => k.scale.setScalar(1 + Math.sin(t * Math.PI) * 0.35), () => { k.userData.pop = false; }); } }); }
  pulse(x, z, color, size) {
    if (this.calm) return; const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 6, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); m.position.set(x, 0.09, z); this.fx.add(m);
    this.run(0.9, (t) => { m.scale.setScalar(size * (0.3 + out(t) * 0.75)); m.material.opacity = (1 - t) * 0.9; m.position.y = 0.09 + t * 0.25; }, () => { this.fx.remove(m); m.geometry.dispose(); m.material.dispose(); });
  }
  // A Sentinel was played: the singularity swells and sends out rings before it moves.
  charge() {
    if (this.calm || !this.rob) return; const p = this.robBase; [0, 260, 520].forEach((ms) => setTimeout(() => !this.dead && this.pulse(p.x, p.z, T.glow ?? '#c084fc', 1.7), ms)); this.run(1.2, (t) => this.rob.scale.setScalar(1 + Math.sin(t * Math.PI) * 0.7));
  }
  // Twin arcs were played: two bridges of light sweep over the whole board.
  arcs(color) {
    if (this.calm) return; [-1, 1].forEach((s, i) => {
      const path = new THREE.QuadraticBezierCurve3(V(-4.6, 0, s * 1.1), V(0, 5.4, s * 1.1), V(4.6, 0, s * 1.1)), n = 96, g = new THREE.TubeGeometry(path, n, 0.07, 8), m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).lerp(new THREE.Color('#fff'), 0.35), transparent: true, depthWrite: false, toneMapped: false })); this.fx.add(m);
      this.run(1.7 + i * 0.25, (t) => { const head = Math.min(1, t * 1.8), tail = Math.max(0, t * 1.8 - 0.8), a = Math.floor(tail * n) * 48; g.setDrawRange(a, Math.max(0, Math.floor(head * n) * 48 - a)); m.material.opacity = Math.min(1, (1 - t) * 3); }, () => { this.fx.remove(m); g.dispose(); m.material.dispose(); });
    });
  }
  run(d, f, done) { const a = { t: 0, d, f, done }; this.anim.add(a); f(0); return a; }

  // ---------- dice, thrown in front of the camera ----------
  makeDice() { this.dice = new THREE.Group(); this.dice.scale.setScalar(0.2); this.dice.position.set(0, 0, -1.4); this.d = [die(), die()]; this.d.forEach((d) => { d.renderOrder = 21; });
    this.dim = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: '#04050a', transparent: true, opacity: 0, depthTest: false, depthWrite: false })); this.dim.position.z = -2; this.dim.renderOrder = 20; // the board fades back while dice are up
    this.dice.add(this.dim, ...this.d); this.dice.visible = false; this.cam.add(this.dice); }
  roll(vals) {
    if (this.diceRun) this.anim.delete(this.diceRun); this.dice.visible = true; const u = (2 * 7 * Math.tan((this.cam.fov * Math.PI) / 360)) / this.h, size = Math.min(0.82 * (Math.tan((this.cam.fov * Math.PI) / 360) / Math.tan((40 * Math.PI) / 360)), (this.w * u) / 4.6);
    const spin = this.d.map(() => [9 + Math.random() * 6, 8 + Math.random() * 6]), end = this.d.map((_, k) => new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ((k ? -0.7 : 0.7) * size) / 7, 0)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...FACE_ROT[vals[k]]))));
    const q = new THREE.Quaternion(), e = new THREE.Euler();
    this.diceRun = this.run(2.7, (t) => { const s = t * 2.7; this.dim.material.opacity = 0.62 * Math.min(1, s / 0.35, Math.max(0, (2.7 - s) / 0.3)); this.d.forEach((d, k) => {
      const f = this.calm ? 1 : Math.min(1, s / (1 + k * 0.12)), o = out(f), hop = Math.abs(Math.sin(f * 9)) * (1 - f) * 0.9, leave = Math.min(1, Math.max(0, (s - 2.4) / 0.3));
      d.position.set((k ? 0.7 : -0.7) * size + (1 - o) * (k ? 4.2 : 3.4), hop + (1 - o) * -1.6, (1 - o) * 2); d.scale.setScalar(Math.max(0.001, size * (1 - leave))); q.setFromEuler(e.set((1 - o) * spin[k][0], (1 - o) * spin[k][1], (1 - o) * 3)); d.quaternion.copy(q).multiply(end[k]);
    }); }, () => { this.dice.visible = false; });
  }

  // ---------- targets: places the player may choose ----------
  setTargets(t, onPick) {
    const key = t ? t.kind + t.ids.join() + t.color : ''; this.onPick = onPick; if (key === this.tKey) return; this.tKey = key; this.targets = t; this.marks.clear(); this.setGhost(null); this.el.style.cursor = ''; if (!t) return;
    const ring = new THREE.RingGeometry(0.1, 0.145, 32).rotateX(-Math.PI / 2), bar = new THREE.BoxGeometry(0.5, 0.02, 0.075), hex = new THREE.RingGeometry(0.84, 0.93, 6, 1).rotateX(-Math.PI / 2);
    this.tMat = new THREE.MeshBasicMaterial({ color: t.kind === 'hex' ? '#e9d5ff' : t.color ? COLORS[t.color] : '#ffffff', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, depthTest: false });
    this.spots = t.ids.map((id) => { const o = t.kind === 'vert' ? VERT[id] : t.kind === 'edge' ? EDGE[id] : HEX[id], m = new THREE.Mesh(t.kind === 'vert' ? ring : t.kind === 'edge' ? bar : hex, this.tMat); m.position.set(o.x, 0.1, o.z); m.renderOrder = 3; if (t.kind === 'edge') m.rotation.y = -Math.atan2(VERT[o.b].z - VERT[o.a].z, VERT[o.b].x - VERT[o.a].x); this.marks.add(m); return { id, x: o.x, z: o.z, m }; });
  }
  setGhost(id) {
    if (this.gId === id) return; this.gId = id; if (this.gh) { this.marks.remove(this.gh); this.gh = null; } this.spots?.forEach((s) => s.m.scale.setScalar(s.id === id ? 1.35 : 1)); const t = this.targets; if (id == null || !t || t.kind === 'hex') return;
    const s = this.spots.find((x) => x.id === id); this.gh = ghost(t.piece, t.color); if (t.kind === 'vert') this.gh.scale.setScalar(1.25); this.gh.position.set(s.x, 0.01, s.z); this.gh.rotation.y = t.kind === 'edge' ? s.m.rotation.y : FACING; this.marks.add(this.gh);
  }
  near(ev, max) {
    if (!this.targets) return null; const b = this.el.getBoundingClientRect(), x = ev.clientX - b.left, y = ev.clientY - b.top; let best = null, d = this.targets.kind === 'hex' ? Math.max(max, 60) : max;
    for (const s of this.spots) { const p = this.project(s.x, 0.08, s.z), k = Math.hypot(p.x - x, p.y - y); if (p.ok && k < d) { d = k; best = s.id; } } return best;
  }
  input() {
    const c = this.r.domElement; let down = null; const f = {
      pointerdown: (e) => { down = { x: e.clientX, y: e.clientY, multi: down && !e.isPrimary }; this.cursor(this.gId != null, true); },
      pointermove: (e) => { if (e.pointerType === 'touch' || !this.targets || e.buttons) return; const id = this.near(e, 46); this.setGhost(id); this.cursor(id != null); },
      pointercancel: () => { down = null; this.cursor(); },
      pointerup: (e) => { const d = down; down = null; this.cursor(); if (!d || d.multi || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) return; const id = this.near(e, e.pointerType === 'touch' ? 44 : 46); if (id == null) return; this.setGhost(id); this.onPick?.(id, e.pointerType === 'touch'); },
    }; for (const k in f) c.addEventListener(k, f[k]); this.unbind = () => { for (const k in f) c.removeEventListener(k, f[k]); };
  }
  // Helper suggestions float above the board.
  setHints(m) {
    const key = JSON.stringify(m ?? 0); if (key === this.hKey) return; this.hKey = key; this.hints.clear(); if (!m) return;
    const add = (o, i, y = 0.62) => { const g = new THREE.Group(), c = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.22, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: i ? '#cbd5e1' : '#ffe27a', depthTest: false, transparent: true, opacity: i ? 0.8 : 1 })); c.renderOrder = 5; g.add(c); g.position.set(o.x, y, o.z); g.scale.setScalar(i ? 0.75 : 1.4); g.userData.y = y; this.hints.add(g); };
    m.vert?.forEach((v, i) => add(VERT[v], i, this.state.vert[v] ? 0.95 : 0.5)); m.edge?.forEach((e, i) => add(EDGE[e], i, 0.4)); m.hex?.forEach((h, i) => add(HEX[h], i, 0.75));
  }

  frame() {
    const dt = Math.min(0.05, (this.clock.update(), this.clock.getDelta())), t = (this.t = (this.t ?? 0) + dt);
    for (const a of this.anim) { a.t += dt / a.d; a.f(Math.min(1, a.t)); if (a.t >= 1) { this.anim.delete(a); a.done?.(); } }
    if (this.fly) { const f = this.fly; f.t = Math.min(1, f.t + dt / f.d); const k = ease(f.t), s = new THREE.Spherical(f.a.radius + (f.b.radius - f.a.radius) * k, f.a.phi + (f.b.phi - f.a.phi) * k, f.a.theta + (f.b.theta - f.a.theta) * k); this.ctl.target.lerpVectors(f.ta, f.tb, k); this.cam.position.setFromSpherical(s).add(this.ctl.target); this.cam.fov = f.fa + (f.fb - f.fa) * k; this.cam.updateProjectionMatrix(); this.cam.lookAt(this.ctl.target); if (f.t >= 1) this.fly = null; } else {
      if (this.view === 'cinema' && !this.free && !this.calm) { const p = this.pose('cinema'), R = p.p.length() * (0.86 + 0.1 * Math.sin(t * 0.11)), a = (this.ca = (this.ca ?? this.ctl.getAzimuthalAngle()) + dt * 0.07), ph = 1.02 + 0.3 * Math.sin(t * 0.09); this.cam.position.setFromSphericalCoords(R, ph, a); this.ctl.target.set(0, 0, 0); } else this.ca = null;
      this.ctl.update();
    }
    const c = this.cam.position, look = V(0, 0, 0);
    const ppu = this.h / 2 / (Math.tan((this.cam.fov * Math.PI) / 360) * c.distanceTo(this.ctl.target)), big = Math.min(1.4, Math.max(1, 32 / (0.53 * ppu))); // numbers stay readable when the board is small on screen
    for (const k of this.tokens) { look.copy(c).sub(k.position); const flat = Math.hypot(look.x, look.z), el = Math.atan2(look.y, flat), tilt = Math.max(0.5, Math.min(1.57, el * 0.85 + 0.35)); const az = this.ctl.getAzimuthalAngle(); k.rotation.set(0, 0, 0); k.rotation.order = 'YXZ'; k.rotation.y = az; k.rotation.x = -tilt; const z = Math.min(big, 0.25 + look.length() * 0.19); k.position.y = 0.075 + Math.cos(tilt) * 0.24 * z; const H = HEX[k.userData.hex], low = 0.15 * Math.sin(tilt); k.position.x = H.x + Math.sin(az) * low; k.position.z = H.z + Math.cos(az) * low; /* a little toward the viewer, so the picture shows above it */ if (!k.userData.pop) k.scale.setScalar(z); }
    this.space.tick(this.calm ? 0 : t);
    if (this.rob) { const u = this.rob.userData; if (u.disc) { u.disc.uniforms.t.value = t; u.d.rotation.z = t * 0.2; u.rim.lookAt(c); } if (this.robBase && ![...this.anim].some((a) => a.d === 1.3)) this.rob.position.copy(this.robBase).setY(this.robY + (u.still ? 0 : Math.sin(t * 1.4) * 0.03)); }
    this.docks?.forEach((d, i) => { d.rotation.y = t * 0.25 + i; const l = d.userData.label, k = Math.min(1, Math.max(0, l.position.distanceTo(c) - 1.8)); l.material.opacity = k; l.visible = k > 0; }); // signs fade out of the way when the camera is right behind them
    if (this.tMat) { this.tMat.opacity = 0.6 + 0.35 * Math.sin(t * 4); }
    this.hints.children.forEach((g, i) => { g.position.y = g.userData.y + Math.sin(t * 3.2 + i) * 0.05; g.rotation.y = t * 1.5; });
    const now = performance.now(); this.govern(now - (this.last ?? now)); this.last = now;
    this.comp.render(dt);
  }
}
