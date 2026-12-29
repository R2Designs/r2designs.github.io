// Procedural models: tiles with relief and props, outposts, citadels, arcs, docks, singularity, dice.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const COLORS = ['#67E8F9', '#A78BFA', '#F5C76B', '#FF817D'];
export const TILE = ['forest', 'brick', 'rhino', 'steel', 'meteor', 'void'];
// Rhino plains are cooled and brick is warmed so the two orange tiles read apart from above.
export const WASH = ['#ffffff', '#ffe9dc', '#8fb3a6', '#ffffff', '#ffffff', '#ffffff'];
export const TINT = ['#4cc47a', '#f0703a', '#e3bd7e', '#9db8d6', '#3fcfc4', '#8d959e'];
const art = (p) => import.meta.env.BASE_URL + 'art/' + p;
const S3 = Math.sqrt(3);

export function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const at = (g, x, y, z, rx = 0, ry = 0, rz = 0) => { g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1))); return g; };
const merge = (l) => mergeGeometries(l.map((g) => { const n = g.index ? g.toNonIndexed() : g; for (const k in n.attributes) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k); return n; }));
const cyl = (a, b, h, n = 6) => new THREE.CylinderGeometry(a, b, h, n);

// ---------- art ----------
const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Could not load ' + src)); i.src = src; });
export async function loadArt(renderer, tick) {
  const all = [...TILE.map((n) => 'tiles/tile-' + n), ...TILE.slice(0, 5).map((n) => 'cards/card-' + n)]; let n = 0;
  const im = await Promise.all(all.map((p) => load(art(p + '.webp')).then((i) => (tick?.(++n / all.length), i))));
  const tiles = im.slice(0, 6).map((i) => { const t = new THREE.Texture(i); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true; return t; });
  return { tiles, heights: im.slice(0, 6).map(heightMap), icons: im.slice(6) };
}
function heightMap(img) {
  const n = 96, c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d', { willReadFrequently: true });
  x.filter = 'blur(1.4px)'; x.drawImage(img, 0, 0, n, n); const d = x.getImageData(0, 0, n, n).data;
  return (u, v) => { const i = (Math.min(n - 1, Math.max(0, ((1 - v) * n) | 0)) * n + Math.min(n - 1, Math.max(0, (u * n) | 0))) * 4; return (d[i] * 0.3 + d[i + 1] * 0.5 + d[i + 2] * 0.2) / 255; };
}

// ---------- tiles ----------
const RELIEF = [0.13, 0.17, 0.09, 0.1, 0.2, 0.07];
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const TOP_R = 0.965;
// Art hexagon inside the 1254px image: 1077 wide, 935 tall, centred.
const uvOf = (x, z) => [0.4996 + (x / 2) * 0.853, 0.4998 - (z / S3) * 0.742];
export function tileTop(type, height, N = 26) {
  const p = [], uv = [], ix = [], key = {};
  const vert = (x, z) => {
    const k = x.toFixed(4) + ',' + z.toFixed(4); if (k in key) return key[k];
    let e = 9; for (let i = 0; i < 6; i++) { const a = ((i + 0.5) * Math.PI) / 3; e = Math.min(e, S3 / 2 - x * Math.cos(a) - z * Math.sin(a)); }
    const [u, v] = uvOf(x, z), r = Math.hypot(x, z), m = smooth(0.06, 0.2, e) * smooth(0.27, 0.42, r);
    p.push(x * TOP_R, height(u, v) * RELIEF[type] * m * 1.5, z * TOP_R); uv.push(u, v); return (key[k] = p.length / 3 - 1);
  };
  for (let s = 0; s < 6; s++) {
    const a = (s * Math.PI) / 3, b = ((s + 1) * Math.PI) / 3, g = (i, j) => vert((Math.cos(a) * i + Math.cos(b) * j) / N, (Math.sin(a) * i + Math.sin(b) * j) / N);
    for (let i = 0; i < N; i++) for (let j = 0; i + j < N; j++) { ix.push(g(i, j), g(i, j + 1), g(i + 1, j)); if (i + j < N - 1) ix.push(g(i + 1, j), g(i, j + 1), g(i + 1, j + 1)); }
  }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); o.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); o.setIndex(ix); o.computeVertexNormals(); return o;
}
export function rockBase() {
  const g = new THREE.CylinderGeometry(0.985, 0.3, 0.95, 18, 5, false, Math.PI / 6 * 3), p = g.attributes.position, r = rng(4);
  const hexR = (a) => { const s = Math.PI / 3, k = ((a % s) + s) % s; return (S3 / 2) / Math.cos(k - s / 2); };
  const jit = {};
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), rad = Math.hypot(x, z); if (rad < 0.001) { if (y < 0) p.setY(i, y - 0.25); continue; }
    const a = Math.atan2(z, x), t = (0.475 - y) / 0.95, k = Math.round(a * 20) % 126 + '|' + y.toFixed(2), j = (jit[k] ??= r()); // same jitter at the seam
    const R = hexR(a) * (t < 0.01 ? 0.985 : t < 0.25 ? 0.985 - t * 0.12 : (0.9 - Math.pow(t, 1.5) * 0.62) * (0.84 + j * 0.3));
    p.setXYZ(i, Math.cos(a) * R, t > 0.25 ? y - j * 0.14 : y, Math.sin(a) * R);
  }
  g.translate(0, -0.475, 0); g.computeVertexNormals(); return g;
}

