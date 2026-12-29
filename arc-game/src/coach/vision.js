// Reads a real board from camera pictures. Plain JavaScript, no libraries, so it runs in a worker and in tests.
// A picture is { d: RGBA bytes, w, h }. H is a 3x3 matrix (row by row) from board units, the same ones the engine uses, to picture pixels.
import { HEX, VERT, EDGE, sum } from '../shared/engine.js';
import { readDigits } from './digits.js';

// ---------- small matrix helpers ----------
export const mul = (a, b) => { const o = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[c + 3] + a[r * 3 + 2] * b[c + 6]; return o; };
export const inv = (m) => { const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, k = 1 / (a * A + b * B + c * C); return [A * k, (c * h - b * i) * k, (b * f - c * e) * k, B * k, (a * i - c * g) * k, (c * d - a * f) * k, C * k, (b * g - a * h) * k, (a * e - b * d) * k]; };
export const at = (H, x, y) => { const w = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]; };
export const scaleH = (H, s) => [H[0] * s, H[1] * s, H[2] * s, H[3] * s, H[4] * s, H[5] * s, H[6], H[7], H[8]];
export const turn = (deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
function solve(A, b) { // Gaussian elimination with pivoting; A is n rows of n
  const n = b.length; for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; if (Math.abs(A[p][i]) < 1e-12) return null; [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    for (let r = i + 1; r < n; r++) { const k = A[r][i] / A[i][i]; if (k) { for (let c = i; c < n; c++) A[r][c] -= k * A[i][c]; b[r] -= k * b[i]; } }
  }
  for (let i = n - 1; i >= 0; i--) { for (let c = i + 1; c < n; c++) b[i] -= A[i][c] * b[c]; b[i] /= A[i][i]; } return b;
}
// The matrix that best sends board points to picture points. pairs: [[x, y], [px, py], weight]
export function fitH(pairs) {
  let mx = 0, my = 0; pairs.forEach(([, p]) => { mx += p[0]; my += p[1]; }); mx /= pairs.length; my /= pairs.length; const k = 1 / (Math.sqrt(pairs.reduce((s, [, p]) => s + (p[0] - mx) ** 2 + (p[1] - my) ** 2, 0) / pairs.length) || 1);
  const A = Array.from({ length: 8 }, () => new Array(8).fill(0)), b = new Array(8).fill(0);
  for (const [[x, y], [px, py], w = 1] of pairs) { const u = (px - mx) * k, v = (py - my) * k; for (const [r, t] of [[[x, y, 1, 0, 0, 0, -u * x, -u * y], u], [[0, 0, 0, x, y, 1, -v * x, -v * y], v]]) for (let i = 0; i < 8; i++) { b[i] += w * r[i] * t; for (let j = 0; j < 8; j++) A[i][j] += w * r[i] * r[j]; } }
  const s = solve(A, b); return s && mul([1 / k, 0, mx, 0, 1 / k, my, 0, 0, 1], [...s, 1]);
}

// ---------- pictures ----------
export function shrink(im, w) { // area average, for a calm small copy
  if (im.w <= w) return im; const f = im.w / w, h = Math.round(im.h / f), d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) { const y0 = Math.floor(y * f), y1 = Math.max(y0 + 1, Math.min(im.h, Math.floor((y + 1) * f))); for (let x = 0; x < w; x++) { const x0 = Math.floor(x * f), x1 = Math.max(x0 + 1, Math.min(im.w, Math.floor((x + 1) * f))); let r = 0, g = 0, b = 0, n = 0; for (let j = y0; j < y1; j++) for (let i = (j * im.w + x0) * 4, e = (j * im.w + x1) * 4; i < e; i += 4) { r += im.d[i]; g += im.d[i + 1]; b += im.d[i + 2]; n++; } const o = (y * w + x) * 4; d[o] = r / n; d[o + 1] = g / n; d[o + 2] = b / n; d[o + 3] = 255; } } return { d, w, h };
}
export const SPAN = 5; // the flat copy covers -5 to 5 board units each way
const gridH = (n) => { const k = (2 * SPAN) / n; return [k, 0, -SPAN + k / 2, 0, k, -SPAN + k / 2, 0, 0, 1]; }; // flat pixel to board units
// Flatten the board as if seen from straight above: n by n, RGBA. Alpha 0 marks what the camera cannot see.
export function flatten(im, H, n) {
  const M = mul(H, gridH(n)), d = new Uint8ClampedArray(n * n * 4), s = im.d, W = im.w, X = im.w - 1.001, Y = im.h - 1.001;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const w = M[6] * x + M[7] * y + M[8], u = (M[0] * x + M[1] * y + M[2]) / w, v = (M[3] * x + M[4] * y + M[5]) / w; if (!(w > 0 && u >= 0 && v >= 0 && u < X && v < Y)) continue;
    const i = u | 0, j = v | 0, a = u - i, b = v - j, p = (j * W + i) * 4, q = p + W * 4, o = (y * n + x) * 4, k0 = (1 - a) * (1 - b), k1 = a * (1 - b), k2 = (1 - a) * b, k3 = a * b;
    for (let c = 0; c < 3; c++) d[o + c] = s[p + c] * k0 + s[p + 4 + c] * k1 + s[q + c] * k2 + s[q + 4 + c] * k3; d[o + 3] = 255;
  } return { d, w: n, h: n };
}
const px = (F, x) => ((x + SPAN) / (2 * SPAN)) * F.w - 0.5;

