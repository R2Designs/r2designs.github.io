// Draws the chosen 3D train straight to WebGL, as a MapLibre custom layer.
// Sending it through a GeoJSON source each frame made it flicker: that data is cut into map tiles
// in a worker, each tile comes back on its own frame, so a train straddling a tile edge drew one
// half a frame behind the other, and the chase camera moved on a different frame again.
// Here the mesh is rebuilt and drawn in the same frame the camera moves.
import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map as MlMap } from "./maplibre";
import type { Part } from "./train3d";

const VERT = `
attribute vec3 a_pos;
attribute vec3 a_col;
uniform mat4 u_matrix;
varying vec3 v_col;
void main() {
  v_col = a_col;
  gl_Position = u_matrix * vec4(a_pos, 1.0);
}`;
const FRAG = `
precision mediump float;
varying vec3 v_col;
void main() { gl_FragColor = vec4(v_col, 1.0); }`;

const hex = (h: string): [number, number, number] => {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const COLOURS: Record<Exclude<Part["kind"], "stripe">, [number, number, number]> = {
  body: hex("#eef1f5"),
  roof: hex("#c3cad4"),
  window: hex("#121922"),
};
// light from the south-west and above; walls get darker the more they face away from it
const LIGHT = (() => {
  const l = [-0.55, -0.45];
  const n = Math.hypot(l[0], l[1]);
  return [l[0] / n, l[1] / n];
})();

/** column-major 4x4 multiply, in float64 so the big mercator offsets keep their precision */
function mul(a: ArrayLike<number>, b: ArrayLike<number>) {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  return o;
}

export class TrainLayer implements CustomLayerInterface {
  readonly id: string;
  readonly type = "custom" as const;
  readonly renderingMode = "3d" as const;
  minZoom = 14;
  private map: MlMap | null = null;
  private prog: WebGLProgram | null = null;
  private buf: WebGLBuffer | null = null;
  private verts = new Float32Array(0);
  private count = 0;
  private origin: [number, number] = [0, 0]; // lon, lat of the local frame

  constructor(id = "train3d") {
    this.id = id;
  }

  onAdd(map: MlMap, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.map = map;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    this.prog = p;
    this.buf = gl.createBuffer();
  }

  onRemove(_map: MlMap, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    if (this.buf) gl.deleteBuffer(this.buf);
    if (this.prog) gl.deleteProgram(this.prog);
  }

  /** replace the train; pass no parts to hide it */
  set(parts: Part[], lineColour = "#ffffff") {
    if (!parts.length) {
      this.count = 0;
      return;
    }
    const [lon0, lat0] = parts[0].ring[0];
    this.origin = [lon0, lat0];
    const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110540;
    const stripe = hex(lineColour);
    const out: number[] = [];
    const v = (x: number, y: number, z: number, c: number[], shade: number) => out.push(x, y, z, c[0] * shade, c[1] * shade, c[2] * shade);
    for (const part of parts) {
      const col = part.kind === "stripe" ? stripe : COLOURS[part.kind];
      const pts = part.ring.slice(0, -1).map(([lo, la]) => [(lo - lon0) * kx, (la - lat0) * ky]);
      const n = pts.length;
      // walls
      for (let i = 0; i < n; i++) {
        const a = pts[i], b = pts[(i + 1) % n];
        const ex = b[0] - a[0], ey = b[1] - a[1], len = Math.hypot(ex, ey);
        if (len < 1e-4) continue;
        const shade = 0.55 + 0.35 * Math.abs((ey * LIGHT[0] - ex * LIGHT[1]) / len);
        v(a[0], a[1], part.base, col, shade);
        v(b[0], b[1], part.base, col, shade);
        v(b[0], b[1], part.h, col, shade);
        v(a[0], a[1], part.base, col, shade);
        v(b[0], b[1], part.h, col, shade);
        v(a[0], a[1], part.h, col, shade);
      }
      // top: the ring is the left edge then the right edge reversed, so it fills as a strip
      const half = n / 2;
      for (let i = 0; i < half - 1; i++) {
        const l0 = pts[i], l1 = pts[i + 1], r0 = pts[n - 1 - i], r1 = pts[n - 2 - i];
        v(l0[0], l0[1], part.h, col, 1);
        v(l1[0], l1[1], part.h, col, 1);
        v(r1[0], r1[1], part.h, col, 1);
        v(l0[0], l0[1], part.h, col, 1);
        v(r1[0], r1[1], part.h, col, 1);
        v(r0[0], r0[1], part.h, col, 1);
      }
    }
    this.verts = new Float32Array(out);
    this.count = out.length / 6;
  }

  render(gl: WebGLRenderingContext | WebGL2RenderingContext, args: CustomRenderMethodInput) {
    if (!this.count || !this.prog || !this.map || this.map.getZoom() < this.minZoom) return;
    const o = MercatorCoordinate.fromLngLat(this.origin, 0);
    const s = o.meterInMercatorCoordinateUnits();
    // local metres (x east, y north, z up) → mercator (y grows south)
    const model = [s, 0, 0, 0, 0, -s, 0, 0, 0, 0, s, 0, o.x, o.y, o.z, 1];
    const m = new Float32Array(mul(args.defaultProjectionData.mainMatrix, model));

    gl.useProgram(this.prog);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.prog, "u_matrix"), false, m);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, this.verts, gl.DYNAMIC_DRAW);
    const aPos = gl.getAttribLocation(this.prog, "a_pos"), aCol = gl.getAttribLocation(this.prog, "a_col");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(aCol);
    gl.vertexAttribPointer(aCol, 3, gl.FLOAT, false, 24, 12);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.drawArrays(gl.TRIANGLES, 0, this.count);
    gl.disableVertexAttribArray(aPos);
    gl.disableVertexAttribArray(aCol);
  }
}
