// Builds assets/data/timetable.json from DMRC's static GTFS feed (Delhi Transport Stack,
// "Delhi Metro: Static Data"), so the live map runs real scheduled departures instead of
// estimated frequencies.
//
//   node scripts/build-timetable.ts ~/Downloads/dmrc_static_gtfs_v1
//
// What the feed is and isn't:
// - It was published in 2023 and its calendar ends 2025-12-31. Only the weekday service is
//   complete (Saturday has one route, Sunday none), so the weekday timetable is used every day.
// - Some stations opened after 2023 (and some were renamed). Stops are matched to our stations by
//   name or position; stretches of track the feed doesn't cover keep the modelled service.
// - A GTFS trip can span two of our lines (e.g. Dwarka → Vaishali runs our Blue trunk, then the
//   Vaishali branch), so each trip is cut into stretches, one per line.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) throw new Error("usage: node scripts/build-timetable.ts <gtfs folder>");
const ROOT = new URL("..", import.meta.url).pathname;

type Station = { id: string; name: string; aliases?: string[]; coords: [number, number]; lines: string[] };
type Line = { id: string; stations: string[] };
const stations: Station[] = JSON.parse(readFileSync(join(ROOT, "assets/data/stations.json"), "utf8")).stations;
const linesJson = JSON.parse(readFileSync(join(ROOT, "assets/data/lines.json"), "utf8"));
const lines: Line[] = linesJson.lines ?? linesJson;