const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.05, ...o });
const box = (w, h, d, x = 0, y = 0, z = 0, ry = 0) => at(new THREE.BoxGeometry(w, h, d), x, y, z, 0, ry);
const ball = (x, y, z, a, b, c, n = 1) => at(new THREE.IcosahedronGeometry(1, n).scale(a, b, c), x, y, z);
const beam = (x, y, z) => [box(0.17, 0.008, 0.042, x, y, z), box(0.17, 0.03, 0.01, x, y + 0.018, z), box(0.17, 0.008, 0.042, x, y + 0.036, z)];
export const PROPS = [
  // umbrella trees
  { n: 13, parts: [[() => merge([at(cyl(0.009, 0.022, 0.15, 5), 0, 0.075, 0, 0, 0, 0.12), at(cyl(0.005, 0.009, 0.08, 5), 0.025, 0.12, 0, 0, 0, -0.7)]), std({ color: '#5b3d2a', flatShading: true })], [() => merge([at(new THREE.ConeGeometry(0.1, 0.042, 8), -0.01, 0.165, 0), at(new THREE.ConeGeometry(0.066, 0.034, 7), 0.05, 0.15, 0.012), at(new THREE.ConeGeometry(0.056, 0.032, 7), -0.012, 0.2, 0.006)]), std({ color: '#22824f', emissive: '#0c4a33', emissiveIntensity: 0.35, flatShading: true })]], s: [0.7, 1.4] },
  // stacks of bricks
  { n: 7, gap: 0.17, parts: [[() => merge([box(0.075, 0.034, 0.038, -0.041, 0.017, -0.022), box(0.075, 0.034, 0.038, 0.041, 0.017, -0.022), box(0.075, 0.034, 0.038, -0.041, 0.017, 0.022), box(0.075, 0.034, 0.038, 0.041, 0.017, 0.022), box(0.075, 0.034, 0.038, 0.002, 0.052, 0.004, 0.25)]), std({ color: '#c9562c', emissive: '#7a2408', emissiveIntensity: 0.25 })], [() => merge([ball(0.1, 0.012, 0.055, 0.03, 0.02, 0.026, 0), ball(-0.1, 0.01, -0.05, 0.022, 0.016, 0.02, 0)]), std({ color: '#7d3a22', flatShading: true })]], s: [0.75, 1.15] },
  // a small herd
  { n: 3, gap: 0.42, edge: 0.27, lean: 0, parts: [
    [() => merge([ball(-0.012, 0.082, 0, 0.088, 0.05, 0.05, 2), ball(0.05, 0.096, 0, 0.05, 0.048, 0.046, 2), ball(0.115, 0.07, 0, 0.05, 0.03, 0.029, 2), ...[[0.05, 0.028], [0.05, -0.028], [-0.058, 0.028], [-0.058, -0.028]].map(([x, z]) => at(cyl(0.017, 0.019, 0.06, 7), x, 0.03, z)), at(cyl(0.003, 0.005, 0.05, 4), -0.102, 0.075, 0, 0, 0, -0.5)]), std({ color: '#55757b', emissive: '#1c3338', emissiveIntensity: 0.5, flatShading: true })],
    [() => merge([at(new THREE.ConeGeometry(0.011, 0.066, 7), 0.146, 0.106, 0, 0, 0, -0.35), at(new THREE.ConeGeometry(0.008, 0.032, 6), 0.116, 0.106, 0, 0, 0, -0.15)]), std({ color: '#ecd0a0', emissive: '#6b4a1c', emissiveIntensity: 0.3 })],
    [() => merge([at(new THREE.ConeGeometry(0.068, 0.05, 11, 1, true), 0.07, 0.1, 0, 0, 0, -1.25), at(new THREE.ConeGeometry(0.045, 0.03, 9, 1, true), 0.05, 0.11, 0, 0, 0, -1.1)]), std({ color: '#cf5f30', emissive: '#7a2408', emissiveIntensity: 0.35, flatShading: true, side: THREE.DoubleSide })]], s: [1.65, 2] },
  // beams and coils
  { n: 7, gap: 0.21, lean: 0, parts: [[() => merge([...beam(0, 0.004, -0.026), ...beam(0, 0.004, 0.026), ...beam(0.012, 0.05, 0), at(new THREE.TorusGeometry(0.026, 0.015, 8, 18), 0.03, 0.022, 0.09, Math.PI / 2)]), std({ color: '#a9bccd', metalness: 0.75, roughness: 0.32, emissive: '#25384a', emissiveIntensity: 0.35 })], [() => merge([box(0.012, 0.052, 0.1, -0.05, 0.026, 0), box(0.012, 0.052, 0.1, 0.05, 0.026, 0)]), std({ color: '#c87a3f', metalness: 0.6, roughness: 0.4 })]], s: [0.75, 1.15] },
  // fallen meteors with bright seams
  { n: 10, gap: 0.13, lean: 0.5, parts: [[() => merge([at(new THREE.DodecahedronGeometry(0.07).scale(1.2, 0.9, 1), 0, 0.042, 0, 0.4, 0.3), at(new THREE.DodecahedronGeometry(0.03), 0.085, 0.014, 0.03, 0.2), at(new THREE.DodecahedronGeometry(0.02), -0.075, 0.01, -0.045)]), std({ color: '#7b8791', flatShading: true, roughness: 0.6, metalness: 0.25 })], [() => merge([at(new THREE.OctahedronGeometry(0.018), 0.05, 0.086, 0.03), at(new THREE.OctahedronGeometry(0.013), -0.045, 0.07, 0.052), at(new THREE.OctahedronGeometry(0.011), 0.01, 0.1, -0.035)]), std({ color: '#7ff5ea', emissive: '#2fd6c8', emissiveIntensity: 1.5 })]], s: [0.55, 1.35] },
  // bare rock
  { n: 7, parts: [[() => new THREE.DodecahedronGeometry(0.05).scale(1.3, 0.7, 0.9), std({ color: '#6f787f', flatShading: true })]], s: [0.4, 1.3] },
];
// Props stay clear of the number token, the edges and the corners where pieces stand.
export function scatter(type, r) {
  const out = [], P = PROPS[type];
  for (let k = 0; out.length < P.n && k < P.n * 14; k++) {
    let x = (r() * 2 - 1) * 0.8, z = (r() * 2 - 1) * 0.8; const d = Math.hypot(x, z);
    if (d < 0.38 || d > 0.8) continue;
    let e = 9; for (let i = 0; i < 6; i++) { const a = ((i + 0.5) * Math.PI) / 3; e = Math.min(e, S3 / 2 - x * Math.cos(a) - z * Math.sin(a)); }
    if (e < (P.edge ?? 0.15)) continue;
    if (out.some((o) => Math.hypot(o.x - x, o.z - z) < (P.gap ?? 0.085))) continue;
    out.push({ x, z, s: P.s[0] + r() * (P.s[1] - P.s[0]), ry: r() * 6.28, lx: (r() - 0.5) * (P.lean ?? 0.12), lz: (r() - 0.5) * (P.lean ?? 0.12) });
  }
  return out;
}

