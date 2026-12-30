// What sits behind the board: plain dark space with small, still stars, or a theme's sea. Plus the lights.
import * as THREE from 'three';
import { T } from '../theme.js';
import { sea } from './sea.js';

const SUN = new THREE.Vector3(-0.62, 0.42, -0.66).normalize();

export class Space {
  constructor(renderer, scene, lite) {
    scene.background = new THREE.Color(T.deep);
    const n = lite ? 420 : 700, pos = new Float32Array(n * 3), s = new Float32Array(n), v = new THREE.Vector3();
    for (let i = 0; i < n; i++) { v.randomDirection().multiplyScalar(170); v.toArray(pos, i * 3); s[i] = Math.random() ** 5; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('s', new THREE.BufferAttribute(s, 1));
    this.starMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { dpr: { value: 1 } },
      vertexShader: 'attribute float s;uniform float dpr;varying float a;void main(){a=.22+.5*s;gl_PointSize=(1.5+1.7*s)*dpr;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'varying float a;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(.82,.87,1.,a*smoothstep(.5,.2,d));}' });
    this.stars = new THREE.Points(g, this.starMat); this.stars.frustumCulled = false; scene.add(this.stars);

    this.scene = scene; this.dress();

    // Soft studio light, never seen directly: it gives metal and glass something to reflect.
    const room = new THREE.Scene(); room.background = new THREE.Color('#141a2c');
    for (const [c, k, x, y, z, w, h] of [['#fff1de', 9, -6, 7, -5, 7, 4], ['#9fb4ff', 4, 8, 4, 5, 5, 6], ['#ffffff', 5, 0, 10, 0, 6, 6]]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); }
    const pm = new THREE.PMREMGenerator(renderer); this.env = pm.fromScene(room, 0.03); pm.dispose(); scene.environment = this.env.texture; scene.environmentIntensity = 0.2;

    this.key = new THREE.DirectionalLight('#fff0dc', 2.6); this.key.position.copy(SUN).multiplyScalar(16).add(new THREE.Vector3(0, 6, 0)); this.key.castShadow = true;
    const cam = this.key.shadow.camera; cam.left = cam.bottom = -6.2; cam.right = cam.top = 6.2; cam.near = 4; cam.far = 36; this.key.shadow.mapSize.set(lite ? 1024 : 2048, lite ? 1024 : 2048); this.key.shadow.bias = -0.0006; this.key.shadow.normalBias = 0.02;
    this.fill = new THREE.DirectionalLight('#e8eaf4', 0.5); this.fill.position.set(9, 7, 10); this.hemi = new THREE.HemisphereLight('#dfe5ff', '#2a2c38', 0.9);
    scene.add(this.key, this.fill, this.hemi);
  }
  // Stars, or the theme's own sea.
  dress() {
    this.scene.background.set(T.deep); this.stars.visible = !T.sea;
    if (T.sea && !this.sea) this.scene.add((this.sea = sea(T.sea))); if (this.sea) this.sea.visible = !!T.sea;
  }
  tick(t) { if (this.sea?.visible) this.sea.userData.t.value = t; }
}
