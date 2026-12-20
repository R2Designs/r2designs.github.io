import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "../maplibre";
import { maplibreGL } from "@maplibre/maplibre-gl-leaflet";
import { useEffect, useRef } from "react";
import { LINES, STATIONS, station, type Gate, type LatLon } from "../data";
import type { Journey, Place } from "../routing";

type Props = {
  route?: Journey | null;
  pin?: Place | null;
  gates?: Gate[];
  activeGate?: string | null;
  user?: LatLon | null;
  /** px hidden behind the bottom sheet, so fitBounds keeps things visible */
  bottomInset?: number;
  topInset?: number;
  onTap?: (p: LatLon) => void;
  onStation?: (id: string) => void;
  onGate?: (g: Gate) => void;
};

const DELHI: LatLon = [28.6139, 77.209];

export default function MapView(p: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const network = useRef<L.LayerGroup | null>(null);
  const stationDots = useRef<L.LayerGroup | null>(null);
  const overlay = useRef<L.LayerGroup | null>(null);
  const userLayer = useRef<L.Marker | null>(null);
  const cb = useRef(p);
  cb.current = p;

  // create map once
  useEffect(() => {
    const m = L.map(el.current!, { zoomControl: false, attributionControl: true, zoomSnap: 0.25, center: DELHI, zoom: 11, minZoom: 9, maxZoom: 18 });
    // Vector basemap: OpenFreeMap "Dark" (OSM data, no API key), to match the live network view
    maplibreGL({ style: "https://tiles.openfreemap.org/styles/dark" }).addTo(m);
    m.attributionControl.setPrefix(false);

    network.current = L.layerGroup().addTo(m);
    for (const l of LINES)
      for (const seg of l.shape) L.polyline(seg, { color: l.colour, weight: 3, opacity: 0.7, interactive: false }).addTo(network.current);

    stationDots.current = L.layerGroup();
    for (const s of STATIONS) {
      L.circleMarker(s.coords, { radius: s.interchange ? 5 : 3.5, color: "#f4f6f9", weight: s.interchange ? 2 : 1.5, fillColor: "#0c0e13", fillOpacity: 1 })
        .bindTooltip(s.name, { direction: "top", offset: [0, -4], className: "fi-tip" })
        .on("click", (e) => {
          L.DomEvent.stop(e);
          cb.current.onStation?.(s.id);
        })
        .addTo(stationDots.current);
    }
    const syncDots = () => {
      const show = m.getZoom() >= 13;
      if (show && !m.hasLayer(stationDots.current!)) stationDots.current!.addTo(m);
      if (!show && m.hasLayer(stationDots.current!)) stationDots.current!.remove();
    };
    m.on("zoomend", syncDots);
    syncDots();

    overlay.current = L.layerGroup().addTo(m);
    m.on("click", (e) => cb.current.onTap?.([e.latlng.lat, e.latlng.lng]));
    map.current = m;
    if (import.meta.env.DEV) (window as unknown as { __map: L.Map }).__map = m;
    return () => {
      m.remove();
    };
  }, []);

  // overlays: route, pin, gates
  useEffect(() => {
    const m = map.current!;
    const g = overlay.current!;
    g.clearLayers();
    const bounds: LatLon[] = [];
    const dim = !!p.route;
    network.current!.eachLayer((l) => (l as L.Polyline).setStyle({ opacity: dim ? 0.18 : 0.7 }));

    if (p.route) {
      for (const leg of p.route.legs) {
        const pts = [leg.from, ...(leg.kind === "ride" ? leg.stops : [leg.to])].map((id) => station(id).coords);
        bounds.push(...pts);
        if (leg.kind === "ride") {
          L.polyline(pts, { color: leg.line.colour, weight: 18, opacity: 0.25, interactive: false }).addTo(g);
          L.polyline(pts, { color: leg.line.colour, weight: 7, opacity: 1, interactive: false }).addTo(g);
          for (const id of leg.stops.slice(0, -1))
            L.circleMarker(station(id).coords, { radius: 3, color: leg.line.colour, weight: 2, fillColor: "#0c0e13", fillOpacity: 1, interactive: false }).addTo(g);
        } else {
          L.polyline(pts, { color: "#f4f6f9", weight: 3, dashArray: "2 7", lineCap: "round", interactive: false }).addTo(g);
        }
      }
      const stops = new Set<string>([p.route.origin, p.route.dest, ...p.route.legs.map((l) => l.from)]);
      for (const id of stops) {
        const s = station(id);
        const role = id === p.route.origin ? "start" : id === p.route.dest ? "end" : "change";
        L.marker(s.coords, {
          icon: L.divIcon({ className: "", html: `<div class="fi-stop fi-stop--${role}"><span>${escapeHtml(s.name)}</span></div>`, iconSize: [0, 0] }),
          interactive: false,
          zIndexOffset: role === "change" ? 0 : 500,
        }).addTo(g);
      }
      if (p.route.exitGate && p.pin && p.pin.kind !== "station") {
        L.polyline([p.route.exitGate.coords, p.pin.coords], { color: "#f4f6f9", weight: 3, dashArray: "2 7", lineCap: "round", interactive: false }).addTo(g);
        bounds.push(p.route.exitGate.coords);
      }
    }

    for (const gate of p.gates ?? []) {
      const active = gate.id === p.activeGate;
      L.marker(gate.coords, {
        icon: L.divIcon({ className: "", html: `<div class="fi-gate${active ? " is-active" : ""}">${escapeHtml(gate.ref ?? "?")}</div>`, iconSize: [0, 0] }),
        zIndexOffset: active ? 800 : 300,
      })
        .on("click", (e) => {
          L.DomEvent.stop(e);
          cb.current.onGate?.(gate);
        })
        .addTo(g);
      bounds.push(gate.coords);
    }

    if (p.pin) {
      L.marker(p.pin.coords, {
        icon: L.divIcon({ className: "", html: `<div class="fi-pin${p.route ? " fi-pin--quiet" : ""}"><div class="fi-pin__label">${escapeHtml(p.pin.name)}</div><div class="fi-pin__dot"></div></div>`, iconSize: [0, 0] }),
        interactive: false,
        zIndexOffset: 1000,
      }).addTo(g);
      bounds.push(p.pin.coords);
    }

    const pad = { paddingTopLeft: [28, (p.topInset ?? 0) + 40] as L.PointTuple, paddingBottomRight: [96, (p.bottomInset ?? 0) + 24] as L.PointTuple, maxZoom: 16 };
    if (bounds.length > 1) m.flyToBounds(L.latLngBounds(bounds), { ...pad, duration: 0.6 });
    else if (bounds.length === 1) {
      const z = Math.max(m.getZoom(), 14);
      const target = m.unproject(m.project(bounds[0], z).add([0, ((p.bottomInset ?? 0) - (p.topInset ?? 0)) / 2]), z);
      m.flyTo(target, z, { duration: 0.6 });
    }
  }, [p.route, p.pin, p.gates, p.activeGate, p.bottomInset, p.topInset]);

  useEffect(() => {
    const m = map.current!;
    userLayer.current?.remove();
    userLayer.current = null;
    if (p.user)
      userLayer.current = L.marker(p.user, {
        icon: L.divIcon({ className: "", html: '<div class="fi-me"></div>', iconSize: [0, 0] }),
        interactive: false,
        zIndexOffset: 900,
      }).addTo(m);
  }, [p.user]);

  return <div ref={el} className="map" />;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
