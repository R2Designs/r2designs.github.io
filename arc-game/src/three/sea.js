// The Island background: calm water with a sandy shore, one soft line of foam, and a hazy sky for the low views.
import * as THREE from 'three';
import { HEX } from '../shared/engine.js';

const SIZE = 14, N = 256; // the shore map covers 14 by 14 units around the board
// How far every point is from the nearest tile, worked out once so the water costs little to draw.
function shoreMap() {
  const d = new Uint16Array(N * N), S = Math.sqrt(3) / 2;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = ((i + 0.5) / N - 0.5) * SIZE, z = ((j + 0.5) / N - 0.5) * SIZE; let m = 9;
    for (const h of HEX) { // distance to a flat-top hexagon
      const a = Math.abs(x - h.x), b = Math.abs(z - h.z);
      const e = Math.max(b, a * S + b * 0.5) - S; if (e < m) m = e;
    }
    d[j * N + i] = THREE.DataUtils.toHalfFloat(m);
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RedFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
const c = (v) => ({ value: new THREE.Color(v) });

export function sea({ deep, shallow, sand, foam, haze, sky }) {
  const g = new THREE.Group(), u = { t: { value: 0 }, shore: { value: shoreMap() }, deep: c(deep), shallow: c(shallow), sand: c(sand), foam: c(foam), haze: c(haze) };
  const water = new THREE.Mesh(new THREE.PlaneGeometry(360, 360).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: u, depthWrite: false,
    vertexShader: 'varying vec2 p;void main(){p=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec2 p;uniform float t;uniform sampler2D shore;uniform vec3 deep,shallow,sand,foam,haze;
      float h(vec2 i){i=fract(i*vec2(.1031,.1030));i+=dot(i,i.yx+33.33);return fract((i.x+i.y)*i.x);}
      float n(vec2 x){vec2 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      void main(){
        float far=length(p),d=texture2D(shore,p/${SIZE}.+.5).r+(n(p*2.3+40.)-.5)*.13;
        vec3 k=mix(shallow,deep,smoothstep(.1,2.1,d));
        float r=n(p*1.5+vec2(t*.05,-t*.03)+n(p*1.1-t*.04)*1.4);
        k+=shallow*pow(1.-abs(2.*r-1.),7.)*.1*(1.-smoothstep(5.,26.,far));
        float line=.3+.035*sin(t*.6+n(p*.8)*6.);
        k=mix(k,foam,(1.-smoothstep(.0,.035,abs(d-line)))*.42);
        k=mix(k,sand,1.-smoothstep(.13,.2,d));
        gl_FragColor=vec4(mix(k,haze,smoothstep(16.,110.,far)),1.);}` }));
  water.position.y = -0.07; water.renderOrder = -1;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(175, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { haze: c(haze), sky: c(sky) },
    vertexShader: 'varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying vec3 v;uniform vec3 haze,sky;void main(){gl_FragColor=vec4(mix(haze,sky,smoothstep(0.,.42,normalize(v).y)),1.);}' }));
  dome.renderOrder = -2; g.add(dome, water); g.userData.t = u.t; return g;
}
