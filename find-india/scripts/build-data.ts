/**
 * Builds the offline Delhi Metro dataset from OpenStreetMap (Overpass API).
 *
 *   node scripts/build-data.ts            # uses cached Overpass response if present
 *   node scripts/build-data.ts --refresh  # re-downloads from Overpass
 *
 * Outputs: assets/data/lines.json, stations.json, gates.json, landmarks.json,
 * plus assets/data/report.json listing anything that looks incomplete in OSM.
 *
 * Data © OpenStreetMap contributors, available under the ODbL.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDmrc, resolveCode } from "./dmrc.ts";
import { DMRC_CODE_TO_STATION, GATE_SECTION_OVERRIDES, GATE_SUPPLEMENTS, SOURCES, STATION_ALIASES, type Confidence } from "./gate-sources.ts";
import { LANDMARKS } from "./landmarks.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "assets/data");
const CACHE = join(ROOT, "scripts/.cache/overpass.json");
const DMRC_WORKBOOK = join(ROOT, "scripts/sources/dmrc-gate-locations.xlsx");
const BBOX = "28.3,76.8,28.95,77.6"; // Delhi NCR
const ENDPOINT = "https://overpass-api.de/api/interpreter";

// Official out-of-system interchanges (skywalks) that OSM does not model as one station
const MANUAL_WALK_LINKS: { a: string; b: string; metres: number; note: string; sources: (keyof typeof SOURCES)[] }[] = [
  { a: "dhaula-kuan", b: "durgabai-deshmukh-south-campus", metres: 1200, note: "1.2 km skywalk with travelators", sources: ["duacSkywalk"] },
];

const QUERY = `
[out:json][timeout:180];
rel["route"="subway"]["network"="Delhi Metro"]->.routes;
.routes out body;
node(r.routes)->.rn; .rn out body;
way(r.routes)["railway"]->.rw; .rw out geom;
rel(bn.rn)["public_transport"="stop_area"]->.sa;
.sa out body;
node(r.sa)->.san; .san out body;
nwr["railway"="station"](${BBOX}); out tags center;
node["railway"="subway_entrance"](${BBOX}); out body;
`;

// ---------- types ----------
type Tags = Record<string, string>;
type El = {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  geometry?: { lat: number; lon: number }[];
  tags?: Tags;
  members?: { type: string; ref: number; role: string }[];
};
type LatLon = [number, number];

// ---------- helpers ----------
const R = 6371000;
export function dist(a: LatLon, b: LatLon) {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const pos = (e: El): LatLon | null =>
  e.lat != null ? [e.lat, e.lon!] : e.center ? [e.center.lat, e.center.lon] : null;
const round = (n: number) => Math.round(n * 1e5) / 1e5;

/** Display name: strip "Metro Station", "(Blue Line)" suffixes, tidy spacing around dashes. */
function cleanName(raw: string) {
  return raw
    .replace(/\s*\((?:[A-Za-z ]+ Line|Metro)\)\s*/gi, " ")
    .replace(/\s+metro station$/i, "")
    .replace(/\s*-\s*/g, " - ")
    .replace(/\s+/g, " ")
    .trim();
}
const norm = (s: string) => cleanName(s).toLowerCase().replace(/[^a-z0-9]/g, "");
const slug = (s: string) => cleanName(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function simplify(pts: LatLon[], tol = 12): LatLon[] {
  if (pts.length < 3) return pts;
  // Douglas–Peucker on a local equirectangular projection (metres)
  const k = Math.cos((pts[0][0] * Math.PI) / 180);
  const xy = pts.map(([la, lo]) => [lo * 111320 * k, la * 110540]);
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    const [x1, y1] = xy[s];
    const [x2, y2] = xy[e];
    const L = Math.hypot(x2 - x1, y2 - y1) || 1;
    let max = 0;
    let idx = -1;
    for (let i = s + 1; i < e; i++) {
      const d = Math.abs((y2 - y1) * xy[i][0] - (x2 - x1) * xy[i][1] + x2 * y1 - y2 * x1) / L;
      if (d > max) {
        max = d;
        idx = i;
      }
    }
    if (max > tol && idx > 0) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return pts.filter((_, i) => keep[i]).map(([a, b]) => [round(a), round(b)]);
}

// ---------- fetch ----------
async function load(): Promise<El[]> {
  if (!process.argv.includes("--refresh") && existsSync(CACHE)) {
    console.log("Using cached Overpass response (pass --refresh to re-download)");
    return JSON.parse(readFileSync(CACHE, "utf8")).elements;
  }
  console.log("Querying Overpass API…");
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "find-india-data-build/0.1" },
    body: "data=" + encodeURIComponent(QUERY),
  });
  if (!res.ok) throw new Error(`Overpass ${res.status}: ${await res.text()}`);
  const json = await res.json();
  mkdirSync(dirname(CACHE), { recursive: true });
  writeFileSync(CACHE, JSON.stringify(json));
  return json.elements;
}