// ---------- finding the round number tokens ----------
// A token is pale in every colour channel and the land around it is not. For each world, look for the best pale disc near the middle.
// `near` holds where the tokens were last time; `only` asks for a single tile.
export function findDiscs(F, reach = 0.42, near = null, only = -1) {
  const n = F.w, u = n / (2 * SPAN), pale = new Float32Array(n * n); for (let i = 0, p = 0; i < n * n; i++, p += 4) { const r = F.d[p], g = F.d[p + 1], b = F.d[p + 2]; pale[i] = F.d[p + 3] ? Math.min(r, g, b * 1.25) - (Math.max(r, g, b) - Math.min(r, g, b)) * 0.25 : -99; }
  const ring = (k, c) => Array.from({ length: c }, (_, i) => [Math.cos((i / c) * 2 * Math.PI) * k, Math.sin((i / c) * 2 * Math.PI) * k]), get = (x, y) => { const i = Math.round(x), j = Math.round(y); return i < 0 || j < 0 || i >= n || j >= n ? -99 : pale[j * n + i]; };
  const step = Math.max(1, u * 0.045), R = [0.2, 0.235, 0.27, 0.305, 0.34], inn = ring(0.8, 12).concat(ring(0.92, 12)), out = ring(1.28, 16);
  const one = (h, i) => {
    const cx = px(F, near ? near[i].x : h.x), cy = px(F, near ? near[i].y : h.z), lim = reach * u; let best = { s: -1e9 };
    for (let dy = -lim; dy <= lim; dy += step) for (let dx = -lim; dx <= lim; dx += step) { if (dx * dx + dy * dy > lim * lim) continue; for (const r of R) {
      const x = cx + dx, y = cy + dy, k = r * u; let a = 0, b = 0, hi = -99, lo = 999; for (const [p, q] of inn) { const v = get(x + p * k, y + q * k); a += v; if (v < lo) lo = v; } for (const [p, q] of out) { const v = get(x + p * k, y + q * k); b += v; if (v > hi) hi = v; } a /= inn.length; b /= out.length;
      const s = a - b - Math.max(0, hi - a) * 0.35 - Math.max(0, a - lo - 30) * 0.3 - Math.hypot(dx, dy) * (30 / u); if (s > best.s) best = { s, x: ((x + 0.5) / n) * 2 * SPAN - SPAN, y: ((y + 0.5) / n) * 2 * SPAN - SPAN, r, a };
    } } return best;
  };
  return only < 0 ? HEX.map(one) : one(HEX[only], only);
}
// Snap a rough outline onto the board by lining the tokens up. Returns { H, n } where n tokens agree.
export function snap(im, H0, { turns = [0], reach = 0.5 } = {}) {
  let top = null; for (const t of turns) {
    let H = mul(H0, turn(t)), n = 0, err = 9;
    for (let k = 0; k < 6; k++) {
      const F = flatten(im, H, 200), D = findDiscs(F, k < 2 ? reach : k < 4 ? 0.3 : 0.16), good = D.map((d, i) => ({ d, i })).filter(({ d }) => d.s > 22); if (good.length < 8) { n = good.length; break; }
      const pr = good.map(({ d, i }) => [[HEX[i].x, HEX[i].z], at(H, d.x, d.y), 1]), unit = Math.hypot(...at(H, 1, 0).map((v, i) => v - at(H, 0, 0)[i])); let G = null, bestN = 0;
      const vote = (Q) => { const e = pr.map(([a, b]) => { const p = at(Q, a[0], a[1]); return Math.hypot(p[0] - b[0], p[1] - b[1]) / unit; }), c = e.filter((x) => x < 0.17).length; if (c > bestN) { bestN = c; G = e; } };
      let sd = 7 + k; const rn = (m) => ((sd = (sd * 16807) % 2147483647), sd % m); for (let j = 0; j < 160; j++) { const s = new Set(); while (s.size < 4) s.add(rn(pr.length)); const Q = fitH([...s].map((x) => pr[x])); if (Q) vote(Q); }
      if (bestN < 7) { n = bestN; break; } const keep = pr.filter((_, i) => G[i] < 0.17), Q = fitH(keep); if (!Q) break; H = Q; n = keep.length; err = Math.sqrt(keep.reduce((s, [a, b]) => { const p = at(H, a[0], a[1]); return s + ((p[0] - b[0]) ** 2 + (p[1] - b[1]) ** 2) / unit ** 2; }, 0) / n);
    }
    const q = n - err * 20; if (!top || q > top.q) top = { H, n, err, q, t };
  } return top;
}

// Players put tokens down a little off centre, so finish by lining up with the pale borders printed between the tiles.
const LINES = EDGE.flatMap((e) => { const A = VERT[e.a], B = VERT[e.b], c = B.x - A.x, s = B.z - A.z; return [-0.3, -0.15, 0, 0.15, 0.3].map((t) => [e.x + t * c, e.z + t * s, -s, c]); }), CORNER = [[-4, -4], [4, -4], [4, 4], [-4, 4]];
export function tune(im, H0) {
  const val = (H, x, y) => { const [u, v] = at(H, x, y), a = Math.round(u), b = Math.round(v); if (a < 0 || b < 0 || a >= im.w || b >= im.h) return 0; const p = (b * im.w + a) * 4; return Math.min(im.d[p], im.d[p + 1], im.d[p + 2] * 1.25); };
  const score = (H) => { let s = 0; for (const [x, y, n, m] of LINES) { const c = (val(H, x, y) * 2 + val(H, x + n * 0.03, y + m * 0.03) + val(H, x - n * 0.03, y - m * 0.03)) / 4, o = (val(H, x + n * 0.17, y + m * 0.17) + val(H, x - n * 0.17, y - m * 0.17)) / 2; s += Math.max(-25, Math.min(60, c - o)); } return s; };
  const off = [0, 0, 0, 0, 0, 0, 0, 0], make = (o) => fitH(CORNER.map(([x, y], i) => [[x, y], at(H0, x + o[i * 2], y + o[i * 2 + 1])])), all = [[1, 0, 1, 0, 1, 0, 1, 0], [0, 1, 0, 1, 0, 1, 0, 1], [1, 1, -1, 1, -1, -1, 1, -1], [1, -1, 1, 1, -1, 1, -1, -1], ...off.map((_, i) => off.map((_, j) => +(i === j)))]; let H = H0, best = score(H0);
  for (const st of [0.08, 0.04, 0.02]) for (let k = 0, go = true; go && k < 6; k++) { go = false; for (const m of all) for (const g of [st, -st]) { const o = off.map((v, i) => v + m[i] * g); if (o.some((v) => Math.abs(v) > 0.4)) continue; const G = make(o); if (!G) continue; const s = score(G); if (s > best + 2) { best = s; H = G; o.forEach((v, i) => (off[i] = v)); go = true; } } }
  return { H, s: best / LINES.length };
}

