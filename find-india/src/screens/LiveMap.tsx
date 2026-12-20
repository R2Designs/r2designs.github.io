import { useEffect, useMemo, useRef, useState } from "react";
import { Map as MlMap, type GeoJSONSource, type MapLayerMouseEvent } from "../maplibre";
import { Icon, inkOn } from "../components/ui";
import { LINES, STATIONS, line as getLine, station } from "../data";
import { USES_TIMETABLE, delhiMinutes, formatClock, inService, trainsAt, type Train } from "../sim";
import { platformRings, trainParts } from "../train3d";
import { TrainLayer } from "../trainLayer";

const STYLE = "https://tiles.openfreemap.org/styles/dark";
const ll = (p: [number, number]) => [p[1], p[0]] as [number, number];

/** the point halfway along a polyline (by distance) */
const halfway = (pts: [number, number][]): [number, number] => {
  const d = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], (p[1] - pts[i][1]) * Math.cos((p[0] * Math.PI) / 180)));
  let left = d.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < d.length; i++) {
    if (left <= d[i]) {
      const f = left / (d[i] || 1);
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
    }
    left -= d[i];
  }
  return pts[pts.length - 1];
};

/** the line colour mixed toward white, so trains read lighter than their track */
const tint = (hex: string, k = 0.5) => {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * k);
  return `rgb(${mix((n >> 16) & 255)},${mix((n >> 8) & 255)},${mix(n & 255)})`;
};

/** one entry per visible line name (the Blue/Green/Magenta branches share a chip with their trunk) */
const LINE_GROUPS = (() => {
  const seen = new Map<string, { name: string; colour: string; ids: string[] }>();
  for (const l of LINES) {
    const g = seen.get(l.name) ?? { name: l.name.replace(/ Line$/, ""), colour: l.colour, ids: [] };
    g.ids.push(l.id);
    seen.set(l.name, g);
  }
  return [...seen.values()];
})();

const CITY_CENTRE: [number, number] = [28.6328, 77.2197]; // Rajiv Chowk
const OVERVIEW = { zoom: 11.6, pitch: 45, bearing: 0 };

function whereAmI(): Promise<[number, number] | null> {
  return new Promise((res) => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition((p) => res([p.coords.latitude, p.coords.longitude]), () => res(null), { timeout: 5000, maximumAge: 300000 });
  });
}

/** the train nearest a point, preferring ones that are moving and not about to finish */
function nearestTrain(trains: Train[], to: [number, number]) {
  const k = Math.cos((to[0] * Math.PI) / 180);
  const d = (t: Train) => Math.hypot(t.coords[0] - to[0], (t.coords[1] - to[1]) * k) * (t.atStation ? 1.3 : 1) * (t.progress > 0.9 ? 1.5 : 1);
  return trains.reduce<Train | null>((best, t) => (!best || d(t) < d(best) ? t : best), null);
}

