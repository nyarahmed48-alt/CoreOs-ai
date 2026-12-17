import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { FloodlightSpot } from './Stadium';

export type TimeOfDay = 'day' | 'sunset' | 'night';
export type WeatherId = 'clear' | 'overcast' | 'rain';

export const TIMES: { id: TimeOfDay; label: string }[] = [
  { id: 'day', label: 'Day' }, { id: 'sunset', label: 'Sunset' }, { id: 'night', label: 'Night' },
];
export const WEATHERS: { id: WeatherId; label: string }[] = [
  { id: 'clear', label: 'Clear' }, { id: 'overcast', label: 'Overcast / Mist' }, { id: 'rain', label: 'Rain' },
];

export interface LookSettings {
  exposure: number;
  bloomStrength: number;
  bloomThreshold: number;
}

const BEAM_VERT = `
varying vec3 vN; varying vec3 vV; varying float vH;
void main(){
  vN = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vV = normalize(-mv.xyz);
  vH = uv.y;
  gl_Position = projectionMatrix * mv;
}`;
const BEAM_FRAG = `
uniform vec3 uColor; uniform float uIntensity; uniform float uTime;
varying vec3 vN; varying vec3 vV; varying float vH;
void main(){
  float edge = pow(abs(dot(vN, vV)), 2.2);
  float fall = mix(0.05, 1.0, pow(vH, 1.6));
  float flicker = 0.92 + 0.08 * sin(uTime * 1.7 + vH * 9.0);
  gl_FragColor = vec4(uColor * uIntensity * edge * fall * flicker, 1.0);
}`;

const RAIN_VERT = `
uniform float uTime; uniform vec3 uCenter; uniform vec2 uWind; attribute float aEnd;
void main(){
  vec3 p = position;
  p.y = mod(p.y - uTime * 22.0, 40.0);
  p.x = uCenter.x + mod(p.x - uCenter.x + 30.0, 60.0) - 30.0 - uWind.x * aEnd * 0.04;
  p.z = uCenter.z + mod(p.z - uCenter.z + 30.0, 60.0) - 30.0 - uWind.y * aEnd * 0.04;
  p.y += aEnd * 0.75;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const RAIN_FRAG = `
