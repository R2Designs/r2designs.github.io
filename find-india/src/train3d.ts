// A 3D high-speed-style metro train, extruded by MapLibre's fill-extrusion layers.
// The body polyline runs nose-first along the track; it's cut into cars, and each piece is offset
// sideways into a polygon. fill-extrusion only does flat-topped prisms, so the sloping noses are
// built from thin slices that get lower and narrower towards the tip.
// Parts never overlap: each car is a stack of flush layers (skirt, stripe, body, windows, body),
// because two surfaces a few centimetres apart flicker as the GPU can't tell which is in front.
// Sizes are exaggerated so the train reads on a phone (a real car is ~3.2 m wide).
import type { LatLon } from "./data";

export const CARS = 8;
const CAR_GAP = 0.6; // metres between cars: tight, so it reads as one smooth train
const WIDTH = 9;
const HEIGHT = 7;
const NOSE_LEN = 14; // long pointed nose at both ends
const NOSE_SLICES = 18;
const TIP_WIDTH = 0.12; // share of full width at the very tip
const TIP_HEIGHT = 2.2;
const WINDOW = [3.8, 5.6]; // one continuous window band per car
const STRIPE = [1.3, 2.3]; // livery stripe in the line colour, nose to tail

export type Part = { ring: [number, number][]; kind: "body" | "window" | "stripe" | "roof"; base: number; h: number };

type XY = [number, number];
const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 2.2;

export function trainParts(body: LatLon[]): Part[] {
  const lat0 = body[0][0], lon0 = body[0][1];
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110540;
  const toXY = ([la, lo]: LatLon): XY => [(lo - lon0) * kx, (la - lat0) * ky];
  const toLL = ([x, y]: XY): [number, number] => [lon0 + x / kx, lat0 + y / ky];
  const pts = body.map(toXY);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = cum[cum.length - 1];
  const out: Part[] = [];
  const carLen = (total - CAR_GAP * (CARS - 1)) / CARS;
  if (carLen < 6) return out;
  const nose = Math.min(NOSE_LEN, carLen * 0.7);

  const at = (d: number): XY => {
    let i = 1;
    while (i < cum.length - 1 && cum[i] < d) i++;
    const f = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f];
  };
  /** how far into the nose (0 at a tip, 1 once past the nose), front and back alike */
  const noseT = (d: number) => Math.min(d, total - d) / nose;
  const halfAt = (d: number) => (WIDTH / 2) * (TIP_WIDTH + (1 - TIP_WIDTH) * ease(noseT(d)));
  /** the outline between two distances, following the track and the nose taper */
  const ring = (a: number, b: number, extra = 0): [number, number][] => {
    const steps = Math.max(2, Math.ceil((b - a) / 1.5));
    const ds = [...Array.from({ length: steps + 1 }, (_, i) => a + ((b - a) * i) / steps), ...cum.filter((d) => d > a && d < b)].sort((x, y) => x - y);
    const line = ds.map((d) => ({ d, p: at(d) }));
    const left: XY[] = [], right: XY[] = [];
    line.forEach(({ d, p }, i) => {
      const u = line[Math.max(0, i - 1)].p, v = line[Math.min(line.length - 1, i + 1)].p;
      const dx = v[0] - u[0], dy = v[1] - u[1], len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const h = Math.max(0.05, halfAt(d) + extra);
      left.push([p[0] + nx * h, p[1] + ny * h]);
      right.push([p[0] - nx * h, p[1] - ny * h]);
    });
    const r = [...left, ...right.reverse()];
    r.push(r[0]);
    return r.map(toLL);
  };
  const add = (kind: Part["kind"], a: number, b: number, base: number, h: number, extra = 0) => {
    if (b - a > 0.05 && h > base) out.push({ ring: ring(a, b, extra), kind, base, h });
  };

  /** one vertical stack between two distances, from the ground up to `top`, with the window band if it fits */
  const stack = (a: number, b: number, top: number, windowBand: [number, number] | null) => {
    add("body", a, b, 0.5, STRIPE[0]);
    add("stripe", a, b, STRIPE[0], Math.min(STRIPE[1], top));
    if (windowBand && windowBand[1] > windowBand[0]) {
      add("body", a, b, STRIPE[1], windowBand[0]);
      add("window", a, b, windowBand[0], windowBand[1]);
      add("body", a, b, windowBand[1], top);
    } else add("body", a, b, STRIPE[1], top);
  };
  for (let c = 0; c < CARS; c++) {
    const a = c * (carLen + CAR_GAP), b = a + carLen;
    // the flat-roofed middle of the car; the window band stops short of each end (the doors/vestibule)
    const ma = c === 0 ? nose : a, mb = c === CARS - 1 ? total - nose : b;
    const ea = c === 0 ? ma : a + 1, eb = c === CARS - 1 ? mb : b - 1;
    if (ea > ma) stack(ma, ea, HEIGHT, null);
    stack(ea, eb, HEIGHT, [WINDOW[0], WINDOW[1]]);
    if (mb > eb) stack(eb, mb, HEIGHT, null);
    add("roof", ma, mb, HEIGHT, HEIGHT + 0.35, -1.4);
    // nose slices: lower and narrower towards the tip; the top of each is the dark windscreen
    const ends: [number, number][] = [];
    if (c === 0) ends.push([a, nose]);
    if (c === CARS - 1) ends.push([total - nose, b]);
    for (const [na, nb] of ends) {
      const w = (nb - na) / NOSE_SLICES;
      for (let i = 0; i < NOSE_SLICES; i++) {
        const sa = na + i * w, sb = sa + w;
        const t = noseT((sa + sb) / 2);
        const h = TIP_HEIGHT + (HEIGHT - TIP_HEIGHT) * ease(t);
        stack(sa, sb, h, t > 0.25 ? [Math.max(STRIPE[1] + 0.4, h - 1.8), h] : null);
      }
    }
  }
  return out;
}

/**
 * Station platforms for the close-up view: a side platform either side of the track,
 * centred on the station and lined up with the track there. Rings of [lon, lat].
 */
export function platformRings(path: LatLon[], at: number, length = 150): [number, number][][] {
  const p = path[at];
  const a = path[Math.max(0, at - 1)], b = path[Math.min(path.length - 1, at + 1)];
  const kx = 111320 * Math.cos((p[0] * Math.PI) / 180), ky = 110540;
  let dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * ky;
  const len = Math.hypot(dx, dy) || 1;
  dx /= len;
  dy /= len;
  const nx = -dy, ny = dx;
  const toLL = (x: number, y: number): [number, number] => [p[1] + x / kx, p[0] + y / ky];
  const rect = (o1: number, o2: number) => {
    const L = length / 2;
    const c = [
      [-L, o1], [L, o1], [L, o2], [-L, o2],
    ].map(([s, o]) => toLL(dx * s + nx * o, dy * s + ny * o));
    return [...c, c[0]];
  };
  const inner = WIDTH / 2 + 1, outer = inner + 6;
  return [rect(inner, outer), rect(-outer, -inner)];
}
