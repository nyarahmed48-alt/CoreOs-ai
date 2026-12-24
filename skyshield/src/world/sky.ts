import * as THREE from 'three';
import { isLite } from '../core/materials';
import { Sky } from 'three/addons/objects/Sky.js';
import type { Game } from '../core/game';
import type { Weather } from '../core/settings';
import { clamp, lerp, rand } from '../core/rng';
import { cloudLayer } from './shaders';

/** The stock sky writes radiance far above display white in every direction. Compress it (hue-preserving) under a ceiling and keep a small sun. */
function calmSky(sky: Sky) {
  const m = sky.material; const from = 'gl_FragColor = vec4( texColor, 1.0 );';
  if (!m.fragmentShader.includes(from)) console.warn('Sky shader changed: glare fix not applied');
  m.fragmentShader = m.fragmentShader.replace(from, `
    float peak = max( max( texColor.r, texColor.g ), max( texColor.b, 1e-5 ) );
    texColor = min( texColor, vec3( 1e4 ) ) / peak * ( SKY_MAX * ( 1.0 - exp( -peak / SKY_MAX ) ) );
    float day = smoothstep( -0.05, 0.15, vSunDirection.y ); float cs = max( cosTheta, 0.0 );
    texColor = mix( texColor, texColor * vec3( 0.8, 0.9, 1.0 ), day * smoothstep( 0.0, 0.6, direction.y ) );
    texColor += day * showSunDisc * vec3( 1.0, 0.86, 0.62 ) * ( 2.5 * smoothstep( 0.99985, 0.99993, cs ) + 0.22 * pow( cs, 900.0 ) );
    gl_FragColor = vec4( texColor, 1.0 );`);
  m.defines = { ...m.defines, SKY_MAX: '0.68' };
  if (m.uniforms.cloudCoverage) m.uniforms.cloudCoverage.value = 0; // we draw our own weather-driven cloud deck
  m.needsUpdate = true;
}

/** Physically-based sky (Rayleigh/Mie scattering), sun/moon cycle, weather, environment map for PBR reflections. */
export class SkySystem {
  sky = new Sky(); sun = new THREE.DirectionalLight(0xffffff, 3); hemi = new THREE.HemisphereLight(0xbcd2ff, 0x4a4438, 0.6);
  sunDir = new THREE.Vector3(); night = 0; ambientLevel = 1; raining = false; weather: Weather = 'CLEAR'; hour = 17;
  private pmrem: THREE.PMREMGenerator; private envRT?: THREE.WebGLRenderTarget; private envScene = new THREE.Scene(); private envSky = new Sky();
  private envKey = ''; private stars: THREE.Points; private lightningT = 0; private lightningLight = new THREE.DirectionalLight(0xcfd8ff, 0);
  private storm = false; private fogDensity = 0.0002; private clouds = cloudLayer(); private cloudT = 0;

