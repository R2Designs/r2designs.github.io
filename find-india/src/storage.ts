import type { Place } from "./routing";

export type Recent = { origin: string; dest: string; place?: Place; at: number };
const KEY = "fi:recents";

export function loadRecents(): Recent[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}
export function saveRecent(r: Omit<Recent, "at">) {
  const id = (x: Omit<Recent, "at">) => `${x.origin}>${x.dest}>${x.place?.name ?? ""}`;
  const list = [{ ...r, at: Date.now() }, ...loadRecents().filter((x) => id(x) !== id(r))].slice(0, 6);
  localStorage.setItem(KEY, JSON.stringify(list));
  return list;
}