/** minimal CSV reader: GTFS here has no quoted commas, but strip quotes and BOMs anyway */
function csv(file: string) {
  const [head, ...rows] = readFileSync(join(dir, file), "utf8").replace(/^﻿/, "").split(/\r?\n/).filter(Boolean);
  const cols = head.split(",").map((c) => c.trim());
  return rows.map((r) => {
    const v = r.split(",");
    return Object.fromEntries(cols.map((c, i) => [c, (v[i] ?? "").trim().replace(/^"|"$/g, "")]));
  });
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/\(.*?\)/g, " ")
    .replace(/\bmetro station\b|\bstation\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const metres = (a: [number, number], b: [number, number]) => {
  const x = ((b[1] - a[1]) * Math.PI) / 180 * Math.cos(((a[0] + b[0]) * Math.PI) / 360);
  return Math.hypot(x, ((b[0] - a[0]) * Math.PI) / 180) * 6371000;
};

// ---- stops → our stations ----
const byName = new Map<string, Station[]>();
for (const s of stations) for (const n of [s.name, ...(s.aliases ?? [])]) byName.set(norm(n), [...(byName.get(norm(n)) ?? []), s]);
const stopMap = new Map<string, string>();
const unmatched: string[] = [];
for (const st of csv("stops.txt")) {
  const p: [number, number] = [+st.stop_lat, +st.stop_lon];
  const named = (byName.get(norm(st.stop_name)) ?? []).filter((s) => metres(s.coords, p) < 10000); // the feed puts some stations km off (Mundka Industrial Area, Adarsh Nagar)
  let hit = named.sort((a, b) => metres(a.coords, p) - metres(b.coords, p))[0];
  if (!hit) {
    // renamed stations (e.g. HUDA City Centre → Millennium City Centre): nearest within 350 m
    const near = stations.map((s) => ({ s, d: metres(s.coords, p) })).sort((a, b) => a.d - b.d)[0];
    if (near && near.d < 350) hit = near.s;
  }
  if (hit) stopMap.set(st.stop_id, hit.id);
  else unmatched.push(st.stop_name);
}

// ---- trips ----
const weekday = new Set(csv("trips.txt").filter((t) => t.service_id === "weekday").map((t) => t.trip_id));
const toMin = (t: string) => {
  const [h, m, s] = t.split(":").map(Number);
  return h * 60 + m + (s || 0) / 60;
};
type Stop = { st: string; arr: number; dep: number };
const tripStops = new Map<string, Stop[]>();
for (const r of csv("stop_times.txt")) {
  if (!weekday.has(r.trip_id)) continue;
  const st = stopMap.get(r.stop_id);
  if (!st) continue; // a station we don't have: the train just runs through it
  const list = tripStops.get(r.trip_id) ?? [];
  list.push({ st, arr: toMin(r.arrival_time), dep: toMin(r.departure_time), seq: +r.stop_sequence } as Stop & { seq: number });
  tripStops.set(r.trip_id, list);
}

const indexIn = new Map(lines.map((l) => [l.id, new Map(l.stations.map((s, i) => [s, i]))]));
// one GTFS stop can stand for two of our stations (e.g. "New Delhi" for both the Yellow Line and
// the Airport Express terminal), so a stop may resolve to a twin within 400 m on the right line
const byId = new Map(stations.map((st) => [st.id, st]));
const twins = (id: string) => [id, ...stations.filter((o) => o.id !== id && metres(o.coords, byId.get(id)!.coords) < 400).map((o) => o.id)];
/** the line on which two consecutive stops sit closest together (gap ≤ 5 allows for stations opened since) */
function lineFor(a: string, b: string, prefer?: string) {
  let best: { line: string; gap: number; a: string; b: string } | null = null;
  for (const l of lines) {
    const ix = indexIn.get(l.id)!;
    for (const ta of twins(a))
      for (const tb of twins(b)) {
        const ia = ix.get(ta), ib = ix.get(tb);
        if (ia === undefined || ib === undefined || ia === ib) continue;
        // stay on the line the trip is already on when a pair sits on two lines (Karkarduma–Anand Vihar)
        const gap = Math.abs(ia - ib) + (ta !== a || tb !== b ? 0.5 : 0) + (prefer && l.id !== prefer ? 0.25 : 0);
        if (gap <= 5 && (!best || gap < best.gap)) best = { line: l.id, gap, a: ta, b: tb };
      }
  }
  return best;
}

type Pattern = { line: string; dir: 0 | 1; stops: number[]; arr: number[]; dep: number[]; towards: string };
const patterns: Pattern[] = [];
const patternKey = new Map<string, number>();
const trips: [number, number][] = [];
let stretches = 0, droppedPairs = 0;
const dropped = new Map<string, number>();

for (const [tripId, list] of tripStops) {
  const trace = process.env.DEBUG_TRIP === tripId;
  (list as (Stop & { seq: number })[]).sort((a, b) => a.seq - b.seq); // "towards" = where the whole trip ends
  // cut into stretches that stay on one of our lines
  let cur: { line: string; stops: Stop[] } | null = null;
  const flush = () => {
    if (!cur || cur.stops.length < 2) return;
    const ix = indexIn.get(cur.line)!;
    const idx = cur.stops.map((s) => ix.get(s.st)!);
    const dir: 0 | 1 = idx[idx.length - 1] > idx[0] ? 0 : 1;
    if (idx.some((v, i) => i > 0 && (dir === 0 ? v <= idx[i - 1] : v >= idx[i - 1]))) {
      if (process.env.DEBUG) console.log("not monotonic:", cur.line, cur.stops.map((x) => x.st).join(","));
      return;
    }
    const t0 = cur.stops[0].arr;
    const round = (x: number) => Math.round((x - t0) * 100) / 100;
    const p: Pattern = { line: cur.line, dir, stops: idx, arr: cur.stops.map((s) => round(s.arr)), dep: cur.stops.map((s) => round(s.dep)), towards: list[list.length - 1].st };
    const key = JSON.stringify(p);
    let k = patternKey.get(key);
    if (k === undefined) {
      k = patterns.push(p) - 1;
      patternKey.set(key, k);
    }
    trips.push([k, Math.round(t0 * 100) / 100]);
    stretches++;
  };
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i], b = list[i + 1];
    const hit = lineFor(a.st, b.st, cur?.line);
    if (trace) console.log(a.st, "→", b.st, hit?.line, hit?.gap);
    const line = hit?.line;
    if (!hit || !line) {
      droppedPairs++;
      if (process.env.DEBUG) dropped.set(`${a.st} → ${b.st}`, (dropped.get(`${a.st} → ${b.st}`) ?? 0) + 1);
      flush();
      cur = null;
      continue;
    }
    const A = { ...a, st: hit.a }, B = { ...b, st: hit.b };
    if (cur && cur.line === line && cur.stops[cur.stops.length - 1].st === A.st) cur.stops.push(B);
    else {
      flush();
      cur = { line, stops: [A, B] };
    }
  }
  flush();
}
trips.sort((a, b) => a[1] - b[1]);

const perLine: Record<string, number> = {};
for (const [k] of trips) perLine[patterns[k].line] = (perLine[patterns[k].line] ?? 0) + 1;
const out = {
  meta: {
    source: "DMRC static GTFS, Delhi Transport Stack (\"Delhi Metro: Static Data\")",
    sourceUrl: "https://delhi.transportstack.in/data-services/datadetails/2",
    feedCalendar: "2019-01-01 to 2025-12-31 (weekday service used every day)",
    builtAt: new Date().toISOString().slice(0, 10),
    note: "Scheduled times, not live positions. Stops were matched to current stations; stations opened after the feed have no scheduled trains.",
  },
  patterns,
  trips,
};
writeFileSync(join(ROOT, "assets/data/timetable.json"), JSON.stringify(out));
console.log({ gtfsTrips: tripStops.size, stretches, patterns: patterns.length, droppedPairs, perLine, unmatchedStops: unmatched.length });
console.log("unmatched:", unmatched.join(" · "));
if (process.env.DEBUG) console.log([...dropped].sort((a, b) => b[1] - a[1]).slice(0, 25));
