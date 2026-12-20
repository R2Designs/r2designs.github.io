// Timetable simulation of every train on the network.
// DMRC doesn't publish live train positions, so trains run to DMRC's own scheduled times (its static
// GTFS feed, weekday service; see scripts/build-timetable.ts) along the real track geometry.
// Lines or stretches the feed doesn't cover (stations opened since 2023) fall back to estimated
// frequencies. Either way these are scheduled positions, not live ones, and the UI says so.
import { LINES, type LatLon, type Line } from "./data";
import timetableJson from "../assets/data/timetable.json";

type TPattern = { line: string; dir: 0 | 1; stops: number[]; arr: number[]; dep: number[]; towards: string };
const TIMETABLE = timetableJson as unknown as { patterns: TPattern[]; trips: [number, number][] };

export const SERVICE_START = 5 * 60 + 30; // ~05:30
export const SERVICE_END = 23 * 60 + 30; // last trains leave terminals ~23:00–23:30

const PEAK = (m: number) => (m >= 8 * 60 && m < 11 * 60) || (m >= 17 * 60 && m < 21 * 60);
/** [peak, off-peak] minutes between trains: rough figures, not DMRC's timetable */
const HEADWAY: Record<string, [number, number]> = {
  yellow: [3, 5],
  blue: [3, 5],
  red: [4, 7],
  violet: [4, 7],
  magenta: [4, 7],
  pink: [4, 7],
  green: [5, 8],
  "blue-vaishali": [6, 10],
  "green-kirti-nagar": [8, 12],
  "magenta-majlis-park": [8, 12],
  "airport-express": [10, 12],
  grey: [10, 15],
};
const headwayAt = (line: string, m: number) => {
  const [peak, off] = HEADWAY[line] ?? [6, 10];
  const h = PEAK(m) ? peak : off;
  return m < 7 * 60 || m >= 22 * 60 ? h * 1.6 : h;
};

const R = 6371000;
const metres = (a: LatLon, b: LatLon) => {
  const x = ((b[1] - a[1]) * Math.PI) / 180 * Math.cos(((a[0] + b[0]) * Math.PI) / 360);
  const y = ((b[0] - a[0]) * Math.PI) / 180;
  return Math.hypot(x, y) * R;
};

type Profile = { stopAt: number[]; arrive: number[]; depart: number[]; runTime: number; stations: string[] };
/** one scheduled run: where it stops (metres along, in its direction) and when (minutes from its start) */
type Run = { dir: 0 | 1; profile: Profile; towards: string };
type Model = {
  line: Line;
  /** DMRC timetable runs on this line: [run, start minute], sorted by start; empty → modelled service */
  scheduled: { run: Run; start: number; key: string }[];
  cum: number[]; // metres along path at each path vertex
  /** per direction: metres from the starting terminal at each stop (in run order), and the timetable */
  dirs: [Profile, Profile];
  total: number;
  departures: [number[], number[]]; // minutes since midnight, per direction
};

const models: Model[] = LINES.map((line) => {
  const { path, stops } = line.track;
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + metres(path[i - 1], path[i]));
  const total = cum[cum.length - 1];
  const ael = line.id === "airport-express";
  const speed = (ael ? 62 : 34) * 1000 / 60; // metres per minute, including acceleration
  const dwell = ael ? 1 : 0.5;
  const profile = (stopAt: number[], stations: string[]): Profile => {
    const arrive = [0], depart = [dwell];
    for (let i = 1; i < stopAt.length; i++) {
      const run = Math.max(1.2, (stopAt[i] - stopAt[i - 1]) / speed);
      arrive.push(depart[i - 1] + run);
      depart.push(arrive[i] + (i === stopAt.length - 1 ? 0 : dwell));
    }
    return { stopAt, arrive, depart, runTime: arrive[arrive.length - 1], stations };
  };
  const fwd = stops.map((i) => cum[i]);
  const dirs: [Profile, Profile] = [profile(fwd, line.stations), profile([...fwd].reverse().map((x) => total - x), [...line.stations].reverse())];
  const departures: [number[], number[]] = [[], []];
  for (const d of [0, 1] as const) {
    // stagger the two directions so trains don't pass each other at the same spots
    let m = SERVICE_START + (d ? headwayAt(line.id, SERVICE_START) / 2 : 0);
    while (m < SERVICE_END) {
      departures[d].push(m);
      m += headwayAt(line.id, m);
    }
  }
  return { line, cum, dirs, total, departures, scheduled: [] };
});

