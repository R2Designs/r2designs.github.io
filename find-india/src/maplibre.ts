import "maplibre-gl/dist/maplibre-gl.css";
import { setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";

// let Vite bundle MapLibre's worker instead of resolving it next to the (pre-bundled) library
setWorkerUrl(workerUrl);

export * from "maplibre-gl";
