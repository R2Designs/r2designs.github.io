// Procedural models: tiles, outposts, citadels, arcs, docks, singularity, dice.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const COLORS = ['#67E8F9', '#A78BFA', '#F5C76B', '#FF817D'];
export const TILE = ['forest', 'brick', 'rhino', 'steel', 'meteor', 'void'];
// The solid colour of each tile's card border.
export const FRAME = ['#1a6b3e', '#a83216', '#c48424', '#66768c', '#157a84', '#343945'];
export const TINT = ['#4cc47a', '#f0703a', '#e3bd7e', '#9db8d6', '#3fcfc4', '#8d959e'];
const art = (p) => import.meta.env.BASE_URL + 'art/' + p;
const S3 = Math.sqrt(3);

export function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const at = (g, x, y, z, rx = 0, ry = 0, rz = 0) => { g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1))); return g; };
const merge = (l) => mergeGeometries(l.map((g) => { const n = g.index ? g.toNonIndexed() : g; for (const k in n.attributes) if (!['position', 'normal', 'uv', 'color'].includes(k)) n.deleteAttribute(k); return n; }));
const cyl = (a, b, h, n = 6) => new THREE.CylinderGeometry(a, b, h, n);

// ---------- art ----------
const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Could not load ' + src)); i.src = src; });
export async function loadArt(renderer, lite, tick) {
  const all = [...TILE.map((n) => 'tiles/tile-' + n), ...TILE.slice(0, 5).map((n) => 'cards/card-' + n)]; let n = 0;
  const im = await Promise.all(all.map((p) => load(art(p + '.webp')).then((i) => (tick?.(++n / all.length), i))));
  const tiles = im.slice(0, 6).map((i) => { const t = new THREE.Texture(i); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(lite ? 8 : 16, renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true; return t; });
  return { tiles, means: im.slice(0, 6).map(brightness) };
}
// Average linear brightness of the picture inside its hexagon.
function brightness(img) { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, img.width * 0.25, img.height * 0.2, img.width * 0.5, img.height * 0.6, 0, 0, 32, 32); const d = x.getImageData(0, 0, 32, 32).data; let t = 0; for (let i = 0; i < d.length; i += 4) t += 0.3 * (d[i] / 255) ** 2.2 + 0.59 * (d[i + 1] / 255) ** 2.2 + 0.11 * (d[i + 2] / 255) ** 2.2; return t / 1024; }

