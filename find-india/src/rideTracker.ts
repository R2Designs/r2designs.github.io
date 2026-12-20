// Works out where you are on a metro ride, from the best source available at the time:
//
// 1. GPS (elevated and at-grade track): the fix is snapped onto this line's track, which gives the
//    exact position between stations. While GPS is fresh it's the source of truth, and if the train
//    sits still between two stations we say it's being held.
// 2. Motion (underground, where there's no GPS): the phone feels the train. Moving trains shake;
//    a train standing at a platform is very still. A still spell of 12 s or more after at least
//    35 s of moving counts as arriving at the next station. Shorter pauses (signals, slowing down)
//    don't count, so the count can lag but shouldn't run ahead.
// 3. The DMRC timetable: run times between stations, used only when neither of the above has
//    anything to say. Shown as an estimate.
//
// The rider can still nudge the count either way; a nudge resets every source to that station.
import { useCallback, useEffect, useRef, useState } from "react";
import type { LatLon } from "./data";
import type { Ride } from "./routing";
import { MINUTES_PER_STOP } from "./routing";
import { hopMinutes } from "./sim";

export type RideSource = "gps" | "motion" | "timetable";
export type RideState = {
  /** stations passed since boarding (0 = still at the boarding station; stops.length = arrived) */
  passed: number;
  /** progress between `passed` and the next station, 0..1 (GPS only; otherwise from the timetable) */
  between: number;
  source: RideSource;
  /** the train has been standing still between stations for a while */
  held: boolean;
  /** minutes to the destination, from scheduled run times */
  etaMin: number;
  /** last GPS fix, when there is a fresh one */
  gps: LatLon | null;
  /** motion sensing is running (permission granted and events arriving) */
  motionOn: boolean;
};

const GPS_FRESH_MS = 30_000;
const STILL_S = 12; // a stop at a platform lasts at least this long
const MOVING_S = 35; // ... and needs this much running since the last stop
const HELD_S = 75; // standing still between stations this long = held at a signal

const toRad = Math.PI / 180;
const xy = (p: LatLon, lat0: number): [number, number] => [p[1] * 111320 * Math.cos(lat0 * toRad), p[0] * 110540];

/** fractional station index along the ride for a GPS fix, and how far off the track it is (metres) */
function snap(leg: Ride, p: LatLon): { at: number; off: number } | null {
  const { path, stops } = leg.line.track;
  const ids = [leg.from, ...leg.stops];
  const idx = ids.map((id) => leg.line.stations.indexOf(id));
  if (idx.some((i) => i < 0)) return null;
  const lat0 = p[0];
  const P = xy(p, lat0);
  const pts = path.map((q) => xy(q, lat0));
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const along = idx.map((i) => cum[stops[i]]);
  const lo = Math.min(...idx.map((i) => stops[i])), hi = Math.max(...idx.map((i) => stops[i]));
  let best = { d: Infinity, s: 0 };
  for (let i = Math.max(0, lo); i < Math.min(pts.length - 1, hi); i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
    const f = Math.max(0, Math.min(1, ((P[0] - ax) * dx + (P[1] - ay) * dy) / L));
    const d = Math.hypot(P[0] - (ax + dx * f), P[1] - (ay + dy * f));
    if (d < best.d) best = { d, s: cum[i] + (cum[i + 1] - cum[i]) * f };
  }
  // position in "ride order" (the ride may run against the path's direction)
  const sign = along[along.length - 1] >= along[0] ? 1 : -1;
  const s = (best.s - along[0]) * sign;
  const marks = along.map((a) => (a - along[0]) * sign);
  let k = 0;
  while (k < marks.length - 2 && s > marks[k + 1]) k++;
  const f = Math.max(0, Math.min(1, (s - marks[k]) / (marks[k + 1] - marks[k] || 1)));
  return { at: k + f, off: best.d };
}

const hop = (a: string, b: string) => hopMinutes(a, b) ?? MINUTES_PER_STOP;

