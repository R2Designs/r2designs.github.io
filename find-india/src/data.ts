import gatesJson from "../assets/data/gates.json";
import landmarksJson from "../assets/data/landmarks.json";
import linesJson from "../assets/data/lines.json";
import reportJson from "../assets/data/report.json";
import stationsJson from "../assets/data/stations.json";

export type LatLon = [number, number];
export type Line = {
  id: string;
  ref: string;
  name: string;
  colour: string;
  branch: boolean;
  terminals: [string, string];
  stations: string[];
  shape: LatLon[][];
  /** ordered terminal-to-terminal polyline along the track; stops[i] indexes path for stations[i] */
  track: { path: LatLon[]; stops: number[] };
};
export type Station = { id: string; name: string; nameHi?: string; aliases?: string[]; coords: LatLon; lines: string[]; interchange: boolean };
export type Confidence = "high" | "medium" | "low";
export type Gate = {
  id: string;
  station: string;
  ref: string | null;
  name?: string;
  description?: string;
  coords: LatLon;
  /** only the station's position is known, not the entrance's */
  approx: boolean;
  sources: string[];
  confidence: Confidence;
  hours?: string;
  exitOnly?: boolean;
  verifiedOn: string | null;
};
export type SourceInfo = { name: string; url: string; retrieved: string; note?: string };
export type Landmark = {
  id: string;
  name: string;
  category: string;
  coords: LatLon;
  station: string;
  gate: string | null;
  walkMetres: number;
  candidates: { station: string; gates: string[]; walkMetres: number }[];
  note?: string;
  noteSources?: string[];
  verified: boolean;
};
export type WalkLink = { a: string; b: string; metres: number; note?: string; sources: string[] };
export type Issue = { kind: string; subject: string; detail: string };

export const LINES = linesJson.lines as unknown as Line[];
export const STATIONS = stationsJson.stations as unknown as Station[];
export const WALK_LINKS = stationsJson.walkLinks as WalkLink[];
export const GATES = gatesJson.gates as unknown as Gate[];
export const SOURCES = gatesJson.sources as Record<string, SourceInfo>;
export const sourceName = (k: string) => (k === "osm" ? "OpenStreetMap" : SOURCES[k]?.name ?? k);
export const LANDMARKS = landmarksJson.landmarks as unknown as Landmark[];
export const ISSUES = reportJson.issues as Issue[];
export const DATA_META = linesJson.meta;

export const lineById = new Map(LINES.map((l) => [l.id, l]));
export const stationById = new Map(STATIONS.map((s) => [s.id, s]));
export const gateById = new Map(GATES.map((g) => [g.id, g]));
export const landmarkByName = new Map(LANDMARKS.map((l) => [l.name, l]));
export const gatesByStation = new Map<string, Gate[]>();
for (const g of GATES) gatesByStation.set(g.station, [...(gatesByStation.get(g.station) ?? []), g]);
for (const gs of gatesByStation.values())
  gs.sort((a, b) => (a.ref ?? "zz").localeCompare(b.ref ?? "zz", undefined, { numeric: true }));

export const station = (id: string) => stationById.get(id)!;
export const line = (id: string) => lineById.get(id)!;
/** "Blue Line" — the words printed on the signs. */
export const lineSign = (l: Line) => l.name;

export function distance(a: LatLon, b: LatLon) {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b[0] - a[0]) / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(r(b[1] - a[1]) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}
/** Straight-line distance × 1.3 ≈ street walking distance in Delhi. */
export const walkingMetres = (a: LatLon, b: LatLon) => Math.round(distance(a, b) * 1.3);
export const walkingMinutes = (m: number) => Math.max(1, Math.round(m / 75));

export function nearestStations(p: LatLon, n = 3) {
  return STATIONS.map((s) => ({ station: s, metres: distance(s.coords, p) }))
    .sort((a, b) => a.metres - b.metres)
    .slice(0, n);
}

/** Is the gate open at this moment (for gates with published hours)? */
export function isOpen(g: Gate, now = new Date()) {
  if (!g.hours) return true;
  const [a, b] = g.hours.split("-").map((t) => t.split(":").map(Number));
  const m = now.getHours() * 60 + now.getMinutes();
  return m >= a[0] * 60 + a[1] && m < b[0] * 60 + b[1];
}

/** Closest open, numbered gate of a station to a point; entrances with a known position win ties. */
export function nearestGate(stationId: string, p: LatLon, now = new Date()): Gate | undefined {
  const gs = (gatesByStation.get(stationId) ?? []).filter((g) => isOpen(g, now));
  const pool = gs.some((g) => g.ref) ? gs.filter((g) => g.ref) : gs;
  const score = (g: Gate) => distance(g.coords, p) + (g.approx ? 250 : 0);
  return [...pool].sort((a, b) => score(a) - score(b))[0];
}

/** Stations worth comparing for a destination: the nearest, plus any almost as close. */
export function candidateStations(p: LatLon): string[] {
  const near = nearestStations(p, 4);
  return near.filter((n) => n.metres <= near[0].metres + 300).map((n) => n.station.id);
}

export function formatDistance(m: number) {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}
