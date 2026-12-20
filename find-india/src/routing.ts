import { t } from "./i18n";
import {
  candidateStations,
  formatDistance,
  gateById,
  isOpen,
  landmarkByName,
  LINES,
  WALK_LINKS,
  type Gate,
  type LatLon,
  type Line,
  line,
  nearestGate,
  station,
  walkingMetres,
  walkingMinutes,
} from "./data";

// Costs in "stop equivalents"
const TRANSFER_COST = 4;
const MIN_PER_STOP = 2;
const MIN_PER_CHANGE = 5;

export type Place = { name: string; subtitle?: string; coords: LatLon; kind: "landmark" | "station" | "place" | "pin"; stationId?: string };

export type Ride = {
  kind: "ride";
  line: Line;
  from: string;
  to: string;
  /** stations passed through after boarding, ending with `to` */
  stops: string[];
  towards: string;
};
export type WalkTransfer = { kind: "walk"; from: string; to: string; metres: number; note?: string };
export type Leg = Ride | WalkTransfer;

export type Journey = {
  id: string;
  origin: string;
  dest: string;
  legs: Leg[];
  stops: number;
  changes: number;
  rideMinutes: number;
  /** what the user actually searched for (landmark / place); undefined if they picked a station */
  place?: Place;
  exitGate?: Gate;
  lastMileMetres: number;
  totalMinutes: number;
  /** last-mile tip for this landmark (e.g. "connected on foot to T2") */
  note?: string;
  /** other destination stations that were compared, with their total time */
  alternatives?: { station: string; totalMinutes: number }[];
};

type Node = `${string}|${string}`; // station|line
const key = (s: string, l: string): Node => `${s}|${l}`;

/** adjacency built once */
const adj = new Map<Node, { to: Node; cost: number; walk?: number }[]>();
const add = (a: Node, b: Node, cost: number, walk?: number) => adj.set(a, [...(adj.get(a) ?? []), { to: b, cost, walk }]);
const linesAt = new Map<string, string[]>();
for (const l of LINES) {
  l.stations.forEach((s, i) => {
    linesAt.set(s, [...new Set([...(linesAt.get(s) ?? []), l.id])]);
    if (i > 0) {
      add(key(l.stations[i - 1], l.id), key(s, l.id), 1);
      add(key(s, l.id), key(l.stations[i - 1], l.id), 1);
    }
  });
}
for (const [s, ls] of linesAt) for (const a of ls) for (const b of ls) if (a !== b) add(key(s, a), key(s, b), TRANSFER_COST);
for (const w of WALK_LINKS)
  for (const la of linesAt.get(w.a) ?? [])
    for (const lb of linesAt.get(w.b) ?? []) {
      const c = TRANSFER_COST + 1 + w.metres / 150;
      add(key(w.a, la), key(w.b, lb), c, w.metres);
      add(key(w.b, lb), key(w.a, la), c, w.metres);
    }

export function findRoute(origin: string, dest: string): Leg[] | null {
  if (origin === dest) return [];
  const dist = new Map<Node, number>();
  const prev = new Map<Node, Node>();
  const queue: [number, Node][] = [];
  for (const l of linesAt.get(origin) ?? []) {
    dist.set(key(origin, l), 0);
    queue.push([0, key(origin, l)]);
  }
  let end: Node | null = null;
  while (queue.length) {
    queue.sort((a, b) => a[0] - b[0]);
    const [d, n] = queue.shift()!;
    if (d > (dist.get(n) ?? Infinity)) continue;
    if (n.startsWith(dest + "|")) {
      end = n;
      break;
    }
    for (const e of adj.get(n) ?? []) {
      const nd = d + e.cost;
      if (nd < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, nd);
        prev.set(e.to, n);
        queue.push([nd, e.to]);
      }
    }
  }
  if (!end) return null;
  const path: Node[] = [end];
  while (prev.has(path[0])) path.unshift(prev.get(path[0])!);

  // compress the node path into legs
  const legs: Leg[] = [];
  for (let i = 1; i < path.length; i++) {
    const [s0, l0] = path[i - 1].split("|");
    const [s1, l1] = path[i].split("|");
    if (s0 !== s1 && l0 !== l1) {
      const w = WALK_LINKS.find((x) => (x.a === s0 && x.b === s1) || (x.a === s1 && x.b === s0))!;
      legs.push({ kind: "walk", from: s0, to: s1, metres: w.metres, note: w.note });
    } else if (s0 !== s1) {
      const last = legs[legs.length - 1];
      if (last?.kind === "ride" && last.line.id === l0 && last.to === s0) {
        last.to = s1;
        last.stops.push(s1);
      } else legs.push({ kind: "ride", line: line(l0), from: s0, to: s1, stops: [s1], towards: "" });
    }
  }
  for (const leg of legs)
    if (leg.kind === "ride") {
      const st = leg.line.stations;
      leg.towards = st.indexOf(leg.to) > st.indexOf(leg.from) ? st[st.length - 1] : st[0];
    }
  return legs;
}

