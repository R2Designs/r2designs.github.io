// Procedural models: tiles, outposts, citadels, arcs, docks, singularity, dice.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { T, artUrl } from '../theme.js';

// Player colours: the pieces themselves, and a version of each that stays readable as text and glows on the dark screen.
export const PNAME = ['Black', 'White', 'Blue', 'Orange'];
export const PIECE = ['#1b1c20', '#f6f5f0', '#1b3a9c', '#cf5200'];
export const COLORS = ['#9aa2b4', '#ffffff', '#7d9dff', '#ff9445'];
export const TILE = ['forest', 'brick', 'rhino', 'steel', 'meteor', 'void'];
const S3 = Math.sqrt(3);

export function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const at = (g, x, y, z, rx = 0, ry = 0, rz = 0) => { g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1))); return g; };
const merge = (l) => mergeGeometries(l.map((g) => { const n = g.index ? g.toNonIndexed() : g; for (const k in n.attributes) if (!['position', 'normal', 'uv', 'color'].includes(k)) n.deleteAttribute(k); return n; }));
const cyl = (a, b, h, n = 6) => new THREE.CylinderGeometry(a, b, h, n);

// ---------- art ----------
const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Could not load ' + src)); i.src = src; });
export async function loadArt(renderer, lite, tick) {
  const all = [...TILE.map((n) => 'tiles/tile-' + n), ...TILE.slice(0, 5).map((n) => 'cards/card-' + n)]; let n = 0;
  const [im, figures] = await Promise.all([Promise.all(all.map((p) => load(artUrl(p)).then((i) => (tick?.(++n / all.length), i)))), Promise.all((T.figures ?? []).map((p) => load(artUrl(p))))]);
  const tex = (i) => { const t = new THREE.Texture(i); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(lite ? 8 : 16, renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true; return t; };
  return { tiles: im.slice(0, 6).map(tex), figures: figures.map(tex), means: im.slice(0, 6).map(brightness) };
}
// Average linear brightness of the picture inside its hexagon.
function brightness(img) { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, img.width * 0.25, img.height * 0.2, img.width * 0.5, img.height * 0.6, 0, 0, 32, 32); const d = x.getImageData(0, 0, 32, 32).data; let t = 0; for (let i = 0; i < d.length; i += 4) t += 0.3 * (d[i] / 255) ** 2.2 + 0.59 * (d[i + 1] / 255) ** 2.2 + 0.11 * (d[i + 2] / 255) ** 2.2; return t / 1024; }