uniform float uOpacity;
void main(){ gl_FragColor = vec4(0.75, 0.82, 0.95, uOpacity); }`;

/**
 * Sky, sun / floodlight key light (shadow-casting, fitted around the action),
 * hemisphere fill, fog / mist, volumetric light beams, rain and a PMREM
 * environment map for PBR reflections (wet pitch sheen, ball clearcoat).
 */
export class Environment {
  readonly group = new THREE.Group();
  readonly key: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly look: LookSettings;
  private readonly keyDir = new THREE.Vector3();
  private rain: THREE.LineSegments | null = null;
  private rainMat: THREE.ShaderMaterial | null = null;
  private beams: THREE.ShaderMaterial[] = [];
  private envRT: THREE.WebGLRenderTarget | null = null;
  private time = 0;
  readonly rainIntensity: number;

  constructor(
    scene: THREE.Scene, renderer: THREE.WebGLRenderer, readonly timeOfDay: TimeOfDay, readonly weather: WeatherId,
    floodlights: FloodlightSpot[], highQuality: boolean,
  ) {
    const night = timeOfDay === 'night';
    const sunset = timeOfDay === 'sunset';
    const overcast = weather !== 'clear';
    this.rainIntensity = weather === 'rain' ? 1 : 0;

    // --- sky ---
    const skyScene = new THREE.Scene();
    if (night) {
      const sky = this.nightSky(overcast);
      this.group.add(sky);
      skyScene.add(sky.clone());
    } else {
      const sky = new Sky();
      sky.scale.setScalar(4000);
      const u = sky.material.uniforms;
      u['turbidity']!.value = overcast ? 14 : sunset ? 6 : 3;
      u['rayleigh']!.value = overcast ? 0.6 : sunset ? 2.4 : 1.2;
      u['mieCoefficient']!.value = overcast ? 0.02 : 0.005;
      u['mieDirectionalG']!.value = sunset ? 0.92 : 0.8;
      const elev = sunset ? 6 : 52;
      const azim = sunset ? -60 : 140;
      const phi = THREE.MathUtils.degToRad(90 - elev), theta = THREE.MathUtils.degToRad(azim);
      const sun = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
      u['sunPosition']!.value.copy(sun);
      this.keyDir.copy(sun);
      this.group.add(sky);
      const s2 = new Sky();
      s2.scale.setScalar(4000);
      (Object.keys(u) as string[]).forEach((k) => { s2.material.uniforms[k]!.value = u[k]!.value; });
      skyScene.add(s2);
    }

    // --- lights ---
    const keyColor = night ? new THREE.Color(0xeaf2ff) : sunset ? new THREE.Color(0xffc58a) : new THREE.Color(0xfff6e8);
    const keyIntensity = night ? 2.4 : sunset ? 2.6 : overcast ? 1.6 : 3.4;
    this.key = new THREE.DirectionalLight(keyColor, keyIntensity);
    if (night) this.keyDir.set(0.35, 1, 0.45).normalize();
    this.key.castShadow = true;
    const sm = highQuality ? 4096 : 2048;
    this.key.shadow.mapSize.set(sm, sm);
    const cam = this.key.shadow.camera;
    cam.left = -34; cam.right = 34; cam.top = 34; cam.bottom = -34;
    cam.near = 1; cam.far = 260;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.03;
    this.key.shadow.radius = 3;
    this.group.add(this.key, this.key.target);

    const sky = night ? 0x1a2238 : sunset ? 0xffb37a : overcast ? 0xb7c0c8 : 0xcfe6ff;
    const ground = night ? 0x0b1408 : 0x2f4a22;
    this.hemi = new THREE.HemisphereLight(sky, ground, night ? 0.45 : overcast ? 1.4 : sunset ? 0.8 : 1.05);
    this.group.add(this.hemi);

    if (night) {
      // fill spots from the towers for pools of light / multiple soft shadows look
      for (const f of floodlights.slice(0, 4)) {
        const spot = new THREE.SpotLight(0xf3f7ff, 450, 260, 0.55, 0.75, 1.6);
        spot.position.copy(f.pos);
        spot.target.position.copy(f.target);
        this.group.add(spot, spot.target);
      }
    }

    // --- volumetric beams ---
    if (night) {
      const beamIntensity = weather === 'rain' ? 0.11 : overcast ? 0.08 : 0.04;
      for (const f of floodlights) {
        const mat = new THREE.ShaderMaterial({
          vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG,
          uniforms: { uColor: { value: new THREE.Color(0xdfe9ff) }, uIntensity: { value: beamIntensity }, uTime: { value: Math.random() * 10 } },
          transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        });
        this.beams.push(mat);
        const len = f.pos.distanceTo(f.target);
        const geo = new THREE.CylinderGeometry(1.2, 20, len, 36, 1, true);
        const cone = new THREE.Mesh(geo, mat);
        cone.position.copy(f.pos).add(f.target).multiplyScalar(0.5);
        cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), f.pos.clone().sub(f.target).normalize());
        cone.renderOrder = 5;
        this.group.add(cone);
      }
    }

    // --- fog / mist ---
    const fogColor = night ? (weather === 'rain' ? 0x10141c : 0x0a0d14) : sunset ? 0xd9a27a : overcast ? 0xaab4bd : 0xc9dcef;
    const density = weather === 'rain' ? (night ? 0.0075 : 0.006) : overcast ? 0.0045 : night ? 0.0012 : 0.0009;
    scene.fog = new THREE.FogExp2(fogColor, density);
    scene.background = night ? new THREE.Color(0x05070c) : null;

    // --- rain ---
    if (weather === 'rain') {
      const n = 6500;
      const pos = new Float32Array(n * 6);
      const end = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        const x = (Math.random() - 0.5) * 60, y = Math.random() * 40, z = (Math.random() - 0.5) * 60;
        pos.set([x, y, z, x, y, z], i * 6);
        end[i * 2] = 0;
        end[i * 2 + 1] = 1;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
      this.rainMat = new THREE.ShaderMaterial({
        vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false,
        uniforms: { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uWind: { value: new THREE.Vector2(3, 1) }, uOpacity: { value: night ? 0.26 : 0.2 } },
      });
      this.rain = new THREE.LineSegments(geo, this.rainMat);
      this.rain.frustumCulled = false;
      this.group.add(this.rain);
    }

    // --- environment map for reflections ---
    const pmrem = new THREE.PMREMGenerator(renderer);
    if (night) {
      for (const f of floodlights) {
        const lamp = new THREE.Mesh(new THREE.PlaneGeometry(14, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 6, 6) }));
        lamp.position.copy(f.pos);
        lamp.lookAt(0, 0, 0);
        skyScene.add(lamp);
      }
      skyScene.add(new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0a1a0a })));
    }
    this.envRT = pmrem.fromScene(skyScene, 0.03);
    scene.environment = this.envRT.texture;
    // the analytic sky is very bright HDR: keep image-based lighting to a reflection accent by day
    scene.environmentIntensity = night ? 0.9 : sunset ? 0.35 : 0.22;
    pmrem.dispose();

    this.look = night
      ? { exposure: 1.0, bloomStrength: 0.75, bloomThreshold: 0.82 }
      : sunset ? { exposure: 0.62, bloomStrength: 0.3, bloomThreshold: 2.6 }
        : { exposure: overcast ? 0.7 : 0.55, bloomStrength: 0.15, bloomThreshold: 3.5 };
  }

  private nightSky(overcast: boolean): THREE.Object3D {
    const g = new THREE.Group();
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { top: { value: new THREE.Color(overcast ? 0x0d1018 : 0x02040b) }, bottom: { value: new THREE.Color(overcast ? 0x1d2330 : 0x0b1328) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ gl_FragColor = vec4(mix(bottom, top, smoothstep(-0.05, 0.5, vP.y)), 1.0);}',
    });
    g.add(new THREE.Mesh(new THREE.SphereGeometry(1800, 32, 16), mat));
    if (!overcast) {
      const n = 1500;
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const v = new THREE.Vector3().randomDirection();
        v.y = Math.abs(v.y) * 0.9 + 0.1;
        v.normalize().multiplyScalar(1700);
        pos.set([v.x, v.y, v.z], i * 3);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, fog: false })));
    }
    return g;
  }

  /** Fit the shadow frustum around the focus (snapped to texels to avoid shimmer). */
  update(dt: number, focus: THREE.Vector3, camera: THREE.Camera, wind: THREE.Vector3): void {
    this.time += dt;
    const texel = 68 / this.key.shadow.mapSize.x;
    const fx = Math.round(focus.x / texel) * texel;
    const fz = Math.round(focus.z / texel) * texel;
    this.key.target.position.set(fx, 0, fz);
    this.key.position.set(fx + this.keyDir.x * 120, this.keyDir.y * 120, fz + this.keyDir.z * 120);
    this.key.target.updateMatrixWorld();
    for (const b of this.beams) b.uniforms.uTime!.value = this.time;
    if (this.rainMat) {
      this.rainMat.uniforms.uTime!.value = this.time;
      (this.rainMat.uniforms.uCenter!.value as THREE.Vector3).copy(camera.position);
      (this.rainMat.uniforms.uWind!.value as THREE.Vector2).set(wind.x * 6 + 2, wind.z * 6 + 1);
    }
  }

  dispose(): void {
    this.envRT?.dispose();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments || o instanceof THREE.Points) {
        o.geometry.dispose();
        const m = o.material as THREE.Material | THREE.Material[];
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m.dispose();
      }
    });
  }
}