// DMRC timetable: turn each pattern into a profile on its line, then attach its trips
{
  const byLine = new Map(models.map((m) => [m.line.id, m]));
  const runs = TIMETABLE.patterns.map((p) => {
    const m = byLine.get(p.line);
    if (!m) return null;
    const { stops } = m.line.track;
    const stopAt = p.stops.map((i) => (p.dir === 0 ? m.cum[stops[i]] : m.total - m.cum[stops[i]]));
    const profile: Profile = { stopAt, arrive: p.arr, depart: p.dep, runTime: p.arr[p.arr.length - 1], stations: p.stops.map((i) => m.line.stations[i]) };
    return { m, run: { dir: p.dir, profile, towards: p.towards } as Run };
  });
  TIMETABLE.trips.forEach(([k, start], i) => {
    const r = runs[k];
    if (r) r.m.scheduled.push({ run: r.run, start, key: `t${i}` });
  });
}
/** longest scheduled run, so a lookup only scans trips that could still be running */
const MAX_RUN = Math.max(0, ...models.flatMap((m) => m.scheduled.map((s) => s.run.profile.runTime)));
export const USES_TIMETABLE = models.some((m) => m.scheduled.length > 0);

export type Train = {
  id: string;
  line: Line;
  coords: LatLon;
  bearing: number;
  /** station the train is at, or heading to */
  next: string;
  atStation: boolean;
  minutesToNext: number;
  towards: string;
  progress: number; // 0..1 along its run
  /** the train's body along the track, nose first (only for the train asked for) */
  body: LatLon[] | null;
};

const ease = (f: number) => f * f * (3 - 2 * f);

function pointAt(m: Model, x: number): { p: LatLon; bearing: number } {
  const { cum, line } = m;
  const path = line.track.path;
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= x) lo = mid;
    else hi = mid;
  }
  const seg = cum[hi] - cum[lo] || 1;
  const f = Math.min(1, Math.max(0, (x - cum[lo]) / seg));
  const a = path[lo], b = path[hi];
  const p: LatLon = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  const bearing = (Math.atan2((b[1] - a[1]) * Math.cos((a[0] * Math.PI) / 180), b[0] - a[0]) * 180) / Math.PI;
  return { p, bearing };
}

/** The path between two distances along the line, following its vertices. */
function slice(m: Model, a: number, b: number): LatLon[] {
  const lo = Math.max(0, Math.min(a, b)), hi = Math.min(m.total, Math.max(a, b));
  const pts: LatLon[] = [pointAt(m, lo).p];
  const path = m.line.track.path;
  for (let i = 0; i < m.cum.length; i++) if (m.cum[i] > lo && m.cum[i] < hi) pts.push(path[i]);
  pts.push(pointAt(m, hi).p);
  return a <= b ? pts : pts.reverse();
}

