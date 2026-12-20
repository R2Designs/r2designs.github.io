import { LANDMARKS, STATIONS, type LatLon } from "./data";
import type { Place } from "./routing";

const fold = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();

function score(name: string, q: string) {
  const n = fold(name);
  if (n === q) return 100;
  if (n.startsWith(q)) return 80;
  if (n.split(" ").some((w) => w.startsWith(q))) return 60;
  if (n.includes(q)) return 40;
  return 0;
}

/** Offline search over bundled landmarks and stations. */
export function searchLocal(query: string) {
  const q = fold(query);
  if (!q) return { landmarks: [], stations: [] };
  const landmarks: Place[] = LANDMARKS.map((l) => ({ l, s: score(l.name, q) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 4)
    .map(({ l }) => ({ name: l.name, subtitle: l.category, coords: l.coords, kind: "landmark" }));
  const stations: Place[] = STATIONS.map((st) => ({ st, s: Math.max(score(st.name, q), ...(st.aliases ?? []).map((a) => score(a, q) - 5)) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.st.name.length - b.st.name.length)
    .slice(0, 5)
    .map(({ st }) => ({
      name: st.name,
      subtitle: st.aliases?.find((a) => score(a, q) > 0 && score(st.name, q) === 0) ? `Also called ${st.aliases.find((a) => score(a, q) > 0)}` : undefined,
      coords: st.coords,
      kind: "station",
      stationId: st.id,
    }));
  return { landmarks, stations };
}

// Online place search (Photon, built on OpenStreetMap data), restricted to Delhi NCR.
const BBOX = "76.8,28.35,77.6,28.95";
type PhotonFeature = { geometry: { coordinates: [number, number] }; properties: Record<string, string> };
const describe = (p: Record<string, string>) =>
  [p.street, p.district ?? p.locality, p.city].filter((x, i, a) => x && a.indexOf(x) === i).join(", ");

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&bbox=${BBOX}&limit=6&lang=en`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(String(res.status));
  const json = (await res.json()) as { features: PhotonFeature[] };
  return json.features
    .filter((f) => f.properties.name)
    .map((f) => ({
      name: f.properties.name,
      subtitle: describe(f.properties) || f.properties.osm_value?.replace(/_/g, " "),
      coords: [f.geometry.coordinates[1], f.geometry.coordinates[0]] as LatLon,
      kind: "place" as const,
    }));
}

export async function reverseGeocode(p: LatLon): Promise<string | null> {
  try {
    const res = await fetch(`https://photon.komoot.io/reverse?lat=${p[0]}&lon=${p[1]}&lang=en`);
    const json = (await res.json()) as { features: PhotonFeature[] };
    const f = json.features[0]?.properties;
    return f ? f.name ?? f.street ?? f.district ?? null : null;
  } catch {
    return null;
  }
}