export function planJourney(origin: string, dest: string, place?: Place, now = new Date()): Journey | null {
  const legs = findRoute(origin, dest);
  if (!legs) return null;
  const rides = legs.filter((l): l is Ride => l.kind === "ride");
  const walks = legs.filter((l): l is WalkTransfer => l.kind === "walk");
  const stops = rides.reduce((n, r) => n + r.stops.length, 0);
  const changes = Math.max(0, rides.length - 1);
  const rideMinutes =
    stops * MIN_PER_STOP + changes * MIN_PER_CHANGE + walks.reduce((m, w) => m + walkingMinutes(w.metres), 0);
  const target = place?.coords ?? station(dest).coords;
  const landmark = place?.kind === "landmark" ? landmarkByName.get(place.name) : undefined;
  // a landmark's preferred exits come first (skipping any closed right now), else the nearest gate
  const preferred = landmark?.candidates
    .find((c) => c.station === dest)
    ?.gates.map((id) => gateById.get(id)!)
    .find((g) => g && isOpen(g, now));
  const exitGate = preferred ?? nearestGate(dest, target, now);
  const from = exitGate && !exitGate.approx ? exitGate.coords : station(dest).coords;
  const lastMileMetres = place && place.kind !== "station" ? walkingMetres(from, target) : 0;
  return {
    id: `${origin}>${dest}>${place?.name ?? ""}`,
    origin,
    dest,
    legs,
    stops,
    changes,
    rideMinutes,
    place,
    exitGate,
    lastMileMetres,
    totalMinutes: rideMinutes + (lastMileMetres ? walkingMinutes(lastMileMetres) : 0),
    note: landmark?.note,
  };
}

/** Destination stations to compare for a place: a landmark's curated list, else the nearest (plus near-ties). */
export function destinationCandidates(place: Place): string[] {
  if (place.stationId) return [place.stationId];
  const lm = place.kind === "landmark" ? landmarkByName.get(place.name) : undefined;
  return lm ? lm.candidates.map((c) => c.station) : candidateStations(place.coords);
}

/** Plan to every candidate station and keep the quickest door-to-door option. */
export function planBest(origin: string, place: Place): Journey | null {
  const options = destinationCandidates(place)
    .map((d) => planJourney(origin, d, place))
    .filter((j): j is Journey => !!j)
    .sort((a, b) => a.totalMinutes - b.totalMinutes);
  if (!options.length) return null;
  return { ...options[0], alternatives: options.slice(1).map((o) => ({ station: o.dest, totalMinutes: o.totalMinutes })) };
}

// ---------- sign cards: one instruction per card, always naming the real sign wording ----------
export type CardKind = "enter" | "platform" | "ride" | "change" | "walk-transfer" | "exit" | "walk" | "arrive";
export type SignCard = {
  kind: CardKind;
  /** exact words printed on the sign */
  sign: string;
  /** smaller line printed under the main sign text, e.g. "Towards Dwarka Sector 21" */
  signSub?: string;
  /** "Follow signs" | "Platform sign" | "Get off at" | "Exit sign" … */
  eyebrow: string;
  sentence: string;
  colour: string;
  /** station the user is in while this card is shown */
  at: string;
  ride?: Ride;
};

