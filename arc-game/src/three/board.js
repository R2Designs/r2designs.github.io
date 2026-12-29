// The live 3D board: builds a game's map, animates changes, handles cameras and picking.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { HEX, VERT, EDGE } from '../shared/engine.js';
import { Space } from './space.js';
import { loadArt, tileTop, rockBase, PROPS, scatter, rng, piece, ghost, singularity, token, dock, dockLabel, die, FACE_ROT, COLORS, TINT, WASH } from './models.js';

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
    this.dpr = Math.min(devicePixelRatio, lite ? 1.75 : 2); r.setPixelRatio(this.dpr); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    el.appendChild(r.domElement);
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(40, 1, 0.05, 400); this.cam.position.set(0, 9, 12); this.scene.add(this.cam);
    this.space = new Space(r, this.scene, lite);
    this.ctl = new OrbitControls(this.cam, r.domElement); Object.assign(this.ctl, { enableDamping: true, dampingFactor: 0.07, minDistance: 1.6, maxDistance: 34, maxPolarAngle: 1.52, rotateSpeed: 0.7, zoomSpeed: 0.8 });
    this.ctl.addEventListener('start', () => { this.fly = null; if (this.view === 'cinema') this.free = true; });
    this.comp = new EffectComposer(r, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
    this.comp.addPass(new RenderPass(this.scene, this.cam)); this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.55, 0.86); this.comp.addPass(this.bloom); this.comp.addPass(new OutputPass());
    this.map = new THREE.Group(); this.built = new THREE.Group(); this.marks = new THREE.Group(); this.hints = new THREE.Group(); this.fx = new THREE.Group(); this.scene.add(this.map, this.built, this.marks, this.hints, this.fx);
    this.inset = { l: 0, r: 0, t: 0, b: 0 }; this.anim = new Set(); this.have = {}; this.targets = null; this.tokens = []; this.view = 'orbit'; this.world = -1; this.slow = 0;
    this.makeDice(); this.input();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el); this.resize();
    this.clock = new THREE.Timer(); r.setAnimationLoop(() => this.frame());
  }
  async load(tick) { await Promise.all([document.fonts.load('900 100px "Archivo Variable"').catch(() => {}), (async () => { this.art = await loadArt(this.r, tick); })()]); this.tops = this.art.heights.map((h, i) => tileTop(i, h, this.lite ? 18 : 26)); this.rock = rockBase(); }
  dispose() { this.dead = true; this.r.setAnimationLoop(null); this.ro.disconnect(); this.ctl.dispose(); this.unbind(); this.comp.dispose(); this.r.dispose(); this.r.domElement.remove(); }

  resize() {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1; this.w = w; this.h = h; this.r.setSize(w, h); this.comp.setPixelRatio(this.dpr); this.comp.setSize(w, h); this.space.starMat.uniforms.dpr.value = this.dpr;
    this.cam.aspect = w / h; this.offset(); if (!this.fly && !this.free) this.go(this.view, 0);
  }
  offset() { const i = this.inset; this.cam.setViewOffset(this.w, this.h, (i.r - i.l) / 2, (i.b - i.t) / 2, this.w, this.h); this.cam.updateProjectionMatrix(); }
  setInset(i) { const o = this.inset; if (o.l === i.l && o.r === i.r && o.t === i.t && o.b === i.b) return; this.inset = i; this.offset(); if (!this.free) this.go(this.view, 700); }
  setWorld(i) { if (i !== this.world) { this.world = i; this.space.set(i); } }

  // ---------- cameras ----------
  pose(id) {
    const i = this.inset, w = Math.max(120, this.w - i.l - i.r), h = Math.max(120, this.h - i.t - i.b);
    const need = (fov, hw, hh) => { const f = Math.tan((fov * Math.PI) / 360) / (this.h / 2); return Math.max(hw / (f * (w / 2)), hh / (f * (h / 2))); };
    if (id === 'top') { const d = need(34, 5.1, 5.1); return { p: V(0, d, 0.02), t: V(0, 0, 0), fov: 34 }; }
    if (id === 'side') { const d = need(34, 5.4, 1.6); return { p: V(0, d * 0.2, d * 0.98), t: V(0, 0.2, 0), fov: 34 }; }
    if (id === 'surface') {
      const S = this.state, v = S && Object.keys(S.vert).filter((k) => S.vert[k][0] === S.me).sort((a, b) => S.vert[b][1] - S.vert[a][1])[0], a = v != null ? V(VERT[v].x, 0, VERT[v].z) : V(0, 0, 3.4);
      const o = a.clone().setY(0); if (o.length() < 0.8) o.set(0.3, 0, 1); o.normalize(); const side = V(-o.z, 0, o.x);
      return { p: a.clone().addScaledVector(o, 1.7).addScaledVector(side, 0.75).setY(1.0), t: a.clone().addScaledVector(o, -1.2).setY(0.2), fov: 56 };
    }
    const d = need(38, 4.9, 4.1); return { p: V(0, d * 0.72, d * 0.72), t: V(0, 0, 0.12), fov: 38 };
  }
  go(id, ms = 1400) {
    this.view = id; this.free = false; const p = this.pose(id === 'cinema' ? 'orbit' : id);
    if (!ms || this.calm) { this.cam.position.copy(p.p); this.ctl.target.copy(p.t); this.cam.fov = p.fov; this.cam.updateProjectionMatrix(); this.fly = null; this.ctl.update(); return; }
    const s = (c, t) => new THREE.Spherical().setFromVector3(c.clone().sub(t)); const a = s(this.cam.position, this.ctl.target), b = s(p.p, p.t); b.theta = a.theta + (((b.theta - a.theta + Math.PI) % 6.2832) + 6.2832) % 6.2832 - Math.PI;
    this.fly = { a, b, ta: this.ctl.target.clone(), tb: p.t, fa: this.cam.fov, fb: p.fov, t: 0, d: ms / 1000 };
  }
  project(x, y, z) { const v = V(x, y, z).project(this.cam); return { x: ((v.x + 1) / 2) * this.w, y: ((1 - v.y) / 2) * this.h, ok: v.z < 1 }; }
  hexPoint(h) { return this.project(HEX[h].x, 0.3, HEX[h].z); }

  // ---------- board ----------
  setState(S) {
    const id = JSON.stringify(S.hexes) + JSON.stringify(S.docks); this.state = S;
    if (id !== this.id) { this.id = id; this.buildMap(S); }
    const keep = new Set();
    for (const v in S.vert) { const [p, l] = S.vert[v], k = 'v' + v; keep.add(k); this.put(k, l === 2 ? 'city' : 'settle', p, VERT[v].x, VERT[v].z, (+v * 1.047) % 6.28); }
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
    const spots = PROPS.map(() => []), rock = new THREE.InstancedMesh(this.rock, new THREE.MeshStandardMaterial({ color: '#31383d', roughness: 0.92, metalness: 0.15, flatShading: true }), 19), m = new THREE.Matrix4(); rock.receiveShadow = true;
    this.tileMat ??= this.art.tiles.map((map, i) => new THREE.MeshStandardMaterial({ map, color: WASH[i], roughness: 0.82, metalness: 0.05, emissive: WASH[i], emissiveMap: map, emissiveIntensity: 0.16 }));
    this.tileMesh = S.hexes.map((h, i) => {
      const H = HEX[i], turn = (Math.floor(r() * 6) * Math.PI) / 3, t = new THREE.Mesh(this.tops[h.t], this.tileMat[h.t]); t.position.set(H.x, 0, H.z); t.rotation.y = turn; t.receiveShadow = true; this.map.add(t);
      m.makeRotationY((Math.floor(r() * 6) * Math.PI) / 3).setPosition(H.x, -0.004, H.z); rock.setMatrixAt(i, m);
      const c = Math.cos(-turn), s = Math.sin(-turn);
      for (const o of scatter(h.t, r)) spots[h.t].push({ ...o, x: H.x + o.x * c - o.z * s, z: H.z + o.x * s + o.z * c, y: 0.015 });
      if (h.n) { const k = token(h.n); k.position.set(H.x, 0.2, H.z); k.userData.hex = i; this.map.add(k); this.tokens.push(k); }
      return t;
    });
    this.map.add(rock);
    const q = new THREE.Quaternion(), e = new THREE.Euler(), sc = V(1, 1, 1), p = V(0, 0, 0);
    PROPS.forEach((P, t) => P.parts.forEach(([g, mat]) => {
      const im = new THREE.InstancedMesh((P.geo ??= new Map()).get(g) ?? (P.geo.set(g, g()), P.geo.get(g)), mat, spots[t].length);
      spots[t].forEach((o, i) => { m.compose(p.set(o.x, o.y, o.z), q.setFromEuler(e.set(o.lx, o.ry, o.lz)), sc.setScalar(o.s)); im.setMatrixAt(i, m); }); im.castShadow = !(this.lite && t === 3); im.receiveShadow = true; this.map.add(im);
    }));
    // glowing seams between worlds
    const seam = new THREE.InstancedMesh(new THREE.BoxGeometry(0.97, 0.012, 0.022), new THREE.MeshBasicMaterial({ color: new THREE.Color('#5fb8ff').multiplyScalar(0.75) }), EDGE.length);
    EDGE.forEach((E, i) => { m.makeRotationY(-Math.atan2(VERT[E.b].z - VERT[E.a].z, VERT[E.b].x - VERT[E.a].x)).setPosition(E.x, -0.035, E.z); seam.setMatrixAt(i, m); }); this.map.add(seam);
    // docks with light bridges to their two corners
    this.docks = S.docks.map((d) => {
      const E = EDGE[d.e], h = HEX[E.h[0]], n = V(E.x - h.x, 0, E.z - h.z).normalize(), g = dock(d.t); g.position.set(E.x + n.x * 0.62, -0.02, E.z + n.z * 0.62); this.map.add(g);
      const l = dockLabel(d.t, d.t < 5 ? this.art.icons[d.t] : null); l.position.set(E.x + n.x * 0.78, 0.42, E.z + n.z * 0.78); this.map.add(l);
      for (const v of [E.a, E.b]) { const a = g.position, b = VERT[v], dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) - 0.3, k = new THREE.Mesh(new THREE.BoxGeometry(L, 0.012, 0.03), new THREE.MeshBasicMaterial({ color: d.t === 5 ? '#7f8fb8' : TINT[d.t], transparent: true, opacity: 0.7 })); k.position.set(a.x + dx * 0.53, -0.01, a.z + dz * 0.53); k.rotation.y = -Math.atan2(dz, dx); this.map.add(k); }
      return g;
    });
    // trade ships circling the board
    this.ships = Array.from({ length: 3 }, (_, i) => { const s = new THREE.Group(), b = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.2, 5).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#aab2c8', metalness: 0.7, roughness: 0.35, flatShading: true })), f = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.5, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.34), new THREE.MeshBasicMaterial({ color: COLORS[(i + 1) % 4], transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })); s.add(b, f); s.userData = { a: i * 2.1, r: 6 + i * 0.75, y: 0.7 + i * 0.45, v: (0.1 + i * 0.03) * (i % 2 ? -1 : 1) }; this.map.add(s); return s; });
    this.rob = singularity(); this.map.add(this.rob);
  }
  moveRobber(h) {
    if (this.robAt === h) return; const a = this.robAt == null ? null : this.rob.position.clone(), b = V(HEX[h].x, 0.62, HEX[h].z); const first = this.robAt == null; this.robAt = h;
    this.tokens.forEach((k) => k.userData.face.color.setScalar(k.userData.hex === h ? 0.35 : 0.92));
    if (first || this.calm) return void (this.robBase = b);
    this.robBase = b; this.run(1.3, (t) => { this.rob.position.lerpVectors(a, b, ease(t)); this.rob.position.y = 0.62 + Math.sin(t * Math.PI) * 1.3; });
  }
  flashHexes(ids) { ids.forEach((h) => { this.pulse(HEX[h].x, HEX[h].z, TINT[this.state.hexes[h].t], 1); const k = this.tokens.find((x) => x.userData.hex === h); if (k) { k.userData.pop = true; this.run(0.8, (t) => k.scale.setScalar(1 + Math.sin(t * Math.PI) * 0.35), () => { k.userData.pop = false; }); } }); }
  pulse(x, z, color, size) {
    if (this.calm) return; const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 6, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); m.position.set(x, 0.09, z); this.fx.add(m);
    this.run(0.9, (t) => { m.scale.setScalar(size * (0.3 + out(t) * 0.75)); m.material.opacity = (1 - t) * 0.9; m.position.y = 0.09 + t * 0.25; }, () => { this.fx.remove(m); m.geometry.dispose(); m.material.dispose(); });
  }
  run(d, f, done) { const a = { t: 0, d, f, done }; this.anim.add(a); f(0); return a; }

  // ---------- dice, thrown in front of the camera ----------
  makeDice() { this.dice = new THREE.Group(); this.dice.position.set(0, 0, -7); this.d = [die('#7fd8ff'), die('#c4a6ff')]; this.dice.add(...this.d); this.dice.visible = false; this.cam.add(this.dice); }
  roll(vals) {
    if (this.diceRun) this.anim.delete(this.diceRun); this.dice.visible = true; const u = (2 * 7 * Math.tan((this.cam.fov * Math.PI) / 360)) / this.h, size = Math.min(0.44, (this.w * u) / 7) * (this.cam.fov / 40);
    this.dice.position.set(0, 0, -7);
    const spin = this.d.map(() => [9 + Math.random() * 6, 8 + Math.random() * 6]), end = this.d.map((_, k) => new THREE.Quaternion().setFromEuler(new THREE.Euler(0.32, k ? -0.3 : 0.26, k ? -0.12 : 0.16)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...FACE_ROT[vals[k]]))));
    const q = new THREE.Quaternion(), e = new THREE.Euler();
    this.diceRun = this.run(this.calm ? 1.2 : 2.3, (t) => { const s = t * 2.3; this.d.forEach((d, k) => {
      const f = this.calm ? 1 : Math.min(1, s / (1 + k * 0.12)), o = out(f), hop = Math.abs(Math.sin(f * 9)) * (1 - f) * 0.9, leave = Math.max(0, (s - 2) / 0.3);
      d.position.set((k ? 0.85 : -0.85) * size * 1.15 + (1 - o) * (k ? 4.2 : 3.4), hop + (1 - o) * -1.6, (1 - o) * 2); d.scale.setScalar(size * (1 - leave)); q.setFromEuler(e.set((1 - o) * spin[k][0], (1 - o) * spin[k][1], (1 - o) * 3)); d.quaternion.copy(q).multiply(end[k]);
    }); }, () => { this.dice.visible = false; });
  }

  // ---------- targets: places the player may choose ----------
  setTargets(t, onPick) {
    const key = t ? t.kind + t.ids.join() + t.color : ''; this.onPick = onPick; if (key === this.tKey) return; this.tKey = key; this.targets = t; this.marks.clear(); this.setGhost(null); this.el.style.cursor = ''; if (!t) return;
    const ring = new THREE.RingGeometry(0.1, 0.145, 32).rotateX(-Math.PI / 2), bar = new THREE.BoxGeometry(0.5, 0.02, 0.075), hex = new THREE.RingGeometry(0.84, 0.93, 6, 1).rotateX(-Math.PI / 2);
    this.tMat = new THREE.MeshBasicMaterial({ color: t.kind === 'hex' ? '#e9d5ff' : COLORS[t.color], transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, depthTest: false });
    this.spots = t.ids.map((id) => { const o = t.kind === 'vert' ? VERT[id] : t.kind === 'edge' ? EDGE[id] : HEX[id], m = new THREE.Mesh(t.kind === 'vert' ? ring : t.kind === 'edge' ? bar : hex, this.tMat); m.position.set(o.x, 0.1, o.z); m.renderOrder = 3; if (t.kind === 'edge') m.rotation.y = -Math.atan2(VERT[o.b].z - VERT[o.a].z, VERT[o.b].x - VERT[o.a].x); this.marks.add(m); return { id, x: o.x, z: o.z, m }; });
  }
  setGhost(id) {
    if (this.gId === id) return; this.gId = id; if (this.gh) { this.marks.remove(this.gh); this.gh = null; } this.spots?.forEach((s) => s.m.scale.setScalar(s.id === id ? 1.35 : 1)); const t = this.targets; if (id == null || !t || t.kind === 'hex') return;
    const s = this.spots.find((x) => x.id === id); this.gh = ghost(t.piece, t.color); if (t.kind === 'vert') this.gh.scale.setScalar(1.25); this.gh.position.set(s.x, 0.01, s.z); this.gh.rotation.y = t.kind === 'edge' ? s.m.rotation.y : (id * 1.047) % 6.28; this.marks.add(this.gh);
  }
  near(ev, max) {
    if (!this.targets) return null; const b = this.el.getBoundingClientRect(), x = ev.clientX - b.left, y = ev.clientY - b.top; let best = null, d = this.targets.kind === 'hex' ? Math.max(max, 60) : max;
    for (const s of this.spots) { const p = this.project(s.x, 0.08, s.z), k = Math.hypot(p.x - x, p.y - y); if (p.ok && k < d) { d = k; best = s.id; } } return best;
  }
  input() {
    const c = this.r.domElement; let down = null; const f = {
      pointerdown: (e) => { down = { x: e.clientX, y: e.clientY, multi: down && !e.isPrimary }; },
      pointermove: (e) => { if (e.pointerType === 'touch' || !this.targets || e.buttons) return; const id = this.near(e, 46); this.setGhost(id); this.el.style.cursor = id == null ? '' : 'pointer'; },
      pointerup: (e) => { const d = down; down = null; if (!d || d.multi || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) return; const id = this.near(e, e.pointerType === 'touch' ? 44 : 46); if (id == null) return; this.setGhost(id); this.onPick?.(id, e.pointerType === 'touch'); },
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
      if (this.view === 'cinema' && !this.free && !this.calm) { const p = this.pose('orbit'), R = p.p.length() * (0.86 + 0.1 * Math.sin(t * 0.11)), a = (this.ca = (this.ca ?? this.ctl.getAzimuthalAngle()) + dt * 0.07), ph = 1.02 + 0.3 * Math.sin(t * 0.09); this.cam.position.setFromSphericalCoords(R, ph, a); this.ctl.target.set(0, 0, 0); } else this.ca = null;
      this.ctl.update();
    }
    this.space.tick(t, dt);
    const c = this.cam.position, look = V(0, 0, 0);
    for (const k of this.tokens) { look.copy(c).sub(k.position); const flat = Math.hypot(look.x, look.z), el = Math.atan2(look.y, flat), tilt = Math.max(0.5, Math.min(1.57, el * 0.85 + 0.35)); const az = this.ctl.getAzimuthalAngle(); k.rotation.set(0, 0, 0); k.rotation.order = 'YXZ'; k.rotation.y = az; k.rotation.x = -tilt; const z = Math.min(1, 0.25 + look.length() * 0.19); k.position.y = 0.075 + Math.cos(tilt) * 0.24 * z; if (!k.userData.pop) k.scale.setScalar(z); }
    if (this.rob) { const u = this.rob.userData; u.disc.uniforms.t.value = t; u.d.rotation.z = t * 0.2; u.rim.lookAt(c); if (this.robBase && ![...this.anim].some((a) => a.d === 1.3)) this.rob.position.copy(this.robBase).setY(0.62 + Math.sin(t * 1.4) * 0.03); }
    this.ships?.forEach((s) => { const u = s.userData; u.a += u.v * dt; s.position.set(Math.cos(u.a) * u.r, u.y + Math.sin(t * 0.6 + u.r) * 0.12, Math.sin(u.a) * u.r); s.rotation.y = -u.a + (u.v > 0 ? 0 : Math.PI); });
    this.docks?.forEach((d, i) => { d.rotation.y = t * 0.25 + i; });
    for (const k in this.have) { const r = this.have[k].userData.ring; if (r) r.rotation.z = t * 0.5; }
    if (this.tMat) { this.tMat.opacity = 0.6 + 0.35 * Math.sin(t * 4); }
    this.hints.children.forEach((g, i) => { g.position.y = g.userData.y + Math.sin(t * 3.2 + i) * 0.05; g.rotation.y = t * 1.5; });
    // drop quality if this device struggles
    if (dt > 0.03) this.slow++; else if (this.slow > 0) this.slow -= 0.5; if (this.slow > 90 && this.dpr > 1 && !document.hidden) { this.slow = 0; this.dpr = Math.max(1, this.dpr - 0.35); this.r.setPixelRatio(this.dpr); this.comp.setPixelRatio(this.dpr); }
    this.comp.render(dt);
  }
}