// ---------- pieces ----------
const HULL = new THREE.MeshStandardMaterial({ color: '#6a7088', metalness: 0.6, roughness: 0.4 });
const TRIM = new THREE.MeshStandardMaterial({ color: '#d9b26a', metalness: 0.9, roughness: 0.3 });
const glowMat = COLORS.map((c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.15, roughness: 0.3 }));
const glassMat = COLORS.map((c) => new THREE.MeshPhysicalMaterial({ color: c, emissive: c, emissiveIntensity: 0.62, metalness: 0.1, roughness: 0.08, clearcoat: 1 }));
const G = {};
const geo = (k, f) => (G[k] ??= f());
const ring6 = (r, f) => Array.from({ length: 6 }, (_, i) => f(Math.cos((i * Math.PI) / 3) * r, Math.sin((i * Math.PI) / 3) * r, i));

function parts(kind) {
  if (kind === 'settle') return [
    [HULL, geo('sh', () => merge([at(cyl(0.2, 0.225, 0.045, 6), 0, 0.022, 0), at(cyl(0.125, 0.15, 0.08, 12), 0, 0.085, 0), ...[0, 2, 4].map((i) => at(cyl(0.048, 0.055, 0.075, 8), Math.cos(i * 1.047 + 0.52) * 0.145, 0.08, Math.sin(i * 1.047 + 0.52) * 0.145)), at(cyl(0.004, 0.007, 0.11, 5), 0, 0.275, 0)]))],
    [TRIM, geo('st', () => merge([at(new THREE.TorusGeometry(0.122, 0.009, 6, 28), 0, 0.128, 0, Math.PI / 2), ...ring6(0.205, (x, z) => at(new THREE.BoxGeometry(0.03, 0.055, 0.03), x, 0.028, z))]))],
    ['glass', geo('sd', () => merge([at(new THREE.SphereGeometry(0.115, 24, 12, 0, 6.2832, 0, 1.5708), 0, 0.125, 0), ...[0, 2, 4].map((i) => at(new THREE.SphereGeometry(0.043, 12, 7, 0, 6.2832, 0, 1.5708), Math.cos(i * 1.047 + 0.52) * 0.145, 0.117, Math.sin(i * 1.047 + 0.52) * 0.145))]))],
    ['glow', geo('sg', () => merge([at(new THREE.TorusGeometry(0.213, 0.0085, 5, 6), 0, 0.047, 0, Math.PI / 2), at(new THREE.SphereGeometry(0.013, 8, 6), 0, 0.335, 0), ...ring6(0.146, (x, z, i) => at(new THREE.BoxGeometry(0.012, 0.035, 0.03), x, 0.08, z, 0, (-i * Math.PI) / 3))]))],
  ];
  if (kind === 'city') return [
    [HULL, geo('ch', () => merge([at(cyl(0.255, 0.285, 0.06, 6), 0, 0.03, 0), at(cyl(0.13, 0.2, 0.09, 6), 0, 0.1, 0), at(cyl(0.062, 0.1, 0.17, 6), 0, 0.22, 0), ...ring6(0.2, (x, z) => at(cyl(0.034, 0.042, 0.13, 8), x, 0.12, z)), ...ring6(0.2, (x, z) => at(new THREE.ConeGeometry(0.036, 0.1, 8), x, 0.235, z))]))],
    [TRIM, geo('ct', () => merge([at(new THREE.TorusGeometry(0.066, 0.009, 6, 24), 0, 0.305, 0, Math.PI / 2), at(new THREE.TorusGeometry(0.135, 0.009, 6, 6), 0, 0.146, 0, Math.PI / 2), ...ring6(0.262, (x, z) => at(new THREE.BoxGeometry(0.034, 0.07, 0.034), x, 0.036, z))]))],
    ['glass', geo('cd', () => merge([at(new THREE.CylinderGeometry(0.042, 0.055, 0.22, 6), 0, 0.41, 0), at(new THREE.ConeGeometry(0.042, 0.15, 6), 0, 0.595, 0)]))],
    ['glow', geo('cg', () => merge([at(new THREE.TorusGeometry(0.268, 0.0095, 5, 6), 0, 0.062, 0, Math.PI / 2), ...ring6(0.2, (x, z) => at(new THREE.SphereGeometry(0.012, 8, 6), x, 0.29, z)), ...ring6(0.112, (x, z, i) => at(new THREE.BoxGeometry(0.01, 0.1, 0.02), x * 0.75, 0.22, z * 0.75, 0, (-i * Math.PI) / 3))]))],
  ];
  return [
    [HULL, geo('rh', () => merge([at(new RoundedBoxGeometry(0.62, 0.05, 0.1, 2, 0.012), 0, 0.045, 0), ...[-0.31, 0.31].map((x) => at(new RoundedBoxGeometry(0.075, 0.085, 0.14, 2, 0.015), x, 0.05, 0))]))],
    [TRIM, geo('rt', () => merge([-0.262, -0.09, 0.09, 0.262].map((x) => at(new THREE.BoxGeometry(0.012, 0.06, 0.112), x, 0.045, 0))))],
    ['glow', geo('rg', () => merge([...[-0.028, 0, 0.028].map((z) => at(new THREE.BoxGeometry(0.54, 0.012, 0.011), 0, 0.074, z)), ...[-0.31, 0.31].map((x) => at(cyl(0.022, 0.022, 0.012, 12), x, 0.094, 0))]))],
  ];
}
export function piece(kind, color) {
  const g = new THREE.Group();
  for (const [m, geom] of parts(kind)) { const o = new THREE.Mesh(geom, m === 'glow' ? glowMat[color] : m === 'glass' ? glassMat[color] : m); o.castShadow = m !== 'glow'; o.receiveShadow = true; g.add(o); }
  if (kind === 'city') { const r = new THREE.Mesh(geo('co', () => new THREE.TorusGeometry(0.135, 0.0095, 8, 48)), glowMat[color]); r.position.y = 0.47; r.rotation.set(1.25, 0.25, 0); g.add(r); g.userData.ring = r; }
  g.userData.kind = kind; return g;
}
const ghostMat = new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending });
export function ghost(kind, color) { const g = piece(kind, color); g.traverse((o) => { if (o.isMesh) { o.material = ghostMat.clone(); o.material.color.set(COLORS[color]); o.castShadow = false; } }); return g; }