export function signCards(j: Journey): SignCard[] {
  const cards: SignCard[] = [];
  j.legs.forEach((leg, i) => {
    if (leg.kind === "walk") {
      const next = j.legs[i + 1];
      const nextLine = next?.kind === "ride" ? next.line : undefined;
      cards.push({
        kind: "walk-transfer",
        eyebrow: t("card_walkx_eyebrow"),
        sign: nextLine ? nextLine.name : station(leg.to).name,
        sentence:
          (nextLine
            ? t("card_walkx_line", { m: leg.metres, station: station(leg.to).name, line: nextLine.name })
            : t("card_walkx", { m: leg.metres, station: station(leg.to).name })) + (leg.note ? ` ${t("card_walkx_note", { note: leg.note })}` : ""),
        colour: nextLine?.colour ?? "#717171",
        at: leg.from,
      });
      return;
    }
    const towards = station(leg.towards).name;
    const prev = j.legs[i - 1];
    if (prev?.kind === "walk") {
      // the walk card already said "follow <line> signs"; go straight to the platform
      cards.push({
        kind: "platform",
        eyebrow: t("card_platform_eyebrow"),
        sign: `Towards ${towards}`,
        sentence: t("card_platform"),
        colour: leg.line.colour,
        at: leg.from,
      });
    } else if (i === 0) {
      cards.push({
        kind: "enter",
        eyebrow: t("card_enter_eyebrow"),
        sign: leg.line.name,
        sentence: t("card_enter", { station: station(leg.from).name, line: leg.line.name }),
        colour: leg.line.colour,
        at: leg.from,
      });
      cards.push({
        kind: "platform",
        eyebrow: t("card_platform_eyebrow"),
        sign: `Towards ${towards}`,
        sentence: t("card_platform"),
        colour: leg.line.colour,
        at: leg.from,
      });
    } else {
      cards.push({
        kind: "change",
        eyebrow: t("card_change_eyebrow"),
        sign: leg.line.name,
        signSub: `Towards ${towards}`,
        sentence: t("card_change", { station: station(leg.from).name, line: leg.line.name, towards }),
        colour: leg.line.colour,
        at: leg.from,
      });
    }
    const n = leg.stops.length;
    cards.push({
      kind: "ride",
      eyebrow: n === 1 ? t("card_ride_eyebrow1") : t("card_ride_eyebrow", { n }),
      sign: station(leg.to).name,
      sentence: t(n === 1 ? "card_ride1" : "card_ride", { n, min: n * MIN_PER_STOP, station: station(leg.to).name }),
      colour: leg.line.colour,
      at: leg.from,
      ride: leg,
    });
  });

  const dest = station(j.dest);
  const lastColour = [...j.legs].reverse().find((l): l is Ride => l.kind === "ride")?.line.colour ?? "#222222";
  const forWhat = j.place && j.place.kind !== "station" ? j.place.name : undefined;
  const g = j.exitGate;
  const gate = g?.ref;
  let exitSentence: string;
  if (!gate) exitSentence = j.note ?? t("card_exit_unknown", { station: dest.name, place: forWhat ?? t("mainRoad") });
  else {
    exitSentence = g.description
      ? t("card_exit_desc", { gate, desc: g.description })
      : forWhat
        ? t("card_exit_for", { gate, place: forWhat })
        : t("card_exit", { gate });
    if (g.hours) exitSentence += ` ${t("card_exit_hours", { hours: g.hours.replace("-", "–") })}`;
    if (g.confidence === "low") exitSentence += ` ${t("card_exit_lowconf")}`;
  }
  cards.push({
    kind: "exit",
    eyebrow: t("card_exit_eyebrow"),
    sign: gate ? `Gate ${gate}` : "Exit",
    sentence: exitSentence,
    colour: lastColour,
    at: dest.id,
  });
  const noteUsed = !gate && !!j.note;
  if (forWhat && (j.lastMileMetres > 60 || (j.note && !noteUsed))) {
    const far = j.lastMileMetres > 2500;
    const dist = formatDistance(j.lastMileMetres);
    const min = walkingMinutes(j.lastMileMetres);
    cards.push({
      kind: "walk",
      eyebrow: far ? t("card_auto_eyebrow") : t("card_walk_eyebrow"),
      sign: forWhat,
      sentence:
        j.note && !noteUsed
          ? `${j.note} ${t("card_walk", { dist, min })}`
          : far
            ? t("card_auto", { place: forWhat, dist })
            : j.lastMileMetres > 1200
              ? t("card_walk_long", { dist, min })
              : t("card_walk", { dist, min }),
      colour: "#222222",
      at: dest.id,
    });
  }
  return cards;
}

export const MINUTES_PER_STOP = MIN_PER_STOP;
