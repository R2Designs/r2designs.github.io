// Everything behind the board: nebula, stars, ringed planet, sun, asteroids.
import * as THREE from 'three';

export const WORLDS = [
  { name: 'Violet Nebula', hint: 'Gas giant with rings', deep: '#04040d', a: '#3a1d86', b: '#0d4f8c', c: '#c04bd6', planet: ['#1b1f5e', '#5a4fd0', '#a9b8ff', '#e6d9ff'], air: '#7c8cff', ring: '#cdbbff', sun: '#fff1dc', key: '#ffe9d2', fill: '#6d7cff' },
  { name: 'Ember Reach', hint: 'Molten world, red giant', deep: '#080305', a: '#7a1f1a', b: '#4a1540', c: '#ff8a3c', planet: ['#1c0a0a', '#6e2114', '#d8602a', '#ffd08a'], air: '#ff7a45', ring: '#ffb98a', sun: '#ffb27a', key: '#ffd0a6', fill: '#a04a8a' },
  { name: 'Glacier Halo', hint: 'Frozen ocean moon', deep: '#02070c', a: '#0c5a6e', b: '#133a7a', c: '#59e0c8', planet: ['#0b3350', '#2f86a8', '#a8e4ee', '#ffffff'], air: '#7fe9ff', ring: '#bff3ff', sun: '#eaf8ff', key: '#eaf6ff', fill: '#3aa0c8' },
];

const NOISE = `
float hash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<6;i++){s+=a*noise(p);p=p*2.03+7.1;a*=.5;}return s;}`;
const col = (c) => new THREE.Color(c);
export const SUN = new THREE.Vector3(-0.62, 0.42, -0.66).normalize();