// ---------- tiles ----------
// Each tile is a chunky card: a raised, bevelled border around a sunken picture.
const OUT = 0.972, IN = 0.8;
const hexPath = (P, r) => { for (let i = 0; i < 6; i++) P[i ? 'lineTo' : 'moveTo'](Math.cos((i * Math.PI) / 3) * r, Math.sin((i * Math.PI) / 3) * r); P.closePath(); return P; };
export function tileFrame() { const b = 0.014, s = hexPath(new THREE.Shape(), OUT - b); s.holes.push(hexPath(new THREE.Path(), IN + b)); return new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelThickness: b, bevelSize: b, bevelSegments: 3, curveSegments: 1 }).rotateX(-Math.PI / 2).translate(0, -0.07 - b, 0); }
export const tileTrim = () => new THREE.RingGeometry(IN + 0.004, IN + 0.022, 6, 1).rotateX(-Math.PI / 2).translate(0, 0.0015, 0);
// The picture's own thin frame is cropped away: its hexagon is 85.3% of the image width and 74.2% of its height.
export function tileTop() {
  const p = [0, 0, 0], uv = [0.4996, 0.4998], n = [0, 1, 0], ix = [], R = IN + 0.02, Z = 0.965;
  for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3, x = Math.cos(a), z = Math.sin(a); p.push(x * R, 0, z * R); uv.push(0.4996 + (x / 2) * 0.853 * Z, 0.4998 - (z / S3) * 0.742 * Z); n.push(0, 1, 0); ix.push(0, 1 + ((i + 1) % 6), 1 + i); }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); o.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); o.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); o.setIndex(ix); return o;
}
// Pictures are brought to one brightness with full colour, then kept dark and plain behind the number.
export const LOOK = { level: 0.14, contrast: 1.1, colour: 1.18, centre: 0.7 };
export function tileMaterial(map, i, mean) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: 1, metalness: 0, envMapIntensity: 0 }), L = LOOK;
  m.userData.u = { mean: { value: mean }, look: { value: new THREE.Vector4(L.level * (i === 5 ? 0.4 : 1), L.contrast, L.colour, L.centre) } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.u);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float mean; uniform vec4 look;').replace('#include <map_fragment>', `
      vec3 art = texture2D(map, vMapUv).rgb; float l = dot(art, vec3(.3,.59,.11)), r = length((vMapUv - vec2(.4996,.4998)) / vec2(.4265,.4284));
      float v = pow(l / mean, look.y); v = v / (1. + v * .12) * 1.12;
      vec3 c = max(mix(vec3(1.), art / max(l, .0005), look.z), 0.) * v * look.x;
      diffuseColor.rgb = c * mix(1. - look.w, 1., smoothstep(.27, .5, r));`);
  }; return m;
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

// ---------- pieces ----------
const HULL = new THREE.MeshStandardMaterial({ color: '#6a7088', metalness: 0.6, roughness: 0.4 });
const TRIM = new THREE.MeshStandardMaterial({ color: '#d9b26a', metalness: 0.9, roughness: 0.3 });
const glowMat = COLORS.map((c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.6, roughness: 0.4 }));
const glassMat = COLORS.map((c) => new THREE.MeshPhysicalMaterial({ color: c, emissive: c, emissiveIntensity: 0.24, metalness: 0.25, roughness: 0.12, clearcoat: 1 }));
const G = {};
const geo = (k, f) => (G[k] ??= f());
const ring6 = (r, f) => Array.from({ length: 6 }, (_, i) => f(Math.cos((i * Math.PI) / 3) * r, Math.sin((i * Math.PI) / 3) * r, i));

function parts(kind) {
  if (kind === 'settle') return [
    [HULL, geo('sh', () => merge([at(cyl(0.2, 0.225, 0.045, 6), 0, 0.022, 0), at(cyl(0.125, 0.15, 0.08, 36), 0, 0.085, 0), ...[0, 2, 4].map((i) => at(cyl(0.048, 0.055, 0.075, 20), Math.cos(i * 1.047 + 0.52) * 0.145, 0.08, Math.sin(i * 1.047 + 0.52) * 0.145)), at(cyl(0.004, 0.007, 0.11, 5), 0, 0.275, 0)]))],
    [TRIM, geo('st', () => merge([at(new THREE.TorusGeometry(0.122, 0.009, 8, 48), 0, 0.128, 0, Math.PI / 2), ...[0, 1, 2].map((i) => at(new THREE.TorusGeometry(0.116, 0.0042, 6, 28, Math.PI), 0, 0.125, 0, 0, i * 1.0472)), at(new THREE.TorusGeometry(0.082, 0.0036, 6, 36), 0, 0.207, 0, Math.PI / 2), ...ring6(0.205, (x, z) => at(new THREE.BoxGeometry(0.03, 0.055, 0.03), x, 0.028, z))]))],
    ['glass', geo('sd', () => merge([at(new THREE.SphereGeometry(0.115, 48, 24, 0, 6.2832, 0, 1.5708), 0, 0.125, 0), ...[0, 2, 4].map((i) => at(new THREE.SphereGeometry(0.043, 24, 12, 0, 6.2832, 0, 1.5708), Math.cos(i * 1.047 + 0.52) * 0.145, 0.117, Math.sin(i * 1.047 + 0.52) * 0.145))]))],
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
    vec3 c=mix(vec3(.95,.8,.8),vec3(.42,.2,.6),smoothstep(0.,.75,k));gl_FragColor=vec4(c*(.5+s),smoothstep(0.,.08,k)*pow(max(1.-k,0.),1.6)*(.45+.6*s));}` });
  const d = new THREE.Mesh(new THREE.RingGeometry(0.17, 0.48, 72, 4), disc); d.rotation.x = -1.32;
  const rim = new THREE.Mesh(new THREE.RingGeometry(0.152, 0.185, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.85, 0.72, 0.9), transparent: true, opacity: 0.85, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.34, 0.5, 32, 1, true), new THREE.MeshBasicMaterial({ color: '#8b3fe0', transparent: true, opacity: 0.2, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); beam.position.y = -0.4;
  g.add(core, d, rim, beam); g.userData = { disc, rim, d }; return g;
}