// ---------- tiles ----------
// Each tile is a chunky card: a raised, bevelled border around a sunken picture.
const OUT = 0.972, IN = 0.8;
const hexPath = (P, r) => { for (let i = 0; i < 6; i++) P[i ? 'lineTo' : 'moveTo'](Math.cos((i * Math.PI) / 3) * r, Math.sin((i * Math.PI) / 3) * r); P.closePath(); return P; };
export function tileFrame() { const b = 0.014, s = hexPath(new THREE.Shape(), OUT - b); s.holes.push(hexPath(new THREE.Path(), IN + b)); return new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelThickness: b, bevelSize: b, bevelSegments: 3, curveSegments: 1 }).rotateX(-Math.PI / 2).translate(0, -0.07 - b, 0); }
export const tileTrim = () => new THREE.RingGeometry(IN + 0.004, IN + 0.022, 6, 1).rotateX(-Math.PI / 2).translate(0, 0.0015, 0);
// The picture's own thin frame is cropped away; each theme says where its hexagon sits in the image.
export function tileTop([cx, cy, w, h, Z]) {
  const p = [0, 0, 0], uv = [cx, cy], n = [0, 1, 0], ix = [], R = IN + 0.02;
  for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3, x = Math.cos(a), z = Math.sin(a); p.push(x * R, 0, z * R); uv.push(cx + (x / 2) * w * Z, cy - (z / S3) * h * Z); n.push(0, 1, 0); ix.push(0, 1 + ((i + 1) % 6), 1 + i); }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); o.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); o.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); o.setIndex(ix); return o;
}
// Pictures are brought to the theme's brightness with full colour, then kept plainer behind the number.
export function tileMaterial(map, i, mean) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: 1, metalness: 0, envMapIntensity: 0 }), L = T.look, [cx, cy, w, h] = T.hex;
  m.userData.u = { mean: { value: mean }, look: { value: new THREE.Vector4(L.level[i], L.contrast, L.colour, L.centre) }, hexa: { value: new THREE.Vector4(cx, cy, w / 2, h / S3) }, dim: { value: 1 } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.u);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float mean, dim; uniform vec4 look, hexa;').replace('#include <map_fragment>', `
      vec3 art = texture2D(map, vMapUv).rgb; float l = dot(art, vec3(.3,.59,.11)), r = length((vMapUv - hexa.xy) / hexa.zw);
      float v = pow(l / mean, look.y); v = v / (1. + v * .12) * 1.12;
      vec3 c = max(mix(vec3(1.), art / max(l, .0005), look.z), 0.) * v * look.x;
      diffuseColor.rgb = c * mix(1. - look.w, 1., smoothstep(.27, .5, r)) * dim;`);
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
// Roads and buildings are solid blocks like classic wooden pieces: one shape, one matte colour per player,
// with a thin outline (light, or dark around white) so each stands out on every tile.
// Black and blue are painted a touch lighter than their swatch, so light still shows the roof and walls.
const wood = ['#3b3d46', PIECE[1], '#2348bd', '#dd5a06'].map((c, i) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: i === 1 ? 0.2 : 0.1, roughness: i ? 0.8 : 0.6, metalness: 0, envMapIntensity: 0.4 }));
const rim = PIECE.map((_, i) => new THREE.MeshBasicMaterial({ color: i === 1 ? '#14151a' : '#f1efe8', side: THREE.BackSide }));
const G = {};
const geo = (k, f) => (G[k] ??= f());

// An outline cut from a plank, with softly rounded edges, standing on the board and facing +z.
function cut(pts, d, o) {
  const e = 0.012, p = new THREE.Shape(); pts.forEach(([x, y], i) => p[i ? 'lineTo' : 'moveTo'](x, y)); p.closePath();
  return new THREE.ExtrudeGeometry(p, { depth: d - 2 * e, bevelThickness: e + o, bevelSize: e + o, bevelOffset: -e, bevelSegments: 3 }).translate(0, 0, e - d / 2);
}
const BLOCK = {
  road: (o) => at(new RoundedBoxGeometry(0.6 + 2 * o, 0.105 + 2 * o, 0.115 + 2 * o, 3, 0.012 + o), 0, 0.053, 0),
  settle: (o) => cut([[-0.145, 0], [0.145, 0], [0.145, 0.17], [0, 0.31], [-0.145, 0.17]], 0.25, o),
  city: (o) => cut([[-0.25, 0], [0.25, 0], [0.25, 0.2], [0.02, 0.2], [0.02, 0.32], [-0.115, 0.46], [-0.25, 0.32]], 0.26, o),
};
export const FACING = 0.5; // buildings stand turned a little, so the front and a side both show
export function piece(kind, color) {
  const g = new THREE.Group(), o = new THREE.Mesh(geo(kind, () => BLOCK[kind](0)), wood[color]), r = new THREE.Mesh(geo(kind + 'rim', () => BLOCK[kind](0.014)), rim[color]); o.castShadow = o.receiveShadow = true; g.add(o, r); g.userData.kind = kind; return g;
}
const ghostMat = new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending });
export function ghost(kind, color) { const g = piece(kind, color); g.remove(g.children[1]); g.traverse((o) => { if (o.isMesh) { o.material = ghostMat.clone(); o.material.color.set(COLORS[color]); o.castShadow = false; } }); return g; }

// A painted figure that stands on the board and always faces the player.
export function figure(map, h) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, alphaTest: 0.02, toneMapped: false })); s.center.set(0.5, 0.08); s.scale.set((h * map.image.width) / map.image.height, h, 1); s.renderOrder = 4;
  const g = new THREE.Group(); g.add(s); g.userData = { still: true }; return g;
}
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
export const glyph = (r) => T.glyph?.[r] ?? GLYPH[r];
export function dockLabel(type) {
  const map = canvasTex(640, 300, (x) => {
    x.scale(2, 2); x.fillStyle = 'rgba(11,13,20,.92)'; x.beginPath(); x.roundRect(5, 5, 310, 140, 70); x.fill(); x.lineWidth = 5; x.strokeStyle = type === 5 ? '#ffffff88' : T.tint[type]; x.stroke();
    x.save(); if (type < 5) { x.translate(33, 33); x.scale(3.5, 3.5); x.fillStyle = T.tint[type]; x.fill(new Path2D(glyph(type)), 'evenodd'); } else { x.fillStyle = '#f4f6f9'; x.font = `900 92px ${FONT}`; x.textAlign = 'center'; x.fillText('?', 75, 108); }
    x.restore(); x.fillStyle = '#f4f6f9'; x.font = `900 82px ${FONT}`; x.textAlign = 'center'; x.fillText(type === 5 ? '3:1' : '2:1', 212, 104);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: true, color: '#d5dae4' })); s.scale.set(0.68, 0.32, 1); s.renderOrder = 5; return s;
}
export function dock(type) {
  const g = new THREE.Group(), c = type === 5 ? '#8fa0c8' : T.tint[type], gl = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.1 });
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