export default function LiveMap({ onClose }: { onClose?: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const trainLayer = useRef<TrainLayer | null>(null);
  const [focus, setFocus] = useState<string | null>(null); // line name
  const [picked, setPicked] = useState<string | null>(null);
  const [follow, setFollow] = useState(false);
  const [ready, setReady] = useState(false);
  const [hud, setHud] = useState<{ minute: number; count: number; train: Train | null }>({ minute: 0, count: 0, train: null });

  // simulated clock: starts at Delhi time now; outside service hours, at a typical evening
  const startedClosed = useMemo(() => !inService(delhiMinutes()), []);
  const clock = useRef({ real: performance.now(), sim: startedClosed ? 18 * 60 : delhiMinutes() });
  const pickedRef = useRef(picked);
  const followRef = useRef(follow);
  /** where the chase camera is easing to after you pick a train (cleared once it arrives) */
  const camGoal = useRef<{ zoom: number; pitch: number } | null>(null);
  /** where to look for a train to follow automatically: you, or the city centre; null once you take over */
  const autoAnchor = useRef<[number, number] | null>(null);
  const autoOn = useRef(true);
  pickedRef.current = picked;
  followRef.current = follow;

  useEffect(() => {
    const m = new MlMap({
      container: el.current!,
      style: STYLE,
      center: [77.205, 28.625],
      zoom: 10.6,
      pitch: 40,
      bearing: -12,
      maxPitch: 70,
      attributionControl: { compact: true },
    });
    map.current = m;
    if (import.meta.env.DEV) (window as any).__live = m;

    m.on("load", () => {
      // calmer basemap so the lines glow
      for (const layer of m.getStyle().layers ?? []) {
        if (layer.type !== "symbol") continue;
        if (/poi|housenumber|road|highway|shield|transportation|aeroway|water_name/.test(layer.id)) m.setLayoutProperty(layer.id, "visibility", "none");
        else m.setPaintProperty(layer.id, "text-opacity", 0.4);
      }
      m.addSource("lines", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: LINES.map((l) => ({ type: "Feature", properties: { id: l.id, name: l.name, colour: l.colour }, geometry: { type: "LineString", coordinates: l.track.path.map(ll) } })),
        },
      });
      m.addSource("stations", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: STATIONS.filter((s) => s.lines.length).map((s) => ({
            type: "Feature",
            properties: { id: s.id, name: s.name, colour: getLine(s.lines[0]).colour, names: s.lines.map((id) => getLine(id).name).join("|"), interchange: s.interchange },
            geometry: { type: "Point", coordinates: ll(s.coords) },
          })),
        },
      });
      // platforms for the close-up view; at interchanges each line's sit at a different height so none overlap flush
      m.addSource("platforms", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: LINES.flatMap((l) =>
            l.stations.flatMap((sid, i) => {
              const k = Math.max(0, station(sid).lines.indexOf(l.id));
              return platformRings(l.track.path, l.track.stops[i]).map((ring) => ({
                type: "Feature" as const,
                properties: { h: 1.6 + k * 0.5 },
                geometry: { type: "Polygon" as const, coordinates: [ring] },
              }));
            })
          ),
        },
      });
      m.addSource("trains", { type: "geojson", data: { type: "FeatureCollection", features: [] } });

      const z = (a: number, b: number, c = 10, d = 15) => ["interpolate", ["exponential", 1.6], ["zoom"], c, a, d, b] as any;
      m.addLayer({ id: "lines-glow", type: "line", source: "lines", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "colour"], "line-width": z(7, 22), "line-blur": z(5, 14), "line-opacity": 0.2 } });
      m.addLayer({ id: "lines-core", type: "line", source: "lines", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "colour"], "line-width": z(1.6, 5), "line-opacity": 0.55 } });
      // up close: a dark track bed with two rails, and platforms at each station
      const metres = (w: number) => ["interpolate", ["exponential", 2], ["zoom"], 14, w / 8, 18, w * 2] as any;
      m.addLayer({ id: "track-bed", type: "line", source: "lines", minzoom: 14, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#22262e", "line-width": metres(13), "line-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0, 15, 1] } }, "lines-core");
      m.addLayer({ id: "track-rails", type: "line", source: "lines", minzoom: 15, layout: { "line-join": "round" }, paint: { "line-color": "#7d8694", "line-width": ["interpolate", ["linear"], ["zoom"], 15, 0.5, 18, 2], "line-gap-width": metres(5), "line-opacity": 0.8 } });
      m.addLayer({ id: "platforms", type: "fill-extrusion", source: "platforms", minzoom: 14.5, paint: { "fill-extrusion-color": "#3a414d", "fill-extrusion-base": 0, "fill-extrusion-height": ["get", "h"], "fill-extrusion-opacity": 1 } });
      // stations stay quiet (dark, thin ring) so the bright trains read as the moving things
      m.addLayer({ id: "stations", type: "circle", source: "stations", minzoom: 11, paint: { "circle-radius": z(1.5, 5, 11, 15), "circle-color": "#0c0e13", "circle-stroke-color": ["case", ["get", "interchange"], "#ffffff", ["get", "colour"]], "circle-stroke-width": z(1, 2, 11, 15), "circle-stroke-opacity": ["interpolate", ["linear"], ["zoom"], 11, 0.35, 13.5, 0.9] } });
      m.addLayer({ id: "station-labels", type: "symbol", source: "stations", minzoom: 12.5, layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Bold"], "text-size": ["interpolate", ["linear"], ["zoom"], 12.5, 11, 16, 16], "text-offset": [0, 1.1], "text-anchor": "top", "text-optional": true }, paint: { "text-color": "#c9ced8", "text-halo-color": "#0c0e13", "text-halo-width": 1.5 } });
      // every running train is a dot: a lighter tint of its line, ringed dark so it separates from the track
      m.addLayer({ id: "trains-glow", type: "circle", source: "trains", paint: { "circle-color": ["get", "colour"], "circle-radius": z(6, 16), "circle-blur": 1, "circle-opacity": 0.35, "circle-pitch-alignment": "map" } });
      m.addLayer({ id: "trains-dot", type: "circle", source: "trains", paint: { "circle-color": ["get", "tint"], "circle-radius": z(3.2, 7), "circle-stroke-color": "#0c0e13", "circle-stroke-width": z(1, 2), "circle-pitch-alignment": "map" } });
      // the picked train: a white dot from afar, a 3D train once you're close enough to see it
      m.addLayer({ id: "picked-glow", type: "circle", source: "trains", maxzoom: 15, filter: ["==", ["get", "id"], ""], paint: { "circle-color": "#ffffff", "circle-radius": z(12, 28), "circle-blur": 1, "circle-opacity": 0.5, "circle-pitch-alignment": "map" } });
      m.addLayer({ id: "picked-dot", type: "circle", source: "trains", maxzoom: 15, filter: ["==", ["get", "id"], ""], paint: { "circle-color": "#ffffff", "circle-radius": z(4.5, 8), "circle-stroke-color": ["get", "colour"], "circle-stroke-width": 2.5, "circle-pitch-alignment": "map" } });
      // the picked train in 3D, drawn straight to WebGL so it moves in step with the camera
      trainLayer.current = new TrainLayer();
      m.addLayer(trainLayer.current);
      m.addLayer({ id: "trains-hit", type: "circle", source: "trains", paint: { "circle-color": "#000", "circle-radius": 18, "circle-opacity": 0.01 } });

      const pick = (e: MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties?.id as string | undefined;
        if (id) {
          setPicked(id);
          setFollow(false);
        }
      };
      for (const id of ["trains-hit"]) {
        m.on("click", id, pick);
        m.on("mouseenter", id, () => (m.getCanvas().style.cursor = "pointer"));
        m.on("mouseleave", id, () => (m.getCanvas().style.cursor = ""));
      }
      m.on("dragstart", () => {
        setFollow(false);
        camGoal.current = null;
        autoOn.current = false;
      });
      setReady(true);
      // open on the train nearest you (or the city centre), swooping in from the overview
      whereAmI().then((me) => {
        const nearDelhi = me && Math.abs(me[0] - CITY_CENTRE[0]) < 0.6 && Math.abs(me[1] - CITY_CENTRE[1]) < 0.7;
        autoAnchor.current = nearDelhi ? me : CITY_CENTRE;
      });
    });
    return () => m.remove();
  }, []);

  // animation loop
  useEffect(() => {
    if (!ready) return;
    const m = map.current!;
    let raf = 0, lastDots = 0, lastHud = 0, prev = 0, camBearing: number | null = null, lastSel: Train | null = null;
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      // easing amounts were tuned at 30 fps; scale them to the real frame time
      const dt = prev ? Math.min(100, t - prev) : 16;
      prev = t;
      const k = (a: number) => 1 - Math.pow(1 - a, dt / 33);
      const minute = clock.current.sim + (t - clock.current.real) / 60000;
      const trains = trainsAt(minute % 1440, pickedRef.current);
      // the dots go through a GeoJSON source (a worker round trip), so ~30 fps is plenty for them
      if (t - lastDots >= 33) {
        lastDots = t;
        (m.getSource("trains") as GeoJSONSource).setData({
          type: "FeatureCollection",
          features: trains.map((tr) => ({ type: "Feature", properties: { id: tr.id, colour: tr.line.colour, tint: tint(tr.line.colour), name: tr.line.name }, geometry: { type: "Point", coordinates: ll(tr.coords) } })),
        });
      }
      // auto-follow: pick the nearest train once we know where you are, and the next one when it finishes
      if (autoOn.current && autoAnchor.current && !pickedRef.current) {
        const next = nearestTrain(trains, autoAnchor.current);
        if (next) {
          pickedRef.current = next.id;
          setPicked(next.id);
        }
      }
      const sel = pickedRef.current ? trains.find((x) => x.id === pickedRef.current) ?? null : null;
      if (pickedRef.current && !sel && autoOn.current) {
        // the followed train reached its terminal: carry on with whichever is nearest there
        const last = lastSel?.coords;
        if (last) autoAnchor.current = last;
        pickedRef.current = null;
      }
      lastSel = sel ?? lastSel;
      // the 3D train: rebuilt every frame, in the same frame as the camera below
      trainLayer.current?.set(sel?.body && sel.body.length > 1 && m.getZoom() >= 14 ? trainParts(sel.body) : [], sel?.line.colour);
      if (sel && followRef.current) {
        // chase camera: centre on the train and turn slowly to face where it's heading
        // a three-quarter view from behind and to one side, so you see the windows, not just the roof
        const target = (((sel.bearing + 32) % 360) + 360) % 360;
        camBearing ??= m.getBearing();
        const delta = ((target - camBearing + 540) % 360) - 180;
        camBearing += delta * k(0.06);
        // aim at the middle of the train, and keep it clear of the info panel at the bottom
        const mid = sel.body && sel.body.length > 1 ? halfway(sel.body) : sel.coords;
        const panel = (el.current?.parentElement?.querySelector(".live__panel") as HTMLElement | null)?.offsetHeight ?? 0;
        const cam: { center: [number, number]; bearing: number; zoom?: number; pitch?: number; padding?: { top: number; bottom: number; left: number; right: number } } = {
          center: ll(mid),
          bearing: camBearing,
          padding: { top: 80, bottom: panel, left: 0, right: 0 },
        };
        const goal = camGoal.current;
        if (goal) {
          cam.zoom = m.getZoom() + (goal.zoom - m.getZoom()) * k(0.08);
          cam.pitch = m.getPitch() + (goal.pitch - m.getPitch()) * k(0.08);
          if (Math.abs(goal.zoom - cam.zoom) < 0.02) camGoal.current = null;
        }
        m.jumpTo(cam);
      } else {
        camBearing = null;
        if (sel) m.triggerRepaint(); // the train moves even when the camera doesn't
      }
      if (t - lastHud > 250) {
        lastHud = t;
        setHud({ minute: minute % 1440, count: trains.length, train: sel });
        if (!sel && pickedRef.current) setPicked(null); // reached its terminal
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [ready]);

  // focus one line: dim the rest (the train you picked always stays bright)
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const lineOn = (a: number, b: number) => (focus ? (["case", ["==", ["get", "name"], focus + " Line"], a, b] as any) : a);
    const trainOn = (a: number, b: number) => (focus ? (["case", ["any", ["==", ["get", "name"], focus + " Line"], ["==", ["get", "id"], picked ?? ""]], a, b] as any) : a);
    m.setPaintProperty("lines-core", "line-opacity", lineOn(0.55, 0.1));
    m.setPaintProperty("lines-glow", "line-opacity", lineOn(0.2, 0.03));
    m.setPaintProperty("trains-glow", "circle-opacity", trainOn(0.35, 0.03));
    m.setPaintProperty("trains-dot", "circle-opacity", trainOn(1, 0.12));
    m.setPaintProperty("trains-dot", "circle-stroke-opacity", trainOn(1, 0.12));
    const notPicked = ["!=", ["get", "id"], picked ?? ""] as any;
    m.setFilter("trains-dot", notPicked);
    m.setFilter("trains-glow", notPicked);
    m.setFilter("picked-dot", ["==", ["get", "id"], picked ?? ""]);
    m.setFilter("picked-glow", ["==", ["get", "id"], picked ?? ""]);
  }, [focus, picked, ready]);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    if (focus) {
      const group = LINE_GROUPS.find((g) => g.name === focus)!;
      const pts = group.ids.flatMap((id) => LINES.find((l) => l.id === id)!.track.path);
      const lats = pts.map((p) => p[0]), lons = pts.map((p) => p[1]);
      m.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: { top: 120, bottom: 260, left: 32, right: 32 }, duration: 1200 });
    }
  }, [focus, ready]);

  useEffect(() => {
    if (picked) {
      setFollow(true);
      camGoal.current = { zoom: 17.4, pitch: 60 };
    }
  }, [picked, ready]);

  /** stop following and pull back to the whole network */
  const overview = () => {
    autoOn.current = false;
    camGoal.current = null;
    setPicked(null);
    setFollow(false);
    const m = map.current;
    if (m) {
      m.easeTo({ center: [77.205, 28.625], ...OVERVIEW, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 1600 });
    }
  };
  /** follow the train nearest you again */
  const followNearest = () => {
    autoOn.current = true;
    autoAnchor.current ??= CITY_CENTRE;
    pickedRef.current = null;
    setPicked(null);
  };

  const tr = hud.train;
  const closedNow = !inService(hud.minute);
  // after 11 pm until the last run ends (count is 0 until the first frame, when the clock isn't set yet)
  const lastTrains = !startedClosed && !closedNow && hud.count > 0 && (hud.minute >= 23 * 60 || hud.minute < 4 * 60);

  return (
    <div className="screen live">
      <div className="live__map" ref={el} />

      <header className="live__top">
        {onClose && (
          <button className="glassbtn" onClick={onClose} aria-label="Back">
            <Icon name="back" />
          </button>
        )}
        <div className="live__title">
          <strong>metroo</strong>
        </div>
        <div className="live__clock">
          <strong>{formatClock(hud.minute)}</strong>
          <span>IST</span>
        </div>
      </header>

      {lastTrains && <div className="live__notice">Last trains are finishing. Check the station for last-train times.</div>}
      {(startedClosed || closedNow) && (
        <div className="live__notice">
          {closedNow ? "The metro has closed for the night. First trains run from about 5 am." : "The metro is closed right now, so this shows a typical 6 pm."}
        </div>
      )}

      <section className="live__panel">
        {tr ? (
          <div className="live__train">
            <div className="live__train-head">
              <span className="pill" style={{ background: tr.line.colour, color: inkOn(tr.line.colour) }}>
                {tr.line.name.replace(/ Line$/, "")}
              </span>
              <strong>Towards {station(tr.towards).name}</strong>
              <button className="glassbtn glassbtn--sm" onClick={overview} aria-label="Stop following and show the whole network">
                <Icon name="close" size={16} />
              </button>
            </div>
            <div className="live__train-next">
              <span className="live__label">{tr.atStation ? "Now at" : "Next stop"}</span>
              <strong>{station(tr.next).name}</strong>
              <span className="live__eta">{tr.atStation ? "Doors open" : tr.minutesToNext < 1 ? "Arriving" : `${Math.round(tr.minutesToNext)} min`}</span>
            </div>
            <div className="live__bar"><span style={{ width: `${tr.progress * 100}%`, background: tr.line.colour }} /></div>
            <div className="live__actions">
              <button className={`live__btn${follow ? " is-on" : ""}`} onClick={() => setFollow((f) => !f)}>
                <Icon name="locate" size={16} /> {follow ? "Following" : "Follow"}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="live__stats">
              <div className="live__count">
                <strong>{hud.count}</strong>
                <span>trains moving</span>
              </div>
              <button className="live__btn" onClick={followNearest}>
                <Icon name="locate" size={16} /> Follow nearest
              </button>
            </div>
            <div className="live__chips">
              <button className={`live__chip${!focus ? " is-on" : ""}`} onClick={() => setFocus(null)}>
                All lines
              </button>
              {LINE_GROUPS.map((g) => (
                <button key={g.name} className={`live__chip${focus === g.name ? " is-on" : ""}`} onClick={() => setFocus(focus === g.name ? null : g.name)}>
                  <i style={{ background: g.colour }} /> {g.name}
                </button>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