  constructor(private game: Game) {
    const s = game.scene; calmSky(this.sky); calmSky(this.envSky); this.envSky.material.uniforms.showSunDisc.value = 0;
    this.sky.scale.setScalar(450000); s.add(this.sky);
    this.envSky.scale.setScalar(10000); this.envScene.add(this.envSky);
    this.sun.castShadow = game.profile.shadows;
    const sz = game.profile.shadowMap; this.sun.shadow.mapSize.set(sz, sz);
    const ext = game.settings.quality === 'ULTRA' ? 750 : 450; const c = this.sun.shadow.camera; c.left = -ext; c.right = ext; c.top = ext; c.bottom = -ext; c.near = 10; c.far = 4000;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.6;
    s.add(this.sun, this.sun.target, this.hemi, this.lightningLight);
    s.fog = new THREE.FogExp2(0x9fb3c8, 0.0002);
    this.pmrem = new THREE.PMREMGenerator(game.renderer);
    // stars
    const n = 2500, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const v = new THREE.Vector3(rand(-1, 1), rand(0.05, 1), rand(-1, 1)).normalize().multiplyScalar(40000); p.set([v.x, v.y, v.z], i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    s.add(this.stars); s.add(this.clouds.mesh);
  }

  setTime(hour: number) { this.hour = ((hour % 24) + 24) % 24; }
  setWeather(w: Weather) { this.weather = w; this.raining = w === 'RAIN' || w === 'STORM'; this.storm = w === 'STORM'; this.game.fx.setRain(this.raining); this.envKey = ''; }

  update(dt: number) {
    const g = this.game; const h = this.hour;
    // sun path: rises 6h east, sets 18h west; slight southern tilt
    const dayT = (h - 6) / 12; const elev = Math.sin(dayT * Math.PI) * 62 * Math.PI / 180; const az = lerp(-1.6, 1.6, dayT);
    this.sunDir.set(Math.sin(az) * Math.cos(elev), Math.sin(elev), -Math.cos(az) * Math.cos(elev) * 0.6 - 0.4).normalize();
    const sunUp = this.sunDir.y;
    this.night = clamp(1 - (sunUp + 0.06) / 0.2, 0, 1);
    const w = this.weather; const cloudy = w === 'OVERCAST' || this.raining ? 1 : w === 'FOG' || w === 'DUST' ? 0.6 : 0;
    const u = this.sky.material.uniforms;
    u.turbidity.value = w === 'DUST' ? 18 : lerp(3.2, 14, cloudy); u.rayleigh.value = w === 'DUST' ? 0.6 : lerp(1.6, 3.6, cloudy * 0.5) + (1 - sunUp) * 0.4;
    u.mieCoefficient.value = lerp(0.004, 0.02, cloudy); u.mieDirectionalG.value = 0.82;
    const skyDir = this.sunDir.clone(); if (this.night > 0.5) skyDir.y = Math.max(skyDir.y, -0.08);
    u.sunPosition.value.copy(skyDir);
    // lights
    const dayI = clamp(sunUp * 4, 0, 1) * (1 - cloudy * 0.65);
    const warm = clamp(1 - sunUp * 3, 0, 1); // golden hour
    if (this.night < 1) {
      this.sun.color.setRGB(1, lerp(0.96, 0.62, warm), lerp(0.9, 0.38, warm));
      this.sun.intensity = 4.6 * dayI;
      this.sun.position.copy(this.sunDir).multiplyScalar(1500);
    }
    if (this.night > 0.3) { // moonlight
      this.sun.color.setRGB(0.55, 0.65, 0.95); this.sun.intensity = 0.7 * this.night * (1 - cloudy * 0.5);
      this.sun.position.set(-600, 1100, 400);
    }
    const t = g.cams.target; this.sun.position.add(t); this.sun.target.position.copy(t);
    this.hemi.intensity = lerp(isLite() ? 0.4 : 0.22, isLite() ? 3.6 : 1.25, 1 - this.night) * (1 - cloudy * 0.25);
    this.hemi.color.setRGB(lerp(0.25, 0.75, 1 - this.night), lerp(0.3, 0.82, 1 - this.night), lerp(0.5, 1, 1 - this.night));
    this.hemi.groundColor.setHex(g.city.biome.id === 'desert' ? 0x6b5536 : 0x3f3c33);
    this.ambientLevel = lerp(0.18, 1, 1 - this.night) * (1 - cloudy * 0.3);
    (this.stars.material as THREE.PointsMaterial).opacity = this.night * (1 - cloudy);
    // fog
    const biomeHaze = g.city.biome.haze; const fogC = new THREE.Color(g.city.biome.fogTint);
    let dens = 0.00012 * biomeHaze;
    if (w === 'OVERCAST') dens = 0.00028; if (this.raining) dens = 0.0005; if (w === 'FOG') dens = 0.0016; if (w === 'DUST') { dens = 0.0011; fogC.setHex(0xc79a62); }
    this.fogDensity = lerp(this.fogDensity, dens, 1 - Math.exp(-dt * 2));
    const fog = g.scene.fog as THREE.FogExp2; fog.density = this.fogDensity;
    fog.color.copy(fogC).multiplyScalar(lerp(0.05, 1, 1 - this.night) * (1 - cloudy * 0.3)).lerp(new THREE.Color(1, 0.6, 0.35), warm * 0.25 * (1 - this.night));
    g.renderer.toneMappingExposure = lerp(0.85, 0.66, 1 - this.night) * g.settings.brightness;
    // building window glow strength: interior lights read much stronger at night
    g.cityUniforms.uNight.value = lerp(0.025, 1.0, this.night) + cloudy * 0.12;
    // environment map for reflections (rebuilt when lighting changes noticeably)
    const key = `${Math.round(h * 4)}|${w}`;
    if (key !== this.envKey) { this.envKey = key; this.rebuildEnv(); }
    // clouds: coverage follows weather, lit by the current sun colour
    const cu = this.clouds.u; this.cloudT += dt; cu.uTime.value = this.cloudT; cu.uSun.value.copy(this.sunDir);
    cu.uCover.value = lerp(cu.uCover.value, w === 'CLEAR' ? 0.38 : w === 'OVERCAST' ? 0.78 : this.raining ? 0.88 : w === 'FOG' ? 0.6 : 0.22, 1 - Math.exp(-dt));
    cu.uSunCol.value.copy(this.sun.color).multiplyScalar(this.night > 0.5 ? 0.25 : 1.05); cu.uAmb.value = lerp(0.12, 1, 1 - this.night) * (this.storm ? 0.55 : 1); cu.uWind.value.set(g.fx.wind.x, g.fx.wind.z);
    this.clouds.mesh.position.set(g.camera.position.x, w === 'FOG' ? 900 : 2600, g.camera.position.z);
    // lightning
    if (this.storm) { this.lightningT -= dt; if (this.lightningT <= 0) { this.lightningT = rand(4, 14); this.strike(); } }
    this.lightningLight.intensity = Math.max(0, this.lightningLight.intensity - dt * 30);
  }
  private strike() {
    this.lightningLight.position.set(rand(-1, 1) * 3000, 4000, rand(-1, 1) * 3000); this.lightningLight.intensity = 9;
    const t = this.game.cams.target; const pos = new THREE.Vector3(t.x + rand(-4000, 4000), 0, t.z + rand(-4000, 4000));
    this.game.audio.thunder(pos);
    setTimeout(() => { this.lightningLight.intensity = 6; }, 90);
  }
  private rebuildEnv() {
    if (isLite()) return; // no reflective materials: the sky light above is raised instead
    const u = this.envSky.material.uniforms, s = this.sky.material.uniforms;
    for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) u[k].value = s[k].value;
    u.sunPosition.value.copy(s.sunPosition.value);
    this.envRT?.dispose();
    this.envRT = this.pmrem.fromScene(this.envScene, 0, 1, 20000);
    this.game.scene.environment = this.envRT.texture;
    this.game.scene.environmentIntensity = lerp(0.08, 1.7, 1 - this.night);
  }
}