/** a train `e` minutes into a run, or null if it isn't running */
function place(m: Model, d: 0 | 1, pr: Profile, e: number, id: string, towards: string, bodyFor: string | null, bodyMetres: number): Train | null {
  if (e < 0 || e > pr.runTime) return null;
  const n = pr.stopAt.length;
  let i = 0;
  while (i < n - 1 && pr.depart[i] <= e) i++;
  // now e < depart[i] (or i is the last stop)
  const atStation = e >= pr.arrive[i] || i === 0;
  let along: number;
  if (atStation) along = pr.stopAt[i];
  else {
    const f = ease((e - pr.depart[i - 1]) / (pr.arrive[i] - pr.depart[i - 1] || 1));
    along = pr.stopAt[i - 1] + (pr.stopAt[i] - pr.stopAt[i - 1]) * f;
  }
  const x = d === 0 ? along : m.total - along;
  const { p, bearing } = pointAt(m, x);
  // the body trails behind the nose: lower path distances going forward, higher going back
  const back = d === 0 ? -1 : 1;
  const behind = d === 0 ? x : m.total - x;
  const body = id === bodyFor ? slice(m, x, x + back * Math.max(1, Math.min(bodyMetres, behind))) : null;
  return {
    id,
    line: m.line,
    coords: p,
    bearing: d === 0 ? bearing : bearing + 180,
    next: pr.stations[i],
    atStation,
    minutesToNext: atStation ? 0 : pr.arrive[i] - e,
    towards,
    progress: e / pr.runTime,
    body,
  };
}

/** Every train in service at `minute` (minutes since midnight, IST; fractional). */
export function trainsAt(minute: number, bodyFor: string | null = null, bodyMetres = 170): Train[] {
  const out: Train[] = [];
  for (const m of models) {
    if (m.scheduled.length) {
      // DMRC timetable; times after midnight are written as 24:xx, so look at both
      for (const t of [minute, minute + 1440]) {
        const sch = m.scheduled;
        let lo = 0, hi = sch.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (sch[mid].start < t - MAX_RUN) lo = mid + 1;
          else hi = mid;
        }
        for (let k = lo; k < sch.length && sch[k].start <= t; k++) {
          const s = sch[k];
          const tr = place(m, s.run.dir, s.run.profile, t - s.start, `${m.line.id}:${s.key}`, s.run.towards, bodyFor, bodyMetres);
          if (tr) out.push(tr);
        }
      }
      continue;
    }
    for (const d of [0, 1] as const) {
      const pr = m.dirs[d];
      const deps = m.departures[d];
      for (let k = 0; k < deps.length; k++) {
        const e = minute - deps[k];
        if (e < 0) break;
        const tr = place(m, d, pr, e, `${m.line.id}:${d}:${k}`, pr.stations[pr.stations.length - 1], bodyFor, bodyMetres);
        if (tr) out.push(tr);
      }
    }
  }
  return out;
}

/** Minutes since midnight in Delhi (IST, UTC+5:30), regardless of the device's time zone. */
export function delhiMinutes(at = Date.now()) {
  return ((((at / 60000 + 330) % 1440) + 1440) % 1440);
}

/** first departure and last arrival of the day (the timetable's, else the modelled service); the last can be after midnight */
const FIRST = USES_TIMETABLE ? Math.min(...models.flatMap((m) => m.scheduled.map((s) => s.start))) : SERVICE_START;
const LAST = USES_TIMETABLE ? Math.max(...models.flatMap((m) => m.scheduled.map((s) => s.start + s.run.profile.runTime))) : SERVICE_END + 100;
export const inService = (minute: number) => (minute >= FIRST && minute < LAST) || minute < LAST - 1440;

export function formatClock(minute: number) {
  const h = Math.floor(minute / 60) % 24;
  const m = Math.floor(minute % 60);
  const s = Math.floor((minute * 60) % 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

// ---- run times between stations, from the DMRC timetable ----
const segTimes = new Map<string, number[]>();
for (const p of TIMETABLE.patterns) {
  const line = LINES.find((l) => l.id === p.line);
  if (!line) continue;
  for (let i = 0; i < p.stops.length - 1; i++) {
    const key = `${line.stations[p.stops[i]]}|${line.stations[p.stops[i + 1]]}`;
    // departure from one station to departure from the next: running time plus the next stop's dwell
    const v = p.dep[i + 1] - p.dep[i];
    if (v > 0) segTimes.set(key, [...(segTimes.get(key) ?? []), v]);
  }
}
/** scheduled minutes from leaving station a to leaving the next station b, or null if the timetable doesn't have that hop */
export function hopMinutes(a: string, b: string): number | null {
  const v = segTimes.get(`${a}|${b}`);
  return v ? v.reduce((x, y) => x + y, 0) / v.length : null;
}
