// Reads DMRC's "Delhi Metro: Gate Locations" workbook (Delhi Transport Stack, dataset 3)
// and cleans it up. The workbook is hand-filled, so:
//  - a blank station code means "same station as the row above" (merged cells)
//  - station codes on gate rows carry suffixes ("CTST-2", "BCGN L-8", "INA  7")
//  - coordinates come as decimals with N/E, degree signs, DMS, or junk; some are placeholders
//    copied across stations. Bad positions are dropped; the gate's description is still kept.
import { existsSync } from "node:fs";
import { readXlsx } from "./xlsx.ts";

export type LatLon = [number, number];
export type DmrcStation = { code: string; line: string; name: string; commercialName?: string; coords: LatLon | null };
export type DmrcGate = { code: string; rawCode: string; ref: string; location: string; coords: LatLon | null; coordNote?: string; row: number };

/** "28.7445508N", "28.630863°N", "28˚38'33''N", "28.6364 N" → number; junk → null */
export function parseCoord(raw: string | undefined): number | null {
  if (!raw) return null;
  const s = raw.trim().replace(/[NnEe]$/, "").trim();
  const dec = s.match(/^(\d{2}\.\d{2,})\s*°?$/);
  if (dec) return Number(dec[1]);
  const dms = s.match(/^(\d{2})\s*[˚°º]\s*(\d{1,2})\s*['′]\s*(\d{1,2}(?:\.\d+)?)\s*(?:''|"|″)?$/);
  if (dms) return Number(dms[1]) + Number(dms[2]) / 60 + Number(dms[3]) / 3600;
  return null;
}

const inDelhiNcr = ([la, lo]: LatLon) => la > 28.3 && la < 28.95 && lo > 76.8 && lo < 77.6;

export function loadDmrc(path: string) {
  if (!existsSync(path)) return null;
  const book = readXlsx(path);
  const stRows = book.get("stations") ?? [];
  const gtRows = book.get("gates") ?? [];

  const stations: DmrcStation[] = [];
  for (const r of stRows.slice(1)) {
    const code = (r[1] ?? "").trim();
    if (!code) continue;
    const la = parseCoord(r[5]);
    const lo = parseCoord(r[6]);
    const coords: LatLon | null = la != null && lo != null && inDelhiNcr([la, lo]) ? [la, lo] : null;
    stations.push({ code, line: (r[0] ?? "").trim(), name: (r[2] ?? "").trim(), commercialName: (r[7] ?? "").trim() || undefined, coords });
  }

  const gates: DmrcGate[] = [];
  let current = "";
  gtRows.slice(1).forEach((r, i) => {
    const rawCode = (r[0] ?? "").trim();
    if (rawCode) current = rawCode;
    const name = (r[1] ?? "").trim();
    const ref = name.match(/gate\s*(?:no)?\.?\s*-?\s*(\d+[A-Z]?)/i)?.[1];
    if (!current || !ref) return;
    const la = parseCoord(r[3]);
    const lo = parseCoord(r[4]);
    let coords: LatLon | null = la != null && lo != null ? [la, lo] : null;
    let coordNote: string | undefined;
    if (!coords) coordNote = `unreadable position "${r[3] ?? ""}, ${r[4] ?? ""}"`;
    else if (!inDelhiNcr(coords)) {
      coordNote = `position ${coords.join(", ")} is outside Delhi NCR`;
      coords = null;
    }
    gates.push({ code: current, rawCode: rawCode || `(${current})`, ref, location: tidy(r[2] ?? ""), coords, coordNote, row: i + 2 });
  });

  // a position copied onto gates of 3+ different stations is a placeholder, not a gate
  const byPos = new Map<string, Set<string>>();
  for (const g of gates) if (g.coords) byPos.set(g.coords.join(), (byPos.get(g.coords.join()) ?? new Set()).add(g.code));
  for (const g of gates)
    if (g.coords && byPos.get(g.coords.join())!.size >= 3) {
      g.coordNote = `placeholder position ${g.coords.join(", ")} (used at ${byPos.get(g.coords.join())!.size} stations)`;
      g.coords = null;
    }
  return { stations, gates };
}

/** Sentence-case the shouty entries and fix the common typo, keep the rest as DMRC wrote it. */
function tidy(s: string) {
  let t = s.replace(/\s+/g, " ").replace(/\bTodards\b/gi, "Towards").trim();
  if (t && t === t.toUpperCase()) t = t.toLowerCase().replace(/(^|[\s,(/-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
  return t;
}

/**
 * Gate rows use variants of the station code. Try, in order: exact; without a trailing line
 * suffix ("CTST-2", "BCGN L-8", "KJMD8", "INA  7"); then the manual table.
 */
export const CODE_ALIASES: Record<string, string> = {};
export function resolveCode(raw: string, known: Set<string>): string | null {
  const c = raw.trim();
  if (known.has(c)) return c;
  if (CODE_ALIASES[c]) return CODE_ALIASES[c];
  const stripped = c.replace(/[\s-]*(?:L-?)?\d+$/i, "").trim();
  if (known.has(stripped)) return stripped;
  const upper = stripped.toUpperCase();
  if (known.has(upper)) return upper;
  return null;
}