export function singularity() {
  const g = new THREE.Group(), core = new THREE.Mesh(new THREE.SphereGeometry(0.15, 32, 20), new THREE.MeshBasicMaterial({ color: '#000' }));
  const disc = new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 } },
    vertexShader: 'varying vec2 p;void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec2 p;uniform float t;void main(){float r=length(p),a=atan(p.y,p.x),k=(r-.18)/.3;float s=.5+.5*sin(a*3.+k*16.-t*3.5);s=s*.5+.5*(.5+.5*sin(a*7.-k*30.-t*6.));
    vec3 c=mix(vec3(1.7,1.25,.9),vec3(.75,.18,.95),smoothstep(0.,.75,k));gl_FragColor=vec4(c*(.5+s),smoothstep(0.,.08,k)*pow(max(1.-k,0.),1.6)*(.45+.6*s));}` });
  const d = new THREE.Mesh(new THREE.RingGeometry(0.17, 0.48, 72, 4), disc); d.rotation.x = -1.32;
  const rim = new THREE.Mesh(new THREE.RingGeometry(0.152, 0.185, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.3, 1.5), transparent: true, opacity: 0.85, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.34, 0.5, 32, 1, true), new THREE.MeshBasicMaterial({ color: '#8b3fe0', transparent: true, opacity: 0.2, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); beam.position.y = -0.4;
  g.add(core, d, rim, beam); g.userData = { disc, rim, d }; return g;
}

// ---------- labels and tokens ----------
const FONT = '"Archivo Variable", Archivo, sans-serif';
function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
export function token(n) {
  const hot = n === 6 || n === 8, ink = hot ? '#ff8a80' : '#f4f6f9', k = 6 - Math.abs(7 - n);
  const map = canvasTex(256, 256, (x) => {
    x.fillStyle = '#0b0d14'; x.beginPath(); x.arc(128, 128, 127, 0, 7); x.fill();
    x.lineWidth = 9; x.strokeStyle = hot ? '#ff817d' : '#d9b26a'; x.beginPath(); x.arc(128, 128, 118, 0, 7); x.stroke();
    x.fillStyle = ink; x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.font = `900 132px ${FONT}`; try { x.fontStretch = 'condensed'; } catch {} x.fillText(n, 128, 160);
    for (let i = 0; i < k; i++) { x.beginPath(); x.arc(128 + (i - (k - 1) / 2) * 24, 195, 8.5, 0, 7); x.fill(); }
  });
  const face = new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }); face.color.setScalar(0.92);
  const g = new THREE.Group(), f = new THREE.Mesh(geo('tf', () => new THREE.CircleGeometry(0.265, 48)), face), b = new THREE.Mesh(geo('tb', () => at(cyl(0.272, 0.255, 0.035, 48), 0, 0, -0.026, Math.PI / 2)), HULL);
  b.castShadow = true; f.renderOrder = 2; g.add(f, b); g.userData.face = face; return g;
}
export function dockLabel(type, icon) {
  const map = canvasTex(320, 150, (x) => {
    x.fillStyle = 'rgba(11,13,20,.92)'; x.beginPath(); x.roundRect(5, 5, 310, 140, 70); x.fill(); x.lineWidth = 5; x.strokeStyle = type === 5 ? '#ffffff88' : TINT[type]; x.stroke();
    x.save(); x.beginPath(); x.arc(75, 75, 54, 0, 7); x.clip();
    if (icon) x.drawImage(icon, icon.width * 0.1, icon.height * 0.09, icon.width * 0.8, icon.width * 0.8, 21, 21, 108, 108); else { x.fillStyle = '#f4f6f9'; x.font = `900 92px ${FONT}`; x.textAlign = 'center'; x.fillText('?', 75, 108); }
    x.restore(); x.fillStyle = '#f4f6f9'; x.font = `900 82px ${FONT}`; x.textAlign = 'center'; x.fillText(type === 5 ? '3:1' : '2:1', 212, 104);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: true, color: '#b9bfcc' })); s.scale.set(0.68, 0.32, 1); return s;
}
export function dock(type) {
  const g = new THREE.Group(), c = type === 5 ? '#8fa0c8' : TINT[type], gl = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.1 });
  const hull = new THREE.Mesh(geo('dh', () => merge([at(cyl(0.11, 0.05, 0.13, 8), 0, -0.04, 0), at(cyl(0.05, 0.08, 0.09, 8), 0, 0.07, 0), at(new THREE.TorusGeometry(0.2, 0.018, 8, 32), 0, 0, 0, Math.PI / 2), at(new THREE.BoxGeometry(0.4, 0.016, 0.03), 0, 0, 0), at(new THREE.BoxGeometry(0.03, 0.016, 0.4), 0, 0, 0)])), HULL);
  const lit = new THREE.Mesh(geo('dl', () => merge([at(new THREE.TorusGeometry(0.2, 0.0065, 6, 40), 0, 0.02, 0, Math.PI / 2), at(new THREE.SphereGeometry(0.03, 10, 8), 0, 0.13, 0)])), gl);
  hull.castShadow = true; g.add(hull, lit); return g;
}

// ---------- dice: opposite faces add to 7 ----------
const FACE = [1, 6, 2, 5, 3, 4];
const PIP = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, 1], [-1, 1], [1, -1]], 5: [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]], 6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]] };
export function die(tint) {
  const mats = FACE.map((n) => {
    const map = canvasTex(160, 160, (x) => { x.fillStyle = '#161a27'; x.fillRect(0, 0, 160, 160); x.fillStyle = '#fff'; PIP[n].forEach(([a, b]) => { x.beginPath(); x.arc(80 + a * 38, 80 + b * 38, 15, 0, 7); x.fill(); }); });
    return new THREE.MeshStandardMaterial({ map, emissive: tint, emissiveMap: map, emissiveIntensity: 0.9, roughness: 0.25, metalness: 0.3 });
  });
  return new THREE.Mesh(geo('die', () => new RoundedBoxGeometry(1, 1, 1, 4, 0.13)), mats);
}
export const FACE_ROT = { 1: [0, -Math.PI / 2, 0], 6: [0, Math.PI / 2, 0], 2: [Math.PI / 2, 0, 0], 5: [-Math.PI / 2, 0, 0], 3: [0, 0, 0], 4: [0, Math.PI, 0] };