// ---------- finding the whole board with no help ----------
// Look for pale round shapes at several brightness levels, then for the honeycomb pattern that only the number tokens make.
function rounds(im) {
  const { w, h, d } = im, n = w * h, pale = new Uint8Array(n), hist = new Uint32Array(256), out = []; for (let i = 0, p = 0; i < n; i++, p += 4) { const r = d[p], g = d[p + 1], b = d[p + 2], v = Math.min(r, g, b * 1.25) - (Math.max(r, g, b) - Math.min(r, g, b)) * 0.2; pale[i] = v > 0 ? (v > 255 ? 255 : v) : 0; hist[pale[i]]++; }
  const pct = (q) => { let c = 0; for (let v = 0; v < 256; v++) { c += hist[v]; if (c >= n * q) return v; } return 255; }, lo = pct(0.35), hi = pct(0.995), lab = new Int32Array(n), st = new Int32Array(n), minA = Math.max(40, n * 0.00022), maxA = n * 0.012;
  for (let k = 0; k < 11; k++) {
    const t = lo + ((hi - lo) * (k + 0.5)) / 11; lab.fill(0); let id = 0;
    for (let i0 = 0; i0 < n; i0++) { if (lab[i0] || pale[i0] < t) continue; id++; let sp = 0, a = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0; st[sp++] = i0; lab[i0] = id;
      while (sp) { const i = st[--sp], x = i % w, y = (i / w) | 0; a++; sx += x; sy += y; xx += x * x; yy += y * y; xy += x * y; if (x > 0 && !lab[i - 1] && pale[i - 1] >= t) { lab[i - 1] = id; st[sp++] = i - 1; } if (x < w - 1 && !lab[i + 1] && pale[i + 1] >= t) { lab[i + 1] = id; st[sp++] = i + 1; } if (y > 0 && !lab[i - w] && pale[i - w] >= t) { lab[i - w] = id; st[sp++] = i - w; } if (y < h - 1 && !lab[i + w] && pale[i + w] >= t) { lab[i + w] = id; st[sp++] = i + w; } }
      if (a < minA || a > maxA) continue; const cx = sx / a, cy = sy / a, p = xx / a - cx * cx + 0.08, q = yy / a - cy * cy + 0.08, c = xy / a - cx * cy, det = p * q - c * c, tr = p + q, rt = Math.sqrt(Math.max(0, tr * tr / 4 - det)), e1 = tr / 2 + rt, e2 = tr / 2 - rt; if (e2 <= 0 || e1 / e2 > 8) continue;
      const fill = a / (4 * Math.PI * Math.sqrt(det)); if (fill < 0.6 || fill > 1.12) continue; out.push({ x: cx, y: cy, r: 2 * Math.sqrt(e1), s: fill - Math.abs(Math.log(e1 / e2)) * 0.05 }); }
  }
  out.sort((a, b) => b.s - a.s); const keep = []; for (const o of out) if (!keep.some((k) => Math.hypot(k.x - o.x, k.y - o.y) < Math.max(k.r, o.r) * 0.8)) { keep.push(o); if (keep.length > 220) break; } return keep;
}
export function findBoard(im) {
  const S = shrink(im, 800), P = rounds(S), f = im.w / S.w, near = (x, y, lim, used) => { let b = -1, m = lim; for (let i = 0; i < P.length; i++) { if (used.has(i)) continue; const e = Math.hypot(P[i].x - x, P[i].y - y); if (e < m) { m = e; b = i; } } return b; }, DIR = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]]; let top = null;
  for (let i = 0; i < P.length; i++) { const p = P[i], N = []; for (let j = 0; j < P.length; j++) { if (j === i) continue; const e = Math.hypot(P[j].x - p.x, P[j].y - p.y), k = P[j].r / p.r; if (e > p.r * 3.6 && e < p.r * 9 && k > 0.62 && k < 1.6) N.push(j); }
    for (const j of N) for (const k of N) { const a = [P[j].x - p.x, P[j].y - p.y], b = [P[k].x - p.x, P[k].y - p.y], la = Math.hypot(...a), lb = Math.hypot(...b), cr = (a[0] * b[1] - a[1] * b[0]) / la / lb; const lc = Math.hypot(a[0] - b[0], a[1] - b[1]), skew = Math.max(la, lb, lc) / Math.min(la, lb, lc); if (cr < 0.4 || a[0] * b[0] + a[1] * b[1] < 0 || skew > 1.9) continue; // a, b and the gap between them are three neighbours
      const got = new Map([['0,0', i], ['1,0', j], ['0,1', k]]), used = new Set([i, j, k]), base = new Map([['0,0', [a, b]], ['1,0', [a, b]], ['0,1', [a, b]]]), q = [[0, 0], [1, 0], [0, 1]];
      while (q.length) { const [u, v] = q.shift(), o = P[got.get(u + ',' + v)], [A, B] = base.get(u + ',' + v); for (const [x, y] of DIR) { const key = u + x + ',' + (v + y); if (got.has(key) || Math.abs(u + x) > 4 || Math.abs(v + y) > 4) continue; const dx = A[0] * x + B[0] * y, dy = A[1] * x + B[1] * y, m = near(o.x + dx, o.y + dy, Math.hypot(dx, dy) * 0.2, used); if (m < 0 || P[m].r / o.r > 1.5 || P[m].r / o.r < 0.66) continue; got.set(key, m); used.add(m); const ex = P[m].x - o.x - dx, ey = P[m].y - o.y - dy, nn = x * x + y * y; base.set(key, [[A[0] + (ex * x) / nn * 0.6, A[1] + (ey * x) / nn * 0.6], [B[0] + (ex * y) / nn * 0.6, B[1] + (ey * y) / nn * 0.6]]); q.push([u + x, v + y]); } }
      if (got.size < 9) continue; const L = [...got].map(([s, m]) => [...s.split(',').map(Number), m]);
      for (let u = -3; u <= 3; u++) for (let v = -3; v <= 3; v++) { const inn = L.filter(([x, y]) => Math.abs(x - u) < 3 && Math.abs(y - v) < 3 && Math.abs(x - u + y - v) < 3), sc = inn.length - (L.length - inn.length) * 0.25 - (skew - 1) * 1.2; if (inn.length > 8 && (!top || sc > top.sc)) top = { sc, u, v, inn }; }
    }
    if (top?.sc >= 17.4) break; }
  if (!top) return null; let pr = top.inn.map(([x, y, m]) => { const h = HEX.find((o) => o.q === x - top.u && o.r === y - top.v); return [[h.x, h.z], [P[m].x * f, P[m].y * f], 1]; }), H = fitH(pr); if (!H) return null;
  const res = snap(im, H, { turns: [0], reach: 0.3 }); return res && { ...res, H: res.n >= 11 ? tune(im, res.H).H : res.H, found: pr.length };
}