export class Space {
  constructor(renderer, scene, lite) {
    this.r = renderer; this.scene = scene; this.group = new THREE.Group(); scene.add(this.group);
    this.sky = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false,
      uniforms: { deep: { value: col('#000') }, a: { value: col('#000') }, b: { value: col('#000') }, c: { value: col('#000') }, sunC: { value: col('#fff') }, sun: { value: SUN } },
      vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec3 d;uniform vec3 deep,a,b,c,sunC,sun;${NOISE}
      void main(){vec3 p=normalize(d);vec3 q=p*2.1+vec3(fbm(p*2.6),fbm(p*2.6+4.),fbm(p*2.6+9.))*1.5;
      float n=fbm(q),m=fbm(q*1.7+3.),k=fbm(p*5.+n*2.);
      vec3 o=deep;o=mix(o,a,smoothstep(.42,.86,n)*.75);o=mix(o,b,smoothstep(.45,.9,m)*.6);
      o+=c*pow(smoothstep(.5,.86,n*k*2.),2.)*.42;o*=.45+.75*smoothstep(.3,.75,k);
      float s=max(dot(p,sun),0.);o+=sunC*(pow(s,900.)*4.+pow(s,60.)*.35+pow(s,8.)*.1);
            gl_FragColor=vec4(o,1.);}` });
    this.skyScene = new THREE.Scene(); this.skyScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 48, 32), this.sky));
    this.cube = new THREE.WebGLCubeRenderTarget(lite ? 768 : 1280, { type: THREE.HalfFloatType, generateMipmaps: false });
    this.pmrem = new THREE.PMREMGenerator(renderer);

    // twinkling stars
    const n = lite ? 1800 : 4200, pos = new Float32Array(n * 3), s = new Float32Array(n * 2), v = new THREE.Vector3();
    for (let i = 0; i < n; i++) { v.randomDirection().multiplyScalar(170); v.toArray(pos, i * 3); s[i * 2] = 0.7 + Math.random() ** 7 * 3.6; s[i * 2 + 1] = Math.random() * 6.28; }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); sg.setAttribute('s', new THREE.BufferAttribute(s, 2));
    this.starMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 }, dpr: { value: 1 } },
      vertexShader: 'attribute vec2 s;uniform float t,dpr;varying float a;void main(){a=.55+.45*sin(t*(.4+s.y*.2)+s.y*9.);gl_PointSize=s.x*dpr*1.6;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'varying float a;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(vec3(.9,.94,1.)*1.3,a*smoothstep(.5,.05,d));}' });
    this.stars = new THREE.Points(sg, this.starMat); this.stars.frustumCulled = false; this.group.add(this.stars);

    // planet, with its surface baked once into a texture
    this.bakeMat = new THREE.ShaderMaterial({ uniforms: { c0: { value: col('#000') }, c1: { value: col('#000') }, c2: { value: col('#000') }, c3: { value: col('#000') }, kind: { value: 0 } },
      vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `varying vec2 u;uniform vec3 c0,c1,c2,c3;uniform float kind;${NOISE}
      void main(){float la=(u.y-.5)*3.14159,lo=u.x*6.28318;vec3 p=vec3(cos(la)*cos(lo),sin(la),cos(la)*sin(lo));float n;
      if(kind<.5){float w=fbm(p*3.)*.5+fbm(p*vec3(5.,14.,5.))*.32;n=.5+.5*sin(p.y*15.+w*6.5);n=mix(n,fbm(p*vec3(3.,26.,3.)+w),.45);}
      else if(kind<1.5){float r=abs(fbm(p*3.4+fbm(p*6.))-.5)*2.;n=pow(1.-r,9.)*1.05+fbm(p*9.)*.32;}
      else{n=fbm(p*2.6+fbm(p*5.)*1.3);n=smoothstep(.3,.72,n);n=mix(n,1.,smoothstep(.62,.85,abs(p.y)));n-=pow(1.-abs(fbm(p*7.)-.5)*2.,14.)*.5;}
      vec3 o=mix(c0,c1,smoothstep(0.,.42,n));o=mix(o,c2,smoothstep(.38,.74,n));o=mix(o,c3,smoothstep(.76,1.02,n));gl_FragColor=vec4(o,1.);}` });
    this.bakeRT = new THREE.WebGLRenderTarget(1536, 768, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.bakeRT.texture.wrapS = THREE.RepeatWrapping; this.bakeRT.texture.anisotropy = 4;
    this.planetMat = new THREE.ShaderMaterial({ uniforms: { map: { value: this.bakeRT.texture }, sun: { value: SUN }, air: { value: col('#fff') }, glow: { value: 0 } },
      vertexShader: 'varying vec3 n,w;varying vec2 u;void main(){u=uv;n=normalize(mat3(modelMatrix)*normal);vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
      fragmentShader: `varying vec3 n,w;varying vec2 u;uniform sampler2D map;uniform vec3 sun,air;uniform float glow;
      void main(){vec3 c=texture2D(map,u).rgb;vec3 N=normalize(n);float l=smoothstep(-.18,.9,dot(N,sun));float f=pow(1.-max(dot(N,normalize(cameraPosition-w)),0.),3.2);
      vec3 o=c*(l*1.15+.035)+c*c*glow*1.4+air*f*(l*1.25+.07);gl_FragColor=vec4(o,1.);}` });
    this.planet = new THREE.Mesh(new THREE.SphereGeometry(30, 96, 64), this.planetMat); this.planet.position.set(26, -44, -52); this.planet.rotation.z = 0.35;
    this.halo = new THREE.Mesh(new THREE.SphereGeometry(31.6, 64, 48), new THREE.ShaderMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { air: this.planetMat.uniforms.air, sun: { value: SUN } },
      vertexShader: 'varying vec3 n,w;void main(){n=normalize(mat3(modelMatrix)*normal);vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
      fragmentShader: 'varying vec3 n,w;uniform vec3 air,sun;void main(){float d=max(dot(-normalize(n),normalize(cameraPosition-w)),0.);gl_FragColor=vec4(air,pow(d*2.6,2.2)*.5*smoothstep(-.4,.8,dot(normalize(n),sun)));}' }));
    this.halo.position.copy(this.planet.position);
    this.ringMat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: { c: { value: col('#fff') } },
      vertexShader: 'varying float r;void main(){r=length(position.xy);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying float r;uniform vec3 c;${NOISE}void main(){float t=(r-39.)/27.;float n=noise(vec3(r*1.7,2.,0.))*.6+noise(vec3(r*6.,5.,0.))*.4;float a=smoothstep(0.,.08,t)*smoothstep(1.,.75,t)*(.12+.65*n*n);a*=1.-.85*smoothstep(.02,.0,abs(t-.56)-.02);gl_FragColor=vec4(c*(.3+n*.45),a*.5);}` });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(39, 66, 160, 1), this.ringMat); this.ring.position.copy(this.planet.position); this.ring.rotation.set(-1.2, 0.32, 0);
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(3.2, 40, 28), new THREE.MeshStandardMaterial({ color: '#8d93a8', roughness: 1, flatShading: false })); this.moon.position.set(-46, 9, -58);
    this.group.add(this.planet, this.halo, this.ring, this.moon);

    // asteroid belt
    const c = lite ? 110 : 240, ag = new THREE.IcosahedronGeometry(1, 1), ap = ag.attributes.position;
    for (let i = 0; i < ap.count; i++) { v.fromBufferAttribute(ap, i); const k = 0.78 + 0.4 * Math.abs(Math.sin(v.x * 5.1) * Math.cos(v.y * 4.3 + v.z * 3.7)); ap.setXYZ(i, v.x * k, v.y * k * 0.8, v.z * k); }
    ag.computeVertexNormals();
    this.belt = new THREE.InstancedMesh(ag, new THREE.MeshStandardMaterial({ color: '#5b5870', roughness: 0.95, metalness: 0.1, flatShading: true }), c);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3();
    for (let i = 0; i < c; i++) { const a = Math.random() * 6.283, r = 10.5 + Math.random() ** 1.6 * 13; e.set(a * 3, a * 7, a); m.compose(v.set(Math.cos(a) * r, (Math.random() - 0.62) * 3 - 0.8, Math.sin(a) * r), q.setFromEuler(e), sc.setScalar(0.03 + Math.random() ** 4 * 0.32)); this.belt.setMatrixAt(i, m); }
    this.group.add(this.belt);

    this.key = new THREE.DirectionalLight('#fff', 3.1); this.key.position.copy(SUN).multiplyScalar(16).add(new THREE.Vector3(0, 6, 0)); this.key.castShadow = true;
    const cam = this.key.shadow.camera; cam.left = cam.bottom = -6.2; cam.right = cam.top = 6.2; cam.near = 4; cam.far = 36; this.key.shadow.mapSize.set(lite ? 1024 : 2048, lite ? 1024 : 2048); this.key.shadow.bias = -0.0006; this.key.shadow.normalBias = 0.02;
    this.fill = new THREE.DirectionalLight('#fff', 1.1); this.fill.position.set(9, 7, 10); this.hemi = new THREE.HemisphereLight('#cdd6ff', '#1a1030', 0.9);
    scene.add(this.key, this.fill, this.hemi);
  }

  set(i) {
    const w = WORLDS[i] ?? WORLDS[0], u = this.sky.uniforms, b = this.bakeMat.uniforms;
    for (const k of ['deep', 'a', 'b', 'c']) u[k].value.set(w[k]); u.sunC.value.set(w.sun);
    w.planet.forEach((c, k) => b['c' + k].value.set(c)); b.kind.value = i; this.planetMat.uniforms.air.value.set(w.air); this.planetMat.uniforms.glow.value = i === 1 ? 1 : 0; this.ringMat.uniforms.c.value.set(w.ring); this.ring.visible = i !== 1;
    this.key.color.set(w.key); this.fill.color.set(w.fill);
    const cc = new THREE.CubeCamera(0.1, 100, this.cube), tm = this.r.toneMapping; this.r.toneMapping = THREE.NoToneMapping; cc.update(this.r, this.skyScene); this.r.toneMapping = tm;
    this.scene.background = this.cube.texture; this.env?.dispose(); this.env = this.pmrem.fromCubemap(this.cube.texture); this.scene.environment = this.env.texture; this.scene.environmentIntensity = 1.6;
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.bakeMat), s = new THREE.Scene(); quad.frustumCulled = false; s.add(quad);
    this.r.setRenderTarget(this.bakeRT); this.r.render(s, new THREE.Camera()); this.r.setRenderTarget(null); quad.geometry.dispose();
  }

  tick(t, dt) { this.starMat.uniforms.t.value = t; this.planet.rotation.y = t * 0.006; this.belt.rotation.y += dt * 0.008; }
}