export function useRideTracker(leg: Ride | null) {
  const ids = leg ? [leg.from, ...leg.stops] : [];
  const total = leg?.stops.length ?? 0;
  const [state, setState] = useState<RideState>({ passed: 0, between: 0, source: "timetable", held: false, etaMin: 0, gps: null, motionOn: false });
  // the anchor: a station we know we were at, and when we left it
  const anchor = useRef({ passed: 0, at: Date.now() });
  const gpsRef = useRef<{ at: number; t: number; p: LatLon } | null>(null);
  const stillSince = useRef<number | null>(null); // GPS: when the train last stopped moving between stations
  const motion = useRef({ on: false, still: 0, moving: 0, lastT: 0, counted: false });

  /** set the anchor (a station we're at or just left) */
  const setAnchor = useCallback((passed: number) => {
    anchor.current = { passed: Math.max(0, Math.min(total, passed)), at: Date.now() };
    // the next stop counts only after a proper run from here
    motion.current.moving = 0;
    motion.current.counted = false;
  }, [total]);

  // reset when you board a new train
  useEffect(() => {
    anchor.current = { passed: 0, at: Date.now() };
    gpsRef.current = null;
    stillSince.current = null;
    motion.current = { on: false, still: 0, moving: 0, lastT: 0, counted: false };
  }, [leg]);

  // GPS
  useEffect(() => {
    if (!leg || !navigator.geolocation) return;
    const w = navigator.geolocation.watchPosition(
      (pos) => {
        if (pos.coords.accuracy > 120) return; // underground / indoors: junk fixes
        const p: LatLon = [pos.coords.latitude, pos.coords.longitude];
        const sn = snap(leg, p);
        if (!sn || sn.off > 250) return; // not on this line (yet)
        const prev = gpsRef.current;
        gpsRef.current = { at: sn.at, t: Date.now(), p };
        const k = Math.floor(sn.at + 0.02);
        const between = sn.at - k;
        // still between stations? (moved under ~15 m since the last fix)
        const nearStation = between < 0.06 || between > 0.94;
        const [ax, ay] = prev ? xy(prev.p, p[0]) : [0, 0], [bx, by] = xy(p, p[0]);
        const moved = prev ? Math.hypot(bx - ax, by - ay) : Infinity;
        if (!nearStation && moved < 15) stillSince.current ??= Date.now();
        else stillSince.current = null;
        if (k !== anchor.current.passed || nearStation) anchor.current = { passed: Math.min(total, k), at: Date.now() };
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );
    return () => navigator.geolocation.clearWatch(w);
  }, [leg, total]);

  // motion: shake while moving, stillness at platforms
  useEffect(() => {
    if (!leg) return;
    let gx = 0, gy = 0, gz = 0;
    const win: number[] = [];
    const onMotion = (e: DeviceMotionEvent) => {
      const t = e.timeStamp / 1000;
      const m = motion.current;
      const dt = m.lastT ? Math.min(1, t - m.lastT) : 0;
      m.lastT = t;
      let ax: number, ay: number, az: number;
      if (e.acceleration?.x != null) ({ x: ax, y: ay, z: az } = e.acceleration as { x: number; y: number; z: number });
      else if (e.accelerationIncludingGravity?.x != null) {
        // no gravity-free reading: take gravity out with a slow low-pass filter
        const g = e.accelerationIncludingGravity as { x: number; y: number; z: number };
        gx += (g.x - gx) * 0.02; gy += (g.y - gy) * 0.02; gz += (g.z - gz) * 0.02;
        ax = g.x - gx; ay = g.y - gy; az = g.z - gz;
      } else return;
      m.on = true;
      win.push(Math.hypot(ax, ay, az));
      if (win.length > 40) win.shift(); // ~2 s at 20 Hz (60 Hz phones just get a shorter window)
      if (win.length < 10) return;
      // how hard the phone is shaking (gravity already removed): a phone at rest reads ~0.02 m/s²,
      // a running train well over 0.1
      const sd = Math.sqrt(win.reduce((a, b) => a + b * b, 0) / win.length);
      if (sd < 0.05) {
        m.still += dt;
        // a platform stop: still long enough, after a proper run since the last one
        if (m.still >= STILL_S && m.moving >= MOVING_S && !m.counted && !gpsFresh()) {
          anchor.current = { passed: Math.min(total, anchor.current.passed + 1), at: Date.now() };
          m.counted = true;
        }
      } else if (sd > 0.09) {
        if (m.still >= STILL_S) {
          m.moving = 0; // left a station: start counting the next run
          m.counted = false;
          anchor.current.at = Date.now(); // the timetable clock restarts from here too
        }
        m.still = 0;
        m.moving += dt;
      }
    };
    const gpsFresh = () => !!gpsRef.current && Date.now() - gpsRef.current.t < GPS_FRESH_MS;
    window.addEventListener("devicemotion", onMotion);
    return () => window.removeEventListener("devicemotion", onMotion);
  }, [leg, total]);

  // fold it all into one state, once a second
  useEffect(() => {
    if (!leg) return;
    const tick = () => {
      const now = Date.now();
      const g = gpsRef.current && now - gpsRef.current.t < GPS_FRESH_MS ? gpsRef.current : null;
      const m = motion.current;
      let passed = anchor.current.passed, between = 0;
      let source: RideSource = "timetable";
      if (g) {
        source = "gps";
        between = Math.max(0, g.at - Math.floor(g.at + 0.02));
      } else {
        // timetable: walk forward from the anchor by scheduled hop times...
        let left = (now - anchor.current.at) / 60000;
        while (passed < total && left >= hop(ids[passed], ids[passed + 1])) left -= hop(ids[passed], ids[passed + 1]);
        between = passed < total ? left / hop(ids[passed], ids[passed + 1]) : 0;
        if (m.on) {
          // ...but with motion running, only the motion sensor moves the count on
          source = "motion";
          const ahead = passed - anchor.current.passed;
          passed = anchor.current.passed;
          if (ahead > 0) between = 0.95; // overdue: probably arriving
        }
      }
      passed = Math.min(total, passed);
      // only GPS can tell a train held between stations from a long stop at a platform
      const held = !!g && stillSince.current != null && now - stillSince.current > HELD_S * 1000;
      let eta = passed < total ? hop(ids[passed], ids[passed + 1]) * (1 - between) : 0;
      for (let k = passed + 1; k < total; k++) eta += hop(ids[k], ids[k + 1]);
      setState({ passed, between, source, held, etaMin: eta, gps: g?.p ?? null, motionOn: m.on });
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [leg, total]);

  return {
    ...state,
    total,
    nudge: (d: number) => setAnchor(state.passed + d),
  };
}

/** Motion needs a tap-time permission on iPhones; call this from the "I'm on the train" button. */
export async function enableMotion(): Promise<boolean> {
  const DM = (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent;
  if (!DM) return false;
  if (typeof DM.requestPermission === "function") {
    try {
      return (await DM.requestPermission()) === "granted";
    } catch {
      return false;
    }
  }
  return true;
}