// ---------- labels and tokens ----------
const FONT = '"Archivo Variable", Archivo, sans-serif';
function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
export function token(n) {
  const hot = n === 6 || n === 8, ink = hot ? '#ff8a80' : '#f4f6f9', k = 6 - Math.abs(7 - n);
  const map = canvasTex(512, 512, (x) => {
    x.scale(2, 2); x.fillStyle = '#0b0d14'; x.beginPath(); x.arc(128, 128, 127, 0, 7); x.fill();
    x.lineWidth = 9; x.strokeStyle = hot ? '#ff817d' : '#d9b26a'; x.beginPath(); x.arc(128, 128, 118, 0, 7); x.stroke();
    x.fillStyle = ink; x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.font = `900 132px ${FONT}`; try { x.fontStretch = 'condensed'; } catch {} x.fillText(n, 128, 160);
    for (let i = 0; i < k; i++) { x.beginPath(); x.arc(128 + (i - (k - 1) / 2) * 24, 195, 8.5, 0, 7); x.fill(); }
  });
  const face = new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }); face.color.setScalar(0.92);
  const g = new THREE.Group(), f = new THREE.Mesh(geo('tf', () => new THREE.CircleGeometry(0.265, 48)), face), b = new THREE.Mesh(geo('tb', () => at(cyl(0.272, 0.255, 0.035, 48), 0, 0, -0.026, Math.PI / 2)), HULL);
  b.castShadow = true; f.renderOrder = 2; g.add(f, b); g.userData.face = face; return g;
}
// Simple shapes for tiny sizes, where a detailed picture turns to mud. Drawn on a 24 by 24 grid.
export const GLYPH = [
  'M12 2C7 2 3 5.4 3 9.4c0 1 .8 1.6 1.8 1.6h5.4l.3 4.4c0 2.4-.9 4.4-2.5 6.6h8c-1.6-2.2-2.5-4.2-2.5-6.6l.3-4.4h5.4c1 0 1.8-.6 1.8-1.6C21 5.4 17 2 12 2z',
  'M7 4h10v5H7zM2 10.5h9v5H2zM13 10.5h9v5h-9zM7 17h10v5H7z',
  'M1.5 4c0 5 1.2 8.2 4 10L8.2 10.500l-.7-3 2.8 2.200L13 8.500l.8-4 2.7 3.300C20 8.5 22.5 11 22.5 14.500V21H13l-2.5-2.500H5.500C3.5 18.5 2 17.5 2 16 1 13 .5 8 1.5 4zM12.2 12.300a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.400z',
  'M3 3h18v4.500h-6v9h6V21H3v-4.500h6v-9H3z',
  'M22 2l-8.2 3.700A8 8 0 1 0 18.3 10zM8.5 12a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM13.5 15.500a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z',
];
export function dockLabel(type) {
  const map = canvasTex(640, 300, (x) => {
    x.scale(2, 2); x.fillStyle = 'rgba(11,13,20,.92)'; x.beginPath(); x.roundRect(5, 5, 310, 140, 70); x.fill(); x.lineWidth = 5; x.strokeStyle = type === 5 ? '#ffffff88' : TINT[type]; x.stroke();
    x.save(); if (type < 5) { x.translate(33, 33); x.scale(3.5, 3.5); x.fillStyle = TINT[type]; x.fill(new Path2D(GLYPH[type]), 'evenodd'); } else { x.fillStyle = '#f4f6f9'; x.font = `900 92px ${FONT}`; x.textAlign = 'center'; x.fillText('?', 75, 108); }
    x.restore(); x.fillStyle = '#f4f6f9'; x.font = `900 82px ${FONT}`; x.textAlign = 'center'; x.fillText(type === 5 ? '3:1' : '2:1', 212, 104);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: true, color: '#d5dae4' })); s.scale.set(0.68, 0.32, 1); return s;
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
export function die() {
  const mats = FACE.map((n) => {
    const map = canvasTex(320, 320, (x) => { x.scale(2, 2); const k = x.createRadialGradient(80, 80, 30, 80, 80, 112); k.addColorStop(0, '#f3efe4'); k.addColorStop(1, '#cfc8b6'); x.fillStyle = k; x.fillRect(0, 0, 160, 160);
      PIP[n].forEach(([a, b]) => { x.fillStyle = '#a79f8c'; x.beginPath(); x.arc(80 + a * 38, 82 + b * 38, 18, 0, 7); x.fill(); x.fillStyle = '#10131d'; x.beginPath(); x.arc(80 + a * 38, 80 + b * 38, 17, 0, 7); x.fill(); }); });
    return new THREE.MeshStandardMaterial({ map, color: '#b4b4b4', emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.34, roughness: 0.4, metalness: 0, transparent: true }); // transparent only so it draws after the dimmed board
  });
  return new THREE.Mesh(geo('die', () => new RoundedBoxGeometry(1, 1, 1, 4, 0.13)), mats);
}
export const FACE_ROT = { 1: [0, -Math.PI / 2, 0], 6: [0, Math.PI / 2, 0], 2: [Math.PI / 2, 0, 0], 5: [-Math.PI / 2, 0, 0], 3: [0, 0, 0], 4: [0, Math.PI, 0] };