// ---------- reading worlds and numbers ----------
const NUM = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12], COUNT = [1, 2, 2, 2, 2, 2, 2, 2, 2, 1], LANDS = [4, 3, 4, 4, 3]; // forest, brick, sheep, wheat, ore
// The 32 by 32 token picture the number reader was trained on: light evened out, redness kept.
export function tokenPatch(im, H, x, y, r, a0 = 0) {
  const N = 32, k = (r / 0.86) / (N / 2), C = Math.cos(a0) * k, S = Math.sin(a0) * k, o = new Float32Array(3 * N * N), g = new Float32Array(N * N), W = im.w; let seen = true;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const [u, v] = at(H, x + (i - 15.5) * C - (j - 15.5) * S, y + (i - 15.5) * S + (j - 15.5) * C), a = u | 0, b = v | 0, p = j * N + i; if (u < 0 || v < 0 || a >= im.w - 1 || b >= im.h - 1) { seen = false; continue; } const f = u - a, e = v - b, q = (b * W + a) * 4; for (let c = 0; c < 3; c++) o[c * N * N + p] = (im.d[q + c] * (1 - f) * (1 - e) + im.d[q + 4 + c] * f * (1 - e) + im.d[q + W * 4 + c] * (1 - f) * e + im.d[q + W * 4 + 4 + c] * f * e) / 255; g[p] = (o[p] + o[N * N + p] + o[2 * N * N + p]) / 3; }
  if (!seen) return null; const s = Float32Array.from(g).sort(), lo = s[51], hi = s[972], t = new Float32Array(2 * N * N), red = new Float32Array(N * N); for (let p = 0; p < N * N; p++) { t[p] = (g[p] - lo) / (hi - lo + 0.02) - 0.6; red[p] = (o[p] - (o[N * N + p] + o[2 * N * N + p]) / 2) / (g[p] + 0.1); } const m = Float32Array.from(red).sort()[512]; for (let p = 0; p < N * N; p++) t[N * N + p] = red[p] - m; return t;
}
// Find the token's true edge: just inside it is pale, just outside it is not.
const RIM = Array.from({ length: 24 }, (_, i) => [Math.cos((i / 24) * 2 * Math.PI), Math.sin((i / 24) * 2 * Math.PI)]);
function centre(im, H, d) {
  const val = (x, y) => { const [u, v] = at(H, x, y), a = Math.round(u), b = Math.round(v); if (a < 0 || b < 0 || a >= im.w || b >= im.h) return 0; const p = (b * im.w + a) * 4, r = im.d[p], g = im.d[p + 1], c = im.d[p + 2]; return Math.min(r, g, c * 1.25) - (Math.max(r, g, c) - Math.min(r, g, c)) * 0.25; };
  const score = (x, y, r) => { let s = 0; for (const [a, b] of RIM) { const i = (val(x + a * r * 0.9, y + b * r * 0.9) + val(x + a * r * 0.8, y + b * r * 0.8)) / 2, o = (val(x + a * r * 1.12, y + b * r * 1.12) + val(x + a * r * 1.22, y + b * r * 1.22)) / 2; s += Math.max(-20, Math.min(70, i - o)); } return s / RIM.length; };
  let b = { x: d.x, y: d.y, r: d.r, s: score(d.x, d.y, d.r) }; for (const st of [0.03, 0.015, 0.008]) for (let k = 0, go = true; go && k < 8; k++) { go = false; for (const [a, c, e] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const x = b.x + a * st, y = b.y + c * st, r = b.r + e * st; if (r < 0.17 || r > 0.38) continue; const s = score(x, y, r); if (s > b.s + 0.05) { b = { x, y, r, s }; go = true; } } } return b;
}
export function readTokens(im, H, D) {
  const inks = Array(19).fill(0), all = HEX.map((h, i) => { const d = D[i].s > 14 ? centre(im, H, D[i]) : { x: h.x, y: h.z, r: 0.27 }, sum = new Float32Array(11); let n = 0, ink = 0; for (let k = 0; k < 6; k++) { const t = tokenPatch(im, H, d.x, d.y, d.r * [1, 0.95, 1.05][k % 3], k * 1.05); if (!t) continue; readDigits(t).forEach((v, j) => (sum[j] += Math.log(v + 0.003))); n++; if (!k) { const l = []; for (let p = 0; p < 1024; p++) if (Math.hypot((p % 32) - 15.5, (p >> 5) - 15.5) < 10.5) l.push(t[1024 + p]); ink = l.sort((a, b) => b - a)[24]; } } if (!n) return [...new Array(10).fill(0.05), 0.5]; const m = [...sum].map((v) => Math.exp(v / n)); inks[i] = ink; const a = m.reduce((x, y) => x + y); return m.map((v) => v / a); });
  // 6 and 8 are printed in red and the rest in black, so on any one board the four reddest tokens are a good hint
  const o = [...inks].sort((a, b) => b - a), line = (o[3] + o[4]) / 2; return all.map((m, i) => { const p = 1 / (1 + Math.exp((line - inks[i]) / 0.05)), w = m.map((v, j) => (j === 10 ? v : v * (j === 4 || j === 5 ? 0.3 + 0.7 * p : 1 - 0.7 * p))), a = sum(w); return w.map((v) => v / a); });
}
// How sure it is that something stands on the number of each asked tile: "no number" beats the number known to be there, however the token is lined up.
export function covered(im, H, F, D, board, which) {
  const none = (d, j) => { if (d.s > 14) d = centre(im, H, d); const m = new Float32Array(11); let n = 0; for (let k = 0; k < 6; k++) { const t = tokenPatch(im, H, d.x, d.y, d.r * [1, 0.95, 1.05][k % 3], k * 1.05); if (t) { readDigits(t).forEach((v, j) => (m[j] += Math.log(v + 0.003))); n++; } } if (!n) return 0; const e = [...m].map((v) => Math.exp(v / n)); return e[10] / (e[10] + e[j]); };
  return which.map((i) => { const j = NUM.indexOf(board[i].n); if (j < 0) return 0; let c = none(D[i], j); for (const reach of [0.3, 0.2]) if (c > 0.4) c = Math.min(c, none(findDiscs(F, reach, null, i), j)); return c; });
}
// Best one-to-one match (Hungarian method). cost[row][col], rows <= cols. Returns the column of each row.
export function match(cost) {
  const n = cost.length, m = cost[0].length, u = new Array(n + 1).fill(0), v = new Array(m + 1).fill(0), p = new Array(m + 1).fill(0), way = new Array(m + 1).fill(0);
  for (let i = 1; i <= n; i++) { p[0] = i; let j0 = 0; const mn = new Array(m + 1).fill(Infinity), used = new Array(m + 1).fill(false); do { used[j0] = true; const i0 = p[j0]; let dl = Infinity, j1 = 0; for (let j = 1; j <= m; j++) if (!used[j]) { const c = cost[i0 - 1][j - 1] - u[i0] - v[j]; if (c < mn[j]) { mn[j] = c; way[j] = j0; } if (mn[j] < dl) { dl = mn[j]; j1 = j; } } for (let j = 0; j <= m; j++) if (used[j]) { u[p[j]] += dl; v[j] -= dl; } else mn[j] -= dl; j0 = j1; } while (p[j0]); do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0); }
  const o = new Array(n); for (let j = 1; j <= m; j++) if (p[j]) o[p[j] - 1] = j - 1; return o;
}
const lin = (v) => ((v /= 255) > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92), cb = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
export function lab(r, g, b) { r = lin(r); g = lin(g); b = lin(b); const x = cb((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), y = cb(0.2126 * r + 0.7152 * g + 0.0722 * b), z = cb((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089); return [116 * y - 16, 500 * (x - y), 200 * (y - z)]; }
// Light in the room, judged from the tokens, which are all the same pale cream.
export function whiteOf(F, D) {
  const c = [[], [], []]; D.forEach((d) => { if (d.s < 25) return; const n = F.w, u = n / (2 * SPAN); for (let k = 0; k < 24; k++) { const a = (k / 24) * 6.283, x = Math.round(px(F, d.x) + Math.cos(a) * d.r * 0.86 * u), y = Math.round(px(F, d.y) + Math.sin(a) * d.r * 0.86 * u), p = (y * n + x) * 4; if (F.d[p + 3]) for (let j = 0; j < 3; j++) c[j].push(F.d[p + j]); } });
  if (c[0].length < 60) return [1, 1, 1]; const m = c.map((l) => l.sort((a, b) => a - b)[(l.length * 0.6) | 0]); return [238 / m[0], 226 / m[1], 196 / m[2]].map((v) => Math.min(2.6, Math.max(0.6, v)));
}
const SAND = [76, 6, 34], PROTO = [[[34, -20, 22], [46, -22, 28]], [[46, 32, 34], [40, 26, 24], [55, 34, 42]], [[68, -28, 50], [60, -32, 44], [76, -22, 52]], [[76, 10, 62], [70, 14, 58], [82, 4, 60]], [[52, 0, -2], [60, -2, -6], [44, 2, 2]]];
// One look at the board: the colour of each tile, the chances for each number, how clear each token is.
export function lookAt(im, H, D = findDiscs(flatten(im, H, 300), 0.45)) {
  const F = flatten(im, H, 300), W = whiteOf(F, D), P = readTokens(im, H, D), n = F.w, u = n / (2 * SPAN);
  const look = HEX.map((h) => { const c = [[], [], []]; for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) { const x = i * 0.09, y = j * 0.09, r = Math.hypot(x, y); if (r < 0.42 || r > 0.7) continue; const p = (Math.round(px(F, h.z + y)) * n + Math.round(px(F, h.x + x))) * 4; if (F.d[p + 3]) lab(...[0, 1, 2].map((k) => Math.min(255, F.d[p + k] * W[k]))).forEach((v, k) => c[k].push(v)); } return c.map((l) => (l.length ? l.sort((a, b) => a - b)[l.length >> 1] : 50)); });
  return { look, P, s: D.map((d) => d.s) };
}
export const readBoard = (im, H, D) => solveBoard([lookAt(im, H, D)]);
// Put several looks together and find the one set of tiles that fits them all and has the right number of each kind.
export function solveBoard(L) {
  const n = L.length, look = HEX.map((_, i) => [0, 1, 2].map((c) => L.reduce((a, l) => a + l.look[i][c], 0) / n)), S = HEX.map((_, i) => L.reduce((a, l) => a + l.s[i], 0) / n), P = HEX.map((_, i) => { const m = Array.from({ length: 11 }, (_, j) => Math.exp((L.reduce((a, l) => a + Math.log(l.P[i][j] + 0.003), 0) / n) * Math.min(1.6, 1 + (n - 1) * 0.15))), t = sum(m); return m.map((v) => v / t); });
  const dist = (a, b) => Math.sqrt(((a[0] - b[0]) * 0.6) ** 2 + (a[1] - b[1]) ** 2 + ((a[2] - b[2]) * 0.8) ** 2), seats = LANDS.flatMap((c, t) => Array(c).fill(t)), all = HEX.map((_, i) => i); let proto = PROTO, sand = SAND, best;
  // Try each tile as the desert, the one with no number, and keep the picture that fits best overall. Then learn this set's own colours and look again.
  for (let k = 0; k < 3; k++) { best = null; for (const d of all) { const rest = all.filter((i) => i !== d), cost = rest.map((i) => seats.map((t) => Math.min(...proto[t].map((q) => dist(look[i], q))))), m = match(cost), c = m.reduce((a, j, r) => a + cost[r][j], 0) + dist(look[d], sand) * 1.3 - 9 * P[d][10] - 9 * Math.min(1, Math.max(0, (24 - S[d]) / 24)); if (!best || c < best.c) best = { c, d, rest, land: m.map((j) => seats[j]) }; }
    proto = PROTO.map((q, t) => { const l = best.rest.filter((_, j) => best.land[j] === t).map((i) => look[i]), m = [0, 1, 2].map((c) => l.map((v) => v[c]).sort((a, b) => a - b)[l.length >> 1]); return [m.map((v, c) => v * 0.65 + q[0][c] * 0.35)]; }); }
  const { d: desert, rest, land } = best;
  const chips = NUM.flatMap((v, i) => Array(COUNT[i]).fill(i)), pick = match(rest.map((i) => chips.map((j) => -Math.log(P[i][j] + 0.004))));
  return { desert, hexes: HEX.map((_, i) => { const j = rest.indexOf(i); if (j < 0) return { t: 5, n: 0, sure: P[i][10] > 0.6 ? 1 : 0.4 }; const a = dist(look[i], proto[land[j]][0]), b = Math.min(...proto.map((q, t) => (t === land[j] ? 99 : dist(look[i], q[0])))), k = chips[pick[j]]; return { t: land[j], n: NUM[k], sure: Math.min(P[i][k], Math.min(1, Math.max(0, (b - a) / 14 + 0.3))) }; }) };
}

// ---------- following the board while the camera moves ----------
const TN = 96;
function grayFlat(im, H) { const F = flatten(im, H, TN), g = new Float32Array(TN * TN); for (let i = 0; i < g.length; i++) g[i] = F.d[i * 4 + 3] ? F.d[i * 4] * 0.3 + F.d[i * 4 + 1] * 0.6 + F.d[i * 4 + 2] * 0.1 : -1; return g; }
// Remember how the board looks; each later frame is lined up against this, so errors never add up.
export function remember(im, H) {
  const T = grayFlat(im, H), G = gridH(TN), px8 = new Float32Array(TN * TN * 8), ok = new Uint8Array(TN * TN), k = 2 * SPAN / TN;
  for (let y = 1; y < TN - 1; y++) for (let x = 1; x < TN - 1; x++) { const i = y * TN + x, X = x * k + G[2], Y = y * k + G[5]; if (Math.hypot(X, Y) > 4.5 || T[i] < 0 || T[i - 1] < 0 || T[i + 1] < 0 || T[i - TN] < 0 || T[i + TN] < 0) continue; const gx = (T[i + 1] - T[i - 1]) / (2 * k), gy = (T[i + TN] - T[i - TN]) / (2 * k), a = X / SPAN, b = Y / SPAN, q = gx * a + gy * b; ok[i] = 1; px8.set([gx * a, gx * b, gx, gy * a, gy * b, gy, -q * a, -q * b], i * 8); }
  return { T, J: px8, ok };
}
// Returns { H, err, seen }: err is the typical leftover brightness difference, seen the share of the board in view.
export function follow(ref, im, H0, steps = 14) {
  let H = H0, err = 99, seen = 0;
  for (let k = 0; k < steps; k++) {
    const I = grayFlat(im, H); let n = 0, st = 0, si = 0, all = 0; for (let i = 0; i < I.length; i++) if (ref.ok[i]) { all++; if (I[i] >= 0) { n++; st += ref.T[i]; si += I[i]; } } seen = n / all; if (seen < 0.45) return { H: H0, err: 99, seen }; st /= n; si /= n;
    let vt = 0, vi = 0; for (let i = 0; i < I.length; i++) if (ref.ok[i] && I[i] >= 0) { vt += (ref.T[i] - st) ** 2; vi += (I[i] - si) ** 2; } const gain = Math.sqrt(vt / (vi + 1)), e = new Float32Array(I.length), ab = []; for (let i = 0; i < I.length; i++) if (ref.ok[i] && I[i] >= 0) { e[i] = (I[i] - si) * gain - (ref.T[i] - st); if (i % 5 === 0) ab.push(Math.abs(e[i])); }
    err = ab.sort((a, b) => a - b)[ab.length >> 1]; const lim = Math.max(8, err * 2.5), A = Array.from({ length: 8 }, () => new Array(8).fill(0)), b = new Array(8).fill(0); // hands and new pieces count for little
    for (let i = 0; i < I.length; i++) if (ref.ok[i] && I[i] >= 0) { const w = Math.min(1, lim / (Math.abs(e[i]) + 0.01)), o = i * 8; for (let r = 0; r < 8; r++) { const j = ref.J[o + r] * w; if (!j) continue; b[r] += j * e[i]; for (let c = r; c < 8; c++) A[r][c] += j * ref.J[o + c]; } }
    for (let r = 0; r < 8; r++) { A[r][r] *= 1.0005; for (let c = 0; c < r; c++) A[r][c] = A[c][r]; } const p = solve(A, b); if (!p) break;
    // p moves a point (a, b) in units of SPAN; undo it on the board side
    const q = [1 + p[0] / SPAN, p[1] / SPAN, p[2], p[3] / SPAN, 1 + p[4] / SPAN, p[5], p[6] / SPAN / SPAN, p[7] / SPAN / SPAN, 1]; H = mul(H, inv(q)); const z = H[8]; H = H.map((v) => v / z); if (Math.max(...p.map(Math.abs)) < 0.0015) break;
  } return { H, err, seen };
}

// ---------- spotting pieces ----------
// Colours of the wooden or plastic pieces: how well does a corrected colour fit each one, 0 to 1?
export const TEAM = ['Red', 'Blue', 'White', 'Orange'];
const soft = (v, a, b) => Math.min(1, Math.max(0, (v - a) / (b - a)));
export function teamFit(r, g, b, o, pale = 0.135) {
  const M = Math.max(r, g, b), m = Math.min(r, g, b), c = M - m, s = M ? c / M : 0; let h = 0; if (c) h = M === r ? ((g - b) / c) * 60 : M === g ? 120 + ((b - r) / c) * 60 : 240 + ((r - g) / c) * 60; if (h < -30) h += 360;
  const v = M / 255; // ranges measured on photos of real sets, after evening out the light
  o[0] = soft(s, h < 3 ? 0.44 : 0.7, h < 3 ? 0.56 : 0.84) * soft(v, 0.35, 0.52) * soft(h, -28, -22) * soft(15 - h, 0, 4);
  o[1] = soft(s, 0.36, 0.54) * soft(v, 0.16, 0.28) * soft(24 - Math.abs(h - 224), 0, 7); o[2] = soft(pale - s, 0, 0.05) * soft(v, 0.76, 0.86); o[3] = soft(s, 0.64, 0.76) * soft(v, 0.6, 0.76) * soft(12 - Math.abs(h - 32), 0, 3); return o;
}
const NUDGE = [[0, 0]]; for (const r of [0.07, 0.14]) for (let i = 0; i < 8; i++) NUDGE.push([Math.cos((i * Math.PI) / 4) * r, Math.sin((i * Math.PI) / 4) * r]);
// For every corner and road spot, how much it looks like a piece of each colour, compared with its surroundings.
export function scorePieces(F, W) {
  const n = F.w, u = n / (2 * SPAN), fit = new Float32Array(n * n * 4), t = [0, 0, 0, 0], rims = []; // white pieces must be cleaner than the pale borders of this very board
  for (const [x, y] of LINES) { const p = (Math.round(px(F, y)) * n + Math.round(px(F, x))) * 4; if (!F.d[p + 3]) continue; const c = [0, 1, 2].map((k) => Math.min(255, F.d[p + k] * W[k])), M = Math.max(...c); if (M > 150) rims.push((M - Math.min(...c)) / M); } const pale = Math.min(0.14, Math.max(0.07, (rims.sort((a, b) => a - b)[rims.length >> 1] ?? 0.25) * 0.5));
  for (let i = 0; i < n * n; i++) { const p = i * 4; if (!F.d[p + 3]) continue; teamFit(Math.min(255, F.d[p] * W[0]), Math.min(255, F.d[p + 1] * W[1]), Math.min(255, F.d[p + 2] * W[2]), t, pale); fit.set(t, p); }
  const take = (pts, o) => { o.fill(0); let c = 0; for (const [x, y] of pts) { const i = Math.round(px(F, x)), j = Math.round(px(F, y)); if (i < 0 || j < 0 || i >= n || j >= n) continue; c++; const p = (j * n + i) * 4; for (let k = 0; k < 4; k++) o[k] += fit[p + k]; } return o.map((v) => v / (c || 1)); };
  const disc = (r0, r1, st = 1.2 / u) => { const l = []; for (let y = -r1; y <= r1; y += st) for (let x = -r1; x <= r1; x += st) { const d = Math.hypot(x, y); if (d <= r1 && d >= r0) l.push([x, y]); } return l; }, core = disc(0, 0.13), rim = disc(0.27, 0.38), wide = disc(0, 0.3);
  const best = (f) => { let b = null; for (const [dx, dy] of NUDGE) { const s = f(dx, dy); if (!b) b = s; else s.s.forEach((v, k) => { if (v > b.s[k]) { b.s[k] = v; b.a[k] = s.a[k]; } }); } return b; };
  const o = [0, 0, 0, 0], sh = (l, x, y) => l.map(([a, b]) => [a + x, b + y]);
  const vert = VERT.map((v) => { const arms = v.v.map((w) => [VERT[w].x - v.x, VERT[w].z - v.z]), ring = rim.filter(([x, y]) => !arms.some(([a, b]) => (x * a + y * b) / Math.hypot(x, y) > 0.86)); return best((dx, dy) => { const a = take(sh(core, v.x + dx, v.z + dy), o), b = take(sh(ring, v.x + dx, v.z + dy), o), c = take(sh(wide, v.x + dx, v.z + dy), o); return { s: a.map((x, k) => x - b[k] * 1.1), a: c }; }); });
  const strip = []; for (let a = -0.2; a <= 0.201; a += 0.03) for (const b of [-0.035, 0, 0.035]) strip.push([a, b]); const side = []; for (let a = -0.2; a <= 0.201; a += 0.05) for (const b of [-0.2, -0.16, 0.16, 0.2]) side.push([a, b]);
  const edge = EDGE.map((e) => { const A = VERT[e.a], B = VERT[e.b], c = B.x - A.x, s = B.z - A.z, rot = (l, k, m) => l.map(([a, b]) => [e.x + (a + m) * c - (b + k) * s, e.z + (a + m) * s + (b + k) * c]); let b = null; for (const k of [0, 0.05, -0.05, 0.1, -0.1]) for (const m of [0, 0.07, -0.07]) { const a = take(rot(strip, k, m), o), q = take(rot(side, k, m), o), v = a.map((x, i) => x - q[i] * 1.1); b = b ? b.map((x, i) => Math.max(x, v[i])) : v; } return b; });
  // Shiny borders can look white all over the board, so white has to stand out from what is usual here.
  const usual = (l) => { const s = [...l].sort((a, b) => a - b); return Math.max(0, s[Math.floor(s.length * 0.55)] - 0.04) * 2; }, e2 = usual(edge.map((x) => x[2])), v2 = usual(vert.map((x) => x.s[2])); edge.forEach((x) => (x[2] -= e2)); vert.forEach((x) => (x.s[2] -= v2));
  return { vert, edge };
}
// Turn scores into a legal position. keep: pieces already believed in, fixed: what the player set by hand ({ v: {id: [team, level] | null}, e: {id: team | null} }).
export function settleOn(sc, teams, keep = { vert: {}, edge: {} }, fixed = { v: {}, e: {} }) {
  const vert = {}, edge = {}, free = (v) => !vert[v] && VERT[v].v.every((w) => !vert[w]), cnt = {}, rc = {}; for (const v in fixed.v) if (fixed.v[v]) vert[v] = fixed.v[v]; for (const e in fixed.e) if (fixed.e[e] != null) edge[e] = fixed.e[e];
  const road = (e, t) => (e in fixed.e ? (fixed.e[e] === t ? 1 : 0) : sc.edge[e][t] + (keep.edge[e] === t ? 0.2 : 0)), vs = [];
  // Every settlement has a road beside it, except for the moment between placing the two.
  VERT.forEach((_, v) => { if (v in fixed.v) return; for (const t of teams) { const near = Math.max(...VERT[v].e.map((e) => road(e, t))), own = keep.vert[v]?.[0] === t, s = sc.vert[v].s[t] + (own ? 0.22 : 0) + Math.min(0.25, near * 0.4); if (s > (near > 0.28 || own ? 0.42 : 0.72)) vs.push([s, v, t]); } }); vs.sort((a, b) => b[0] - a[0]);
  // Cities are clearly bigger than the settlements on the same board; some sets have chunky settlements, so compare.
  const got = []; for (const [, v, t] of vs) if (free(v) && (cnt[t] ?? 0) < 9) { vert[v] = [t, 1]; cnt[t] = (cnt[t] ?? 0) + 1; got.push([v, t, sc.vert[v].a[t]]); }
  const small = {}; for (const [, t, a] of got) small[t] = Math.min(small[t] ?? 9, a); const least = Math.min(...Object.values(small));
  for (const [v, t, a] of got) if (keep.vert[v]?.[0] === t && keep.vert[v][1] === 2 ? a > 0.36 : a > 0.46 && (a > small[t] * 1.45 || a > least * 2.3)) vert[v] = [t, 2];
  const es = []; EDGE.forEach((_, e) => { if (e in fixed.e) return; for (const t of teams) { const s = road(e, t); if (s > 0.34) es.push([s, e, t]); } }); es.sort((a, b) => b[0] - a[0]);
  const joined = (e, t) => [EDGE[e].a, EDGE[e].b].some((v) => (vert[v] ? vert[v][0] === t : VERT[v].e.some((x) => x !== +e && edge[x] === t))); let more = true; while (more) { more = false; for (const [, e, t] of es) if (!(e in edge) && (rc[t] ?? 0) < 15 && joined(e, t)) { edge[e] = t; rc[t] = (rc[t] ?? 0) + 1; more = true; } }
  return { vert, edge };
}