// ---------- build ----------
const issues: { kind: string; subject: string; detail: string }[] = [];
const flag = (kind: string, subject: string, detail: string) => issues.push({ kind, subject, detail });

async function main() {
  const byKey = new Map<string, El>();
  // Overpass can return the same element from several statements; keep one copy
  for (const e of await load()) byKey.set(`${e.type}/${e.id}`, { ...byKey.get(`${e.type}/${e.id}`), ...e });
  const els = [...byKey.values()];
  const node = (id: number) => byKey.get(`node/${id}`);

  const routes = els.filter((e) => e.type === "relation" && e.tags?.route === "subway");
  const stopAreas = els.filter((e) => e.type === "relation" && e.tags?.public_transport === "stop_area");

  // --- 1. Station nodes that belong to Delhi Metro ---
  const OTHER = /noida metro|rapid|rrts|indian railways|^ir$|aqua/i;
  const stationEls = els.filter((e) => {
    const t = e.tags ?? {};
    if (t.railway !== "station" || !t.name) return false;
    if (t.network && OTHER.test(t.network)) return false;
    if (t.network && /delhi metro|line$/i.test(t.network)) return true;
    return t.station === "subway" || t.subway === "yes";
  });

  // Group by cleaned name + proximity (<900 m) into physical stations
  type Station = {
    id: string;
    name: string;
    nameHi?: string;
    coords: LatLon;
    osmIds: string[];
    lines: string[];
    interchange: boolean;
  };
  const stations: Station[] = [];
  const osmToStation = new Map<string, Station>();
  for (const e of stationEls) {
    const p = pos(e);
    if (!p) continue;
    const name = cleanName(e.tags!.name);
    let st = stations.find((s) => norm(s.name) === norm(name) && dist(s.coords, p) < 900);
    if (!st) {
      st = { id: slug(name), name, nameHi: e.tags!["name:hi"], coords: p, osmIds: [], lines: [], interchange: false };
      stations.push(st);
    }
    st.osmIds.push(`${e.type}/${e.id}`);
    st.nameHi ??= e.tags!["name:hi"];
    osmToStation.set(`${e.type}/${e.id}`, st);
  }

  // stop_area → station (via any station member)
  const stopAreaStation = new Map<number, Station>();
  for (const sa of stopAreas) {
    for (const m of sa.members ?? []) {
      const st = osmToStation.get(`${m.type}/${m.ref}`);
      if (st) {
        stopAreaStation.set(sa.id, st);
        break;
      }
    }
  }
  const nodeStopArea = new Map<number, number>();
  for (const sa of stopAreas) for (const m of sa.members ?? []) if (m.type === "node") nodeStopArea.set(m.ref, sa.id);

  function stationFor(stopNode: El): Station {
    const sa = nodeStopArea.get(stopNode.id);
    if (sa && stopAreaStation.has(sa)) return stopAreaStation.get(sa)!;
    const p = pos(stopNode)!;
    const nm = stopNode.tags?.name ? norm(stopNode.tags.name) : "";
    const named = stations.filter((s) => nm && norm(s.name) === nm).sort((a, b) => dist(a.coords, p) - dist(b.coords, p))[0];
    if (named && dist(named.coords, p) < 1200) return named;
    const near = [...stations].sort((a, b) => dist(a.coords, p) - dist(b.coords, p))[0];
    if (near && dist(near.coords, p) < 350) {
      flag("stop-matched-by-distance", near.name, `Stop "${stopNode.tags?.name ?? stopNode.id}" has no stop_area; matched to nearest station ${Math.round(dist(near.coords, p))} m away`);
      return near;
    }
    const name = cleanName(stopNode.tags?.name ?? `Stop ${stopNode.id}`);
    flag("station-node-missing", name, `No railway=station node found; using stop position node/${stopNode.id}`);
    const st: Station = { id: slug(name), name, coords: p, osmIds: [`node/${stopNode.id}`], lines: [], interchange: false };
    stations.push(st);
    return st;
  }

  // --- 2. Lines: one per (ref, terminal pair); both directions merged ---
  type Line = {
    id: string;
    ref: string;
    name: string;
    colour: string;
    stations: string[];
    terminals: [string, string];
    shape: LatLon[][];
    osmRelations: number[];
  };
  const lines: Line[] = [];
  for (const r of routes) {
    const t = r.tags!;
    const stopNodes = (r.members ?? [])
      .filter((m) => m.type === "node" && m.role.startsWith("stop"))
      .map((m) => node(m.ref))
      .filter((n): n is El => !!n && !!pos(n));
    if (stopNodes.length < 2) {
      flag("route-without-stops", t.name ?? String(r.id), `relation/${r.id} has <2 stop members`);
      continue;
    }
    const seq: string[] = [];
    for (const n of stopNodes) {
      const st = stationFor(n);
      if (seq[seq.length - 1] !== st.id) seq.push(st.id);
    }
    const baseName = (t.name ?? "").replace(/\s*\(.*$/, "").trim() || `Line ${t.ref}`;
    const key = [t.ref, [seq[0], seq[seq.length - 1]].sort().join("|")].join("#");
    let line = lines.find((l) => (l as any)._key === key);
    const shapeWays = (r.members ?? [])
      .filter((m) => m.type === "way")
      .map((m) => byKey.get(`way/${m.ref}`))
      .filter((w): w is El => !!w?.geometry && /subway|light_rail|rail/.test(w.tags?.railway ?? ""));
    if (!line) {
      line = {
        id: "",
        ref: t.ref ?? "",
        name: baseName,
        colour: (t.colour ?? "#888888").toUpperCase(),
        stations: seq,
        terminals: [seq[0], seq[seq.length - 1]],
        shape: [],
        osmRelations: [],
      };
      (line as any)._key = key;
      (line as any)._ways = new Set<number>();
      lines.push(line);
    } else {
      const rev = [...seq].reverse();
      if (rev.join() !== line.stations.join() && seq.join() !== line.stations.join()) {
        const a = new Set(line.stations), b = new Set(seq);
        const onlyA = [...a].filter((x) => !b.has(x)), onlyB = [...b].filter((x) => !a.has(x));
        flag("direction-mismatch", baseName, `Directions differ. Only one way: ${[...onlyA, ...onlyB].join(", ") || "(order differs)"}`);
        if (seq.length > line.stations.length) {
          line.stations = seq;
          line.terminals = [seq[0], seq[seq.length - 1]];
        }
      }
    }
    line.osmRelations.push(r.id);
    for (const w of shapeWays) {
      if ((line as any)._ways.has(w.id)) continue;
      (line as any)._ways.add(w.id);
      line.shape.push(simplify(w.geometry!.map((g) => [g.lat, g.lon] as LatLon)));
    }
  }
  // ids: "yellow", "blue", "blue-vaishali" (branch) etc.
  const byColourName = new Map<string, Line[]>();
  for (const l of lines) byColourName.set(l.name, [...(byColourName.get(l.name) ?? []), l]);
  for (const [, group] of byColourName) {
    group.sort((a, b) => b.stations.length - a.stations.length);
    group.forEach((l, i) => {
      const base = slug(l.name.replace(/ line$/i, ""));
      if (i === 0) l.id = base;
      else {
        // branch: name it after the terminal not shared with the main line
        const main = new Set(group[0].stations);
        const own = l.terminals.find((s) => !main.has(s)) ?? l.terminals[1];
        l.id = `${base}-${own}`;
        (l as any).branch = true;
      }
    });
  }

  // station → lines
  for (const l of lines) for (const sid of l.stations) {
    const st = stations.find((s) => s.id === sid)!;
    if (!st.lines.includes(l.id)) st.lines.push(l.id);
  }
  const usedStations = stations.filter((s) => s.lines.length > 0);
  for (const s of stations)
    if (!s.lines.length)
      flag(
        "station-not-on-any-route",
        s.name,
        `${s.osmIds.join(", ")} is tagged as a Delhi Metro station but no route stops there. Golden Line (Aerocity–Tughlakabad) stations are under construction; kept out of routing until it opens`
      );
  // de-duplicate ids
  const seen = new Map<string, number>();
  for (const s of usedStations) {
    const n = seen.get(s.id) ?? 0;
    seen.set(s.id, n + 1);
    if (n) {
      flag("duplicate-station-name", s.name, `Two physical stations share this name; second one renamed ${s.id}-${n + 1}`);
      const old = s.id;
      s.id = `${s.id}-${n + 1}`;
      for (const l of lines) l.stations = l.stations.map((x) => (x === old ? s.id : x));
    }
  }
  for (const s of usedStations) s.interchange = s.lines.length > 1;

  // same-colour services that never meet = a gap in the OSM route relations
  for (const [name, group] of byColourName)
    for (const l of group.slice(1))
      if (!l.stations.some((s) => group[0].stations.includes(s)))
        flag("line-split", name, `${l.id} (${l.stations.length} stns) doesn't connect to the main ${name}. This matches DMRC's published network (two separate sections), so it's routed as its own service`);

  // nearby stations with different names = possible walking interchange
  const walkLinks: { a: string; b: string; metres: number; note?: string; sources: string[] }[] = [];
  for (let i = 0; i < usedStations.length; i++)
    for (let j = i + 1; j < usedStations.length; j++) {
      const d = dist(usedStations[i].coords, usedStations[j].coords);
      if (d < 300 && !usedStations[i].lines.some((l) => usedStations[j].lines.includes(l))) {
        walkLinks.push({ a: usedStations[i].id, b: usedStations[j].id, metres: Math.round(d), sources: ["osm"] });
        flag("possible-walking-interchange", `${usedStations[i].name} ↔ ${usedStations[j].name}`, `${Math.round(d)} m apart, different names/lines; linked as a walking transfer`);
      }
    }
  for (const w of MANUAL_WALK_LINKS)
    if (usedStations.some((s) => s.id === w.a) && usedStations.some((s) => s.id === w.b)) walkLinks.push(w);
    else flag("manual-walk-link-missing", `${w.a} ↔ ${w.b}`, "One of the stations wasn't found");

  // --- 3. Gates ---
  type Gate = {
    id: string;
    station: string;
    ref: string | null;
    name?: string;
    /** where the gate leads, in words (from official / guide sources) */
    description?: string;
    coords: LatLon;
    /** true when we only know the station, not the entrance's own position */
    approx: boolean;
    osmId: number | null;
    linkedBy: "stop_area" | "distance" | "override" | "supplement" | "dmrc";
    /** DMRC station-section code the gate is listed under, e.g. "CTST-2" */
    dmrcSection?: string;
    sources: string[];
    confidence: Confidence;
    hours?: string;
    exitOnly?: boolean;
    verifiedOn: string | null;
  };
  const gates: Gate[] = [];
  const entrances = els.filter((e) => e.type === "node" && e.tags?.railway === "subway_entrance");
  let unlinked = 0;
  for (const e of entrances) {
    const p = pos(e)!;
    let st: Station | undefined;
    let linkedBy: Gate["linkedBy"] = "stop_area";
    const sa = nodeStopArea.get(e.id);
    if (sa) st = stopAreaStation.get(sa);
    if (GATE_SECTION_OVERRIDES[e.id]) {
      st = usedStations.find((s) => s.id === GATE_SECTION_OVERRIDES[e.id]);
      linkedBy = "override";
    }
    if (st && !st.lines.length) st = undefined;
    if (!st) {
      linkedBy = "distance";
      const near = [...usedStations].sort((a, b) => dist(a.coords, p) - dist(b.coords, p))[0];
      if (near && dist(near.coords, p) < 350) st = near;
    }
    if (!st) {
      unlinked++;
      continue; // probably belongs to Noida Metro / Rapid Metro / RRTS
    }
    const rawRef = e.tags!.ref ?? e.tags!["ref:gate"] ?? null;
    const ref = rawRef ? rawRef.replace(/^gate\s*(no\.?)?\s*/i, "").trim() : null;
    gates.push({
      id: `${st.id}:${ref ?? "n" + e.id}`,
      station: st.id,
      ref,
      name: e.tags!.name,
      coords: [round(p[0]), round(p[1])],
      approx: false,
      osmId: e.id,
      linkedBy,
      sources: ["osm"],
      confidence: "medium",
      verifiedOn: null,
    });
  }

  // --- 3b. DMRC gate workbook ---
  const dmrcStats = reconcileDmrc();
  function reconcileDmrc() {
    const book = loadDmrc(DMRC_WORKBOOK);
    if (!book) {
      console.log("DMRC workbook not found; skipping (scripts/sources/dmrc-gate-locations.xlsx)");
      return null;
    }
    const stats = { rows: book.gates.length, matched: 0, agreed: 0, enriched: 0, refInferred: 0, added: 0, addedApprox: 0, conflicts: 0, unplaced: 0, droppedPositions: 0, skippedOtherNetworks: 0 };
    const near = (p: [number, number], max: number) =>
      [...usedStations].map((s) => ({ s, d: dist(s.coords, p) })).sort((a, b) => a.d - b.d).filter((x) => x.d < max)[0]?.s;
    // drop a line suffix ("Azadpur 7", "Hauz Khas-8", "Lajpat Nagar Line7") but keep "Sector 15", "Phase-1"
    const variant = (n: string) =>
      norm(
        n
          .replace(/\s*line\s*-?\d+$/i, "")
          .replace(/(?<!sec(?:tor)?\.?|phase|pocket)[\s-]+\d$/i, "")
          .replace(/\bsec(tor)?\b\.?\s*-?/gi, "sector ")
          .replace(/\bisbt\b/gi, "")
      );
    const how = new Map<string, string>();
    // station positions repeated across 3+ codes are placeholders
    const posCount = new Map<string, number>();
    for (const st of book.stations) if (st.coords) posCount.set(st.coords.join(), (posCount.get(st.coords.join()) ?? 0) + 1);

    // DMRC station code → our station
    const codeToStation = new Map<string, Station>();
    for (const st of book.stations) {
      if (st.line === "RMGL") continue; // Rapid Metro Gurugram: separate network
      let hit = DMRC_CODE_TO_STATION[st.code] ? usedStations.find((s) => s.id === DMRC_CODE_TO_STATION[st.code]) : undefined;
      let method = "manual";
      const v = variant(st.name);
      if (!hit) { method = "name"; hit = usedStations.find((s) => variant(s.name) === v || (STATION_ALIASES[s.id]?.aliases ?? []).some((a) => variant(a) === v)); }
      // prefix match only when it's unambiguous and the names are close in length
      if (!hit) {
        method = "name-prefix";
        const c = usedStations.filter((s) => { const w = variant(s.name); return Math.min(v.length, w.length) / Math.max(v.length, w.length) > 0.6 && (w.startsWith(v) || v.startsWith(w)); });
        if (c.length === 1) hit = c[0];
      }
      // by position only when the names share a word: guards against placeholder positions
      if (!hit && st.coords && posCount.get(st.coords.join())! < 3) {
        method = "position";
        const words = (x: string) => new Set(x.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3));
        const cand = near(st.coords, 400);
        const mine = words(st.name);
        if (cand && [...words(cand.name)].some((w) => mine.has(w))) hit = cand;
      }
      if (hit) { codeToStation.set(st.code, hit); how.set(st.code, `${method}: ${st.name} → ${hit.name}`); }
      else flag("dmrc-station-unmatched", `${st.code} ${st.name}`, `DMRC line ${st.line}; no matching station in the OSM data`);
    }
    const known = new Set(book.stations.map((s) => s.code));
    const rmgl = new Set(book.stations.filter((s) => s.line === "RMGL").map((s) => s.code));

    // group DMRC gates per (our station, section, ref)
    type Row = (typeof book.gates)[number] & { station: Station };
    const rows: Row[] = [];
    for (const g of book.gates) {
      const code = resolveCode(g.code, known);
      if (code && rmgl.has(code)) { stats.skippedOtherNetworks++; continue; }
      const manual = DMRC_CODE_TO_STATION[g.code] ?? DMRC_CODE_TO_STATION[g.code.replace(/[\s-]*\d+$/, "")];
      let st = manual ? usedStations.find((s) => s.id === manual) : undefined;
      st ??= code ? codeToStation.get(code) : undefined;
      if (!st && g.coords) st = near(g.coords, 400);
      if (!st) {
        stats.unplaced++;
        flag("dmrc-gate-unplaced", `${g.code} Gate ${g.ref}`, `Workbook row ${g.row} ("${g.location}") couldn't be tied to a station`);
        continue;
      }
      rows.push({ ...g, station: st });
    }
    // positions: implausibly far from the station, or one position repeated for every gate of a section
    const sectionPos = new Map<string, Map<string, number>>();
    for (const r of rows) if (r.coords) {
      const k = r.station.id + "|" + r.code;
      const m = sectionPos.get(k) ?? new Map();
      m.set(r.coords.join(), (m.get(r.coords.join()) ?? 0) + 1);
      sectionPos.set(k, m);
    }
    for (const r of rows) {
      if (!r.coords) continue;
      const d = dist(r.coords, r.station.coords);
      if (d > 600) r.coordNote = `position is ${Math.round(d)} m from ${r.station.name}`;
      else if (sectionPos.get(r.station.id + "|" + r.code)!.get(r.coords.join())! > 1) r.coordNote = "same position given for several gates (station-level)";
      if (r.coordNote) r.coords = null;
    }
    stats.droppedPositions = rows.filter((r) => !r.coords).length;

    for (const r of rows) {
      stats.matched++;
      const here = gates.filter((g) => g.station === r.station.id);
      const section = r.rawCode.replace(/[()]/g, "");
      // a gate already tied to a different DMRC section (e.g. CTST-2 vs CTST-6) is a different gate
      const sameRef = here.filter((g) => g.ref === r.ref && (!g.dmrcSection || g.dmrcSection === section));
      const addSource = (g: Gate) => { if (!g.sources.includes("dmrcGateWorkbook")) g.sources.push("dmrcGateWorkbook"); g.description ??= r.location || undefined; g.dmrcSection ??= r.rawCode.replace(/[()]/g, ""); };
      if (sameRef.length) {
        const located = sameRef.filter((g) => !g.approx);
        if (r.coords && located.length) {
          const best = located.map((g) => ({ g, d: dist(g.coords, r.coords!) })).sort((a, b) => a.d - b.d)[0];
          if (best.d <= 150) {
            addSource(best.g);
            best.g.confidence = "high";
            stats.agreed++;
          } else {
            stats.conflicts++;
            flag("gate-position-conflict", r.station.name, `Gate ${r.ref}: OSM and DMRC positions are ${Math.round(best.d)} m apart (DMRC "${r.location}", workbook row ${r.row}). Kept OSM's position`);
          }
        } else {
          // number agrees; one side has no position to compare
          for (const g of sameRef) addSource(g);
          if (r.coords) for (const g of sameRef.filter((g) => g.approx)) Object.assign(g, { coords: r.coords.map(round), approx: false });
          stats.enriched++;
        }
        continue;
      }
      // an unnumbered OSM entrance right where DMRC puts this gate: give it the number
      const unnumbered = r.coords ? here.filter((g) => !g.ref && !g.approx && dist(g.coords, r.coords!) <= 40) : [];
      if (unnumbered.length === 1) {
        const g = unnumbered[0];
        g.ref = r.ref;
        g.id = `${r.station.id}:${r.ref}`;
        addSource(g);
        g.confidence = "high";
        stats.refInferred++;
        continue;
      }
      gates.push({
        id: `${r.station.id}:${r.ref}`,
        station: r.station.id,
        ref: r.ref,
        description: r.location || undefined,
        coords: (r.coords ?? r.station.coords).map(round) as LatLon,
        approx: !r.coords,
        osmId: null,
        linkedBy: "dmrc",
        dmrcSection: r.rawCode.replace(/[()]/g, ""),
        sources: ["dmrcGateWorkbook"],
        confidence: "medium",
        verifiedOn: null,
      });
      if (r.coords) stats.added++;
      else stats.addedApprox++;
    }
    if (process.argv.includes("--dmrc-matches")) for (const [code, h] of how) if (!h.startsWith("manual") && !h.startsWith("name:")) console.log("  ", code, h);
    return stats;
  }

  // merge gate facts from other sources (never deduplicating on the number alone)
  for (const sup of GATE_SUPPLEMENTS) {
    const st = usedStations.find((s) => s.id === sup.station);
    if (!st) {
      flag("supplement-station-missing", sup.station, `Gate ${sup.ref} supplement refers to an unknown station`);
      continue;
    }
    const matches = gates.filter((g) => g.station === st.id && g.ref === sup.ref);
    const official = sup.sources.some((k) => k.startsWith("dmrc"));
    const extra = { description: sup.description, hours: sup.hours, exitOnly: sup.exitOnly };
    if (matches.length === 1) {
      Object.assign(matches[0], extra, { sources: [...matches[0].sources, ...sup.sources], confidence: official ? "high" : "medium" });
    } else {
      if (matches.length > 1) flag("supplement-ambiguous", st.name, `Gate ${sup.ref} matches ${matches.length} OSM entrances; added as its own record`);
      gates.push({
        id: `${st.id}:${sup.ref}${matches.length ? "-src" : ""}`,
        station: st.id,
        ref: sup.ref,
        ...extra,
        coords: st.coords.map(round) as LatLon,
        approx: true,
        osmId: null,
        linkedBy: "supplement",
        sources: sup.sources,
        confidence: sup.confidence,
        verifiedOn: null,
      });
    }
  }
  // de-dupe gate ids (same ref twice at a station)
  const gateIds = new Map<string, Gate[]>();
  for (const g of gates) gateIds.set(g.id, [...(gateIds.get(g.id) ?? []), g]);
  for (const [id, gs] of gateIds) if (gs.length > 1) {
    const st = usedStations.find((s) => s.id === gs[0].station)!;
    flag("same-gate-number", st.name, `Gate ${gs[0].ref} appears ${gs.length} times (${gs.map((g) => (g.osmId ? `OSM ${g.osmId}` : `DMRC ${g.dmrcSection}`)).join(", ")}). Kept as separate entrances: they may be different station sections or arms of one gate`);
    gs.forEach((g, i) => i && (g.id = `${id}-${String.fromCharCode(97 + i)}`));
  }
  for (const s of usedStations) {
    const gs = gates.filter((g) => g.station === s.id);
    const noRef = gs.filter((g) => !g.ref).length;
    if (!gs.length) flag("no-gates", s.name, "No entrances in OSM or other sources");
    else if (gs.every((g) => g.approx)) flag("gates-position-unknown", s.name, `Gate numbers known from ${[...new Set(gs.flatMap((g) => g.sources))].join(", ")}, but not their positions`);
    else if (noRef) flag("gate-without-number", s.name, `${noRef} of ${gs.length} entrances have no ref (gate number)`);
    else if (gs.length === 1) flag("single-gate", s.name, "Only one entrance mapped; real stations usually have more");
  }

  // --- 4. Landmarks ---
  const withRef = (sid: string) => gates.filter((g) => g.station === sid && g.ref);
  const landmarks = LANDMARKS.map((lm) => {
    const ranked = [...usedStations].sort((a, b) => dist(a.coords, lm.coords) - dist(b.coords, lm.coords));
    const ids = lm.stations ?? [ranked[0].id];
    const candidates = ids.map((id) => {
      const st = usedStations.find((s) => s.id === id);
      if (!st) throw new Error(`Landmark ${lm.name}: station ${id} not found`);
      const own = withRef(st.id);
      // preferred gates (in order) first, then the nearest numbered gate
      const preferred = (lm.gates ?? []).map((r) => own.find((g) => g.ref === r)).filter((g): g is Gate => !!g);
      const nearest = [...own].sort((a, b) => dist(a.coords, lm.coords) - dist(b.coords, lm.coords))[0];
      const gate = preferred[0] ?? nearest;
      if (!gate) flag("landmark-no-gate", lm.name, `${st.name} has no numbered gates`);
      const walk = Math.round(dist(gate && !gate.approx ? gate.coords : st.coords, lm.coords));
      if (walk > 1500) flag("landmark-far-from-metro", lm.name, `${(walk / 1000).toFixed(1)} km straight-line from ${st.name}`);
      return {
        station: st.id,
        gates: (preferred.length ? preferred : gate ? [gate] : []).map((g) => g.id),
        walkMetres: walk,
      };
    });
    return {
      id: slug(lm.name),
      name: lm.name,
      category: lm.category,
      coords: lm.coords,
      station: candidates[0].station,
      gate: gates.find((g) => g.id === candidates[0].gates[0])?.ref ?? null,
      walkMetres: candidates[0].walkMetres,
      candidates,
      ...(lm.note ? { note: lm.note, noteSources: lm.noteSources ?? [] } : {}),
      verified: false,
    };
  });

  // --- 5. Write ---
  mkdirSync(OUT, { recursive: true });
  const outStations = usedStations
    .map(({ id, name, nameHi, coords, lines, interchange }) => ({
      id,
      name,
      ...(nameHi ? { nameHi } : {}),
      ...(STATION_ALIASES[id] ? { aliases: STATION_ALIASES[id].aliases } : {}),
      coords: [round(coords[0]), round(coords[1])],
      lines,
      interchange,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const stById = new Map(usedStations.map((s) => [s.id, s]));
  const outLines = lines.map((l) => ({ id: l.id, ref: l.ref, name: l.name, colour: l.colour, branch: !!(l as any).branch, terminals: l.terminals, stations: l.stations, shape: l.shape, track: buildTrack(l.shape, l.stations.map((id) => stById.get(id)!.coords)), osmRelations: l.osmRelations }));
  const meta = { generated: new Date().toISOString(), source: "OpenStreetMap contributors, via Overpass API", licence: "ODbL 1.0" };
  writeFileSync(join(OUT, "lines.json"), JSON.stringify({ meta, lines: outLines }));
  writeFileSync(join(OUT, "stations.json"), JSON.stringify({ meta, stations: outStations, walkLinks }, null, 1));
  writeFileSync(join(OUT, "gates.json"), JSON.stringify({ meta, sources: SOURCES, gates }, null, 1));
  writeFileSync(join(OUT, "landmarks.json"), JSON.stringify({ meta, landmarks }, null, 1));
  writeFileSync(join(OUT, "report.json"), JSON.stringify({ meta, issues }, null, 1));

  // --- 6. Console summary ---
  console.log(`\nLines (${outLines.length})`);
  for (const l of outLines) {
    const T = (id: string) => outStations.find((s) => s.id === id)!.name;
    console.log(`  ${l.colour}  ${l.id.padEnd(22)} ${String(l.stations.length).padStart(2)} stns  ${T(l.terminals[0])} ↔ ${T(l.terminals[1])}`);
  }
  console.log(`\nStations: ${outStations.length} (${outStations.filter((s) => s.interchange).length} interchanges)`);
  if (dmrcStats) console.log("DMRC workbook:", dmrcStats);
  console.log(`Gates by confidence: ${(["high", "medium", "low"] as const).map((c) => `${c} ${gates.filter((g) => g.confidence === c).length}`).join(", ")}; ${gates.filter((g) => g.approx).length} with approximate position`);
  console.log(`Gates: ${gates.length} linked (${gates.filter((g) => !g.ref).length} without number, ${gates.filter((g) => g.linkedBy === "distance").length} linked by distance); ${unlinked} entrances belong to other networks`);
  console.log(`Landmarks: ${landmarks.length}`);
  const counts = new Map<string, number>();
  for (const i of issues) counts.set(i.kind, (counts.get(i.kind) ?? 0) + 1);
  console.log(`\nIssues → assets/data/report.json`);
  for (const [k, n] of counts) console.log(`  ${k}: ${n}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

/**
 * One ordered polyline per line, terminal to terminal, following the OSM track between stations
 * (for animating trains). The shape ways aren't ordered, so treat them as a graph and take the
 * shortest path between consecutive stations; fall back to a straight segment when the track has a gap.
 */
function buildTrack(shape: LatLon[][], stops: LatLon[]) {
  const key = (p: LatLon) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;
  const pts: LatLon[] = [];
  const idx = new Map<string, number>();
  const adj: Map<number, number>[] = [];
  const node = (p: LatLon) => {
    const k = key(p);
    if (!idx.has(k)) { idx.set(k, pts.length); pts.push(p); adj.push(new Map()); }
    return idx.get(k)!;
  };
  const link = (a: number, b: number) => { if (a === b) return; const d = dist(pts[a], pts[b]); adj[a].set(b, d); adj[b].set(a, d); };
  const ends: number[] = [];
  for (const seg of shape) {
    for (let i = 1; i < seg.length; i++) link(node(seg[i - 1]), node(seg[i]));
    ends.push(node(seg[0]), node(seg[seg.length - 1]));
  }
  // bridge small gaps between way ends
  for (const a of ends) for (const b of ends) if (a < b && !adj[a].has(b) && dist(pts[a], pts[b]) < 80) link(a, b);
  const nearest = (p: LatLon) => {
    let best = -1, bd = Infinity;
    pts.forEach((q, i) => { const d = dist(p, q); if (d < bd) { bd = d; best = i; } });
    return bd < 400 ? best : -1;
  };
  const shortest = (from: number, to: number): number[] | null => {
    const d = new Map([[from, 0]]), prev = new Map<number, number>(), done = new Set<number>();
    while (true) {
      let u = -1, ud = Infinity;
      for (const [n, v] of d) if (!done.has(n) && v < ud) { u = n; ud = v; }
      if (u < 0) return null;
      if (u === to) break;
      done.add(u);
      for (const [v, w] of adj[u]) if (ud + w < (d.get(v) ?? Infinity)) { d.set(v, ud + w); prev.set(v, u); }
    }
    const path = [to];
    while (path[0] !== from) path.unshift(prev.get(path[0])!);
    return path;
  };
  const path: LatLon[] = [stops[0]];
  const stopIdx = [0];
  for (let i = 1; i < stops.length; i++) {
    const a = nearest(stops[i - 1]), b = nearest(stops[i]);
    const seg = a >= 0 && b >= 0 ? shortest(a, b) : null;
    const straight = dist(stops[i - 1], stops[i]);
    let len = 0;
    if (seg) for (let k = 1; k < seg.length; k++) len += dist(pts[seg[k - 1]], pts[seg[k]]);
    if (seg && len < straight * 2 + 300) for (const n of seg.slice(1, -1)) path.push(pts[n]);
    path.push(stops[i]);
    stopIdx.push(path.length - 1);
  }
  return { path: path.map((p) => [round(p[0]), round(p[1])] as LatLon), stops: stopIdx };
}
