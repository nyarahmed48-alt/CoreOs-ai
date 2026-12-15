import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CARS, CAR_ORDER, TRAFFIC_TYPES, PAINTS, RIMS, LEATHERS, UPGRADES, DASH, SERVICE, BOOT_TRAFFIC, TRAFFIC_FLEET } from './cars.js';
import { makeSplashes } from './water.js';
import { Vehicle, roadHeight } from './physics.js';
import { City, Walkers, P, N, N as N_, nodePos } from './city.js';
import { MAPS, RoadWorld, RoadTraffic, RoadWalkers } from './world.js';
import { Radio } from './radio.js';
import { Traffic } from './traffic.js';
import { Audio } from './audio.js';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const money = () => (save.set.sandbox ? '∞' : fmt(save.money));
const fmt = n => '$' + Math.round(n).toLocaleString('en-US');
let seed = 4242; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

// ------------------------------------------------------------------ save
const DEF_SET = { steer: 'wheel', pedals: 'slider', wheelDeg: '360', steerSens: 1, camSens: 1, camDist: 6.5, auto: true, units: 'kmh', quality: -1, volume: 0.8,
  opacity: 0.85, scale: 1, sandbox: false, weather: 'auto', radioVol: 0.5, aidTC: 1, aidABS: 1, aidESC: 1, timeMode: 'auto', vibe: true, autoRes: true, fps: false };
let save;
try { save = JSON.parse(localStorage.getItem('mcd_save_v1')); } catch (e) { save = null; }
save = { money: 2500, owned: ['meridian'], current: 'meridian', custom: {}, rep: 4.0, ratings: [], trips: 0, earned: 0, set: {}, layout: {}, fuel: {}, ...(save || {}) };
if (!CARS[save.current]) save.current = 'meridian';
save.set = { ...DEF_SET, ...save.set };
const S = save.set;
if (S.quality < 0) S.quality = /Android|iPad|iPhone|Mobile/.test(navigator.userAgent) ? 1 : 2;
const afford = c => S.sandbox || save.money >= c;
const spend = c => { if (!S.sandbox) save.money -= c; };
const persist = () => { try { localStorage.setItem('mcd_save_v1', JSON.stringify(save)); } catch (e) { /* storage unavailable */ } };
const custom = id => (save.custom[id] ||= { paint: null, rim: null, tint: 1, leather: null, ride: 0, night: false, up: { engine: 0, tyres: 0, brakes: 0, weight: 0 } });

// ------------------------------------------------------------------ renderer / scene
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: S.quality >= 1, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, [1, 1.3, 1.75][S.quality])); const PR0 = renderer.getPixelRatio();
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = S.quality > 0; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 2500);
const resize = () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();

const sky = new Sky(); sky.scale.setScalar(4000);
const su = sky.material.uniforms; su.turbidity.value = 4; su.rayleigh.value = 1.2; su.mieCoefficient.value = 0.004; su.mieDirectionalG.value = 0.8;
const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(55), THREE.MathUtils.degToRad(210));
su.sunPosition.value.copy(sunDir);
scene.add(sky);
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene(); const sky2 = new Sky(); sky2.scale.setScalar(100); Object.assign(sky2.material.uniforms, THREE.UniformsUtils.clone(su));
sky2.material.uniforms.sunPosition.value.copy(sunDir); envScene.add(sky2);
const ground2 = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x404448 })); ground2.position.y = -2; envScene.add(ground2);
scene.environment = pmrem.fromScene(envScene, 0.02).texture;
scene.fog = new THREE.Fog(0xb9c7d4, 120, [380, 600, 900][S.quality]);
const hemi = new THREE.HemisphereLight(0xcfe2ff, 0x4a4436, 0.45); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1dc, 2.6); sun.position.copy(sunDir).multiplyScalar(200);
sun.castShadow = S.quality > 0; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 3;
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 10, far: 450 }); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.05;
scene.add(sun, sun.target);

// ------------------------------------------------------------------ day / night
let tod = 12.5, night = 0, lightsOn = false;
const fogDay = new THREE.Color(0xb9c7d4), fogDusk = new THREE.Color(0xd09a72), fogNight = new THREE.Color(0x0b1020);
let lampMats = [];
function updateTime(dt) {
  tod = S.timeMode === 'auto' ? (tod + dt / 50) % 24 : { day: 13, dusk: 18.9, night: 23 }[S.timeMode] ?? 13;   // 20-minute day
  const el = Math.sin((tod - 6.2) / 12 * Math.PI);            // sun elevation proxy: 1 noon, -1 midnight
  const elev = Math.max(-0.25, el) * 70;                       // degrees
  sunDir.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elev), THREE.MathUtils.degToRad(210 + (tod - 12) * 8));
  su.sunPosition.value.copy(sunDir);
  const day = THREE.MathUtils.smoothstep(el, -0.12, 0.35);
  night = 1 - THREE.MathUtils.smoothstep(el, -0.2, 0.08);
  sun.intensity = 2.8 * day; hemi.intensity = 0.2 + 0.3 * day;
  hemi.color.setRGB(0.55 + 0.26 * day, 0.62 + 0.27 * day, 1);
  renderer.toneMappingExposure = 0.45 + 0.55 * day;
  scene.environmentIntensity = 0.12 + 0.88 * day;
  const dusk = Math.max(0, 1 - Math.abs(el - 0.05) / 0.25) * (1 - night);
  scene.fog.color.copy(fogDay).lerp(fogDusk, dusk).lerp(fogNight, night);
  lightsOn = night > 0.25;
  lampMats.forEach(m => { m.emissiveIntensity = 0.2 + night * 6; });
}
// ------------------------------------------------------------------ loading
const loader = new GLTFLoader();
const prog = {}; let total = 9;
const setProg = () => {
  const done = Object.values(prog).reduce((a, b) => a + b, 0) / total;
  $('prog').firstElementChild.style.width = (done * 100).toFixed(0) + '%';
  $('ptext').textContent = `Loading city and cars… ${(done * 100).toFixed(0)}%`;
};
const load = (url, key) => new Promise((res, rej) => loader.load(url, g => { prog[key] = 1; setProg(); res(g); },
  e => { if (e.total) { prog[key] = e.loaded / e.total * 0.95; setProg(); } }, rej));

const MODELS = {}, MODEL_P = {}; let URLS = {};
let city, traffic, walkers, player, pv, audio = new Audio();

// ------------------------------------------------------------------ car models
function tuneMaterial(m) {
  const n = m.name || '';
  if (/Glass/.test(n)) return new THREE.MeshStandardMaterial({ name: n, color: 0x0b1216, metalness: 0.2, roughness: 0.04, transparent: true, opacity: 0.6, depthWrite: false, envMapIntensity: 1.6 });
  if (/Lens_Clear/.test(n)) return new THREE.MeshStandardMaterial({ name: n, color: 0xffffff, metalness: 0, roughness: 0.02, transparent: true, opacity: 0.18, depthWrite: false });
  if (m.emissiveIntensity > 1) m.emissiveIntensity = /DRL/.test(n) ? 3 : /Tail/.test(n) ? 1.6 : /Brake/.test(n) ? 0.15 : /Head/.test(n) ? 2 : /Ambient/.test(n) ? 0.6 : Math.min(m.emissiveIntensity, 2);
  m.envMapIntensity = /Paint/.test(n) ? 1.3 : 1;
  return m;
}
function carParts(id) {
  const g = MODELS[id], root = g.scene;
  const nodes = {}; root.children.forEach(c => { nodes[c.name] = c; });
  const find = re => root.children.find(c => re.test(c.name));
  const wheels = ['FL', 'FR', 'RL', 'RR'].map(k => find(new RegExp('_Wheel_' + k + '$')));
  const fl = wheels[0].position, rl = wheels[2].position;
  const sp = CARS[id];
  const wb = fl.x - rl.x, a = wb * (1 - sp.wf), b = wb * sp.wf, cgx = fl.x - a;
  const box = new THREE.Box3().setFromObject(find(/_Body$/));
  return { root, wheels, find, geo: { wb, a, b, r: fl.y, cgx, halfL: (box.max.x - box.min.x) / 2, halfW: (box.max.z - box.min.z) / 2, roof: box.max.y, box } };
}

// Player car: full detail, own materials (customisable), steerable wheels.
function makePlayerCar(id) {
  const { root, wheels, find, geo } = carParts(id);
  const car = new THREE.Group(), off = new THREE.Group(), body = new THREE.Group();
  off.position.x = -geo.cgx; car.add(off); off.add(body);
  const clone = root.clone(true);
  const mats = {};
  clone.traverse(o => {
    if (o.isMesh) {
      o.material = tuneMaterial(o.material.clone());
      mats[o.material.name] ||= []; mats[o.material.name].push(o.material);
      o.castShadow = true; o.receiveShadow = S.quality > 1;
    }
  });
  const pivots = {};
  for (const c of [...clone.children]) {
    const m = c.name.match(/_(Wheel|Brake)_(FL|FR|RL|RR)$/);
    if (m) {
      const k = m[2];
      if (!pivots[k]) { pivots[k] = new THREE.Group(); pivots[k].position.copy(c.position); off.add(pivots[k]); }
      c.position.set(0, 0, 0); pivots[k].add(c);
      if (m[1] === 'Wheel') { pivots[k].wheel = c; pivots[k].base = c.quaternion.clone(); }
    } else body.add(c);
  }
  const hood = body.children.find(c => /_Hood$/.test(c.name)) || null;  // origin sits on the hinge
  const engine = body.children.find(c => /^ENG_.*Root$/.test(c.name)); if (engine) engine.visible = false;
  car.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(body.children.find(c => /_Body$/.test(c.name))).translate(new THREE.Vector3(geo.cgx, 0, 0));
  const blinkMat = new THREE.MeshStandardMaterial({ color: 0x553300, emissive: 0xff9a00, emissiveIntensity: 0 });
  const blinkGeo = new THREE.BoxGeometry(0.07, 0.05, 0.1);
  const lamps = { L: [], R: [] };
  for (const [fx, fy] of [[bb.max.x - 0.08, bb.min.y + (bb.max.y - bb.min.y) * 0.42], [bb.min.x + 0.08, bb.min.y + (bb.max.y - bb.min.y) * 0.5]])
    for (const [k, sz] of [['L', -1], ['R', 1]]) {
      const m = new THREE.Mesh(blinkGeo, blinkMat); m.position.set(fx, fy, sz * (bb.max.z - 0.12)); body.add(m); lamps[k].push(m);
    }
  const sw = body.children.find(c => /_SteeringWheel$/.test(c.name));
  // game-view tweak: drop the wheel a little so the gauges show over the rim (like a real seat set-up)
  if (sw) { sw.position.y -= 0.055; sw.position.x -= 0.015; }
  const lampSets = lamps;
  const heads = [];
  for (const sz of [-1, 1]) {
    const L = new THREE.SpotLight(0xfff3dd, 0, 70, 0.5, 0.45, 1.2);
    L.position.set(bb.max.x - 0.15, bb.min.y + (bb.max.y - bb.min.y) * 0.4, sz * (bb.max.z - 0.35));
    L.target.position.set(bb.max.x + 12, -1.2, sz * 0.8); body.add(L, L.target); heads.push(L);
  }
  const sock = body.children.find(c => /SOCKET_Camera_FirstPerson/.test(c.name));
  const dash = {};
  // infotainment canvas follows the screen's real shape (portrait screens on some cars)
  let infoPortrait = false;
  body.traverse(o => { if (o.isMesh && /M_Screen_Infotainment/.test(o.material && o.material.name || '')) { o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox, sz = b.getSize(new THREE.Vector3()); infoPortrait = sz.y > Math.max(sz.x, sz.z) * 1.05; } });
  for (const [key, w, h] of [['Cluster', 1024, 320], ['Infotainment', infoPortrait ? 450 : 800, infoPortrait ? 770 : 450]]) {
    const list = mats['M_Screen_' + key]; if (!list) continue;
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const tex = new THREE.CanvasTexture(cv); tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace;
    list.forEach(m => { m.map = tex; m.emissiveMap = tex; m.emissive = new THREE.Color(1, 1, 1); m.emissiveIntensity = 1; m.color.set(0); m.needsUpdate = true; });
    dash[key] = { cv, x: cv.getContext('2d'), tex };
  }
  const wipers = body.children.filter(c => /_Wiper_\d$/.test(c.name)).map(o => ({ o, q: o.quaternion.clone() }));
  const brushes = []; body.traverse(o => { if (/_Brush_[LR]$/.test(o.name)) brushes.push({ o, q: o.quaternion.clone(), s: /_L$/.test(o.name) ? 1 : -1, a: 0 }); });
  car.userData = { wipers, brushes, hood, engine, blinkMat, hoodA: 0, lampSets, heads, dash, id, off, body, pivots, mats, sw, swBase: sw && sw.quaternion.clone(), sock, geo };
  scene.add(car);
  return car;
}

// Traffic car: merged per material once per type, wheels as single vertex-coloured meshes (few draw calls).
const aiCache = {};
function bakeColoured(geos) {
  const g = mergeGeometries(geos.map(([geo, mat, mtx]) => {
    let x = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(x.attributes)) if (k !== 'position' && k !== 'normal') x.deleteAttribute(k);
    x.applyMatrix4(mtx);
    const c = (mat.color || new THREE.Color(1, 1, 1)).clone();
    const arr = new Float32Array(x.attributes.position.count * 3);
    for (let i = 0; i < arr.length; i += 3) { arr[i] = c.r; arr[i + 1] = c.g; arr[i + 2] = c.b; }
    x.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return x;
  }));
  return g;
}
function aiTemplate(id) {
  if (aiCache[id]) return aiCache[id];
  const { root, wheels, geo } = carParts(id);
  root.updateMatrixWorld(true);
  const buckets = { paint: [], glass: [], light: [], brake: [], misc: [], bar1: [], bar2: [] };
  const lightMats = {};
  root.traverse(o => {
    if (!o.isMesh) return;
    let p = o; while (p.parent && p.parent !== root) p = p.parent;
    const nm = p.name;
    if (/_(Wheel|Brake)_|_Interior$|_Seats$|_SteeringWheel$|_Screen_|^ENG_/.test(nm)) return;
    const mn = o.material.name || '';
    const mtx = o.matrixWorld.clone();
    if (/Paint_/.test(mn)) buckets.paint.push([o.geometry, o.material, mtx]);
    else if (/Glass/.test(mn)) buckets.glass.push([o.geometry, o.material, mtx]);
    else if (/Light_Brake/.test(mn)) buckets.brake.push([o.geometry, o.material, mtx]);
    else if (/Light_Bar[RA]/.test(mn)) buckets.bar1.push([o.geometry, o.material, mtx]);
    else if (/Light_BarB/.test(mn)) buckets.bar2.push([o.geometry, o.material, mtx]);
    else if (/Light_|Lens_Clear/.test(mn)) { buckets.light.push([o.geometry, o.material, mtx]); }
    else buckets.misc.push([o.geometry, o.material, mtx]);
  });
  const t = {};
  for (const [k, list] of Object.entries(buckets)) if (list.length) t[k] = bakeColoured(list);
  const w = wheels[0]; const wl = [];
  w.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(w.matrixWorld).invert();
  w.traverse(o => { if (o.isMesh) wl.push([o.geometry, o.material, new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)]); });
  t.wheel = bakeColoured(wl);
  t.wheelPos = wheels.map(x => x.position.clone()); t.wheelQ = wheels.map(x => x.quaternion.clone());
  t.geo = geo;
  return (aiCache[id] = t);
}
const aiLights = []; let aiNight = false, blinkClock = false;
const blinkGeoAI = new THREE.BoxGeometry(0.08, 0.06, 0.12), blinkMatAI = new THREE.MeshBasicMaterial({ color: 0xffa000, toneMapped: false });
const aiLightNight = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
const sharedAI = {
  glass: new THREE.MeshStandardMaterial({ color: 0x0b1216, metalness: 0.3, roughness: 0.05, envMapIntensity: 1.5 }),
  light: new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0x332222, roughness: 0.2 }),
  misc: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.5, roughness: 0.35 }),
  wheel: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.6, roughness: 0.45 }),
};
function makeAICar(id) {
  const t = aiTemplate(id);
  const root = new THREE.Group(), off = new THREE.Group(); off.position.x = -t.geo.cgx; root.add(off);
  const svc = CARS[id] && CARS[id].service;
  const paint = svc ? new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.3, roughness: 0.3 }) : new THREE.MeshStandardMaterial({ color: id === 'meridian' && rnd() < 0.7 ? 0xd9a00a : PAINTS[Math.floor(rnd() * PAINTS.length)], metalness: 0.55, roughness: 0.3, envMapIntensity: 1.3 });
  const b1 = new THREE.MeshBasicMaterial({ color: svc === 'dot' ? 0xff9a00 : 0xff2a1a, toneMapped: false }), b2 = new THREE.MeshBasicMaterial({ color: svc === 'dot' ? 0xff9a00 : 0x2a5aff, toneMapped: false });
  const brake = new THREE.MeshStandardMaterial({ color: 0x300000, emissive: 0xff0000, emissiveIntensity: 0.1 });
  const add = (geo, mat) => { if (!geo) return; const m = new THREE.Mesh(geo, mat); m.castShadow = S.quality > 1; off.add(m); };
  add(t.paint, paint); add(t.glass, sharedAI.glass); add(t.light, sharedAI.light); if (t.light) aiLights.push(off.children[off.children.length - 1]); add(t.brake, brake); add(t.misc, sharedAI.misc); add(t.bar1, b1); add(t.bar2, b2);
  const pv = t.wheelPos.map((p, k) => { const g = new THREE.Group(); g.position.copy(p); const m = new THREE.Mesh(t.wheel, sharedAI.wheel); m.quaternion.copy(t.wheelQ[k]); g.add(m); off.add(g); return { g, m, q: t.wheelQ[k] }; });
  scene.add(root);
  const bb = t.geo.box, bl = { L: [], R: [] };
  for (const [fx, fy] of [[bb.max.x - 0.06, bb.min.y + (bb.max.y - bb.min.y) * 0.42], [bb.min.x + 0.06, bb.min.y + (bb.max.y - bb.min.y) * 0.52]])
    for (const [k, sz] of [['L', -1], ['R', 1]]) { const m = new THREE.Mesh(blinkGeoAI, blinkMatAI); m.position.set(fx, fy, sz * (bb.max.z - 0.1)); m.visible = false; off.add(m); bl[k].push(m); }
  const Z = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion();
  return { root, r: t.geo.r, geo: t.geo,
    setBlink(b) { const on = b && blinkClock; bl.L.forEach(m => { m.visible = !!(on && (b < 0 || b === 2)); }); bl.R.forEach(m => { m.visible = !!(on && b > 0); }); },
    flash(on) { const f = (performance.now() % 300) < 150; b1.color.setScalar(0).setHex(svc === 'dot' ? (on ? 0xff9a00 : 0x221100) : (f ? 0xff2a1a : 0x220000)); b2.color.setHex(svc === 'dot' ? (on ? 0x221100 : 0xff9a00) : (f ? 0x000822 : 0x2a5aff)); },
    wheelSpin(s, st) { pv.forEach((w, k) => { q.setFromAxisAngle(Z, -s); w.m.quaternion.copy(q).multiply(w.q); if (k < 2) w.g.rotation.y = st; }); },
    setBrake(on) { brake.emissiveIntensity = on ? 3 : 0.1; } };
}

// ------------------------------------------------------------------ player setup / customisation
function applyCustom(car) {
  const c = custom(car.userData.id), M = car.userData.mats;
  const each = (re, f) => { for (const [k, list] of Object.entries(M)) if (re.test(k)) list.forEach(f); };
  if (c.paint) each(/^M_Paint_/, m => m.color.set(c.paint));
  else each(/^M_Paint_/, m => { if (m.userData.orig) m.color.copy(m.userData.orig); });
  each(/^M_Paint_/, m => { m.userData.orig ||= m.color.clone(); });
  if (c.rim) each(/M_Alloy_Graphite/, m => m.color.set(c.rim));
  each(/Glass/, m => { m.opacity = [0.35, 0.6, 0.8, 0.93][c.tint]; });
  if (c.leather) each(/M_Leather_Cognac/, m => m.color.set(c.leather));
  each(/^M_Chrome$|M_Badge_Chrome|M_Alloy_Machined/, m => { m.userData.oc ||= m.color.clone(); m.userData.or ??= m.roughness; m.color.copy(c.night ? new THREE.Color(0x0a0a0a) : m.userData.oc); m.roughness = c.night ? 0.15 : m.userData.or; });
  car.userData.off.position.y = c.ride * 0.012;
  const up = { ...(c.tune || {}) }; for (const k in c.up) up[k] = UPGRADES[k].steps[c.up[k]];
  if (pv) pv.setTune(up);
}
function spawnPlayer(id, at) {
  const prev = player ? { x: pv.x, z: pv.z, h: pv.h } : null;
  if (drone) { scene.remove(drone.m); drone = null; droneSound(false); }
  if (player) scene.remove(player);
  player = makePlayerCar(id);
  const c = custom(id);
  const up = {}; for (const k in c.up) up[k] = UPGRADES[k].steps[c.up[k]];
  pv = new Vehicle(CARS[id], player.userData.geo, up);
  pv.fuel = save.fuel[id] ?? 1; pv.damage = c.damage || 0; pv.wear = c.wear ?? 1; pv.align = 0;   // no damage pull: the car tracks straight with hands off
  const p = at || prev || city.spawn;
  Object.assign(pv, { x: p.x, z: p.z, h: p.h });
  applyCustom(player);
  pv.manual = S.auto === false || S.auto === 'false';
  pv.aids = { tc: +S.aidTC, abs: +S.aidABS, esc: +S.aidESC };
  audio.setProfile(CARS[id].sound);
  save.current = id; persist();
  camSnap = true; mountDrone(); if (typeof updateFootControls === 'function' && joyEl) updateFootControls();
}

// ------------------------------------------------------------------ blinkers & hood
let blink = 0, blinkT = 0, blinkOn = false, blinkH0 = 0, hoodOpen = false; // blink: -1 left, 1 right, 2 hazard
function setBlink(b) { blink = blink === b ? 0 : b; blinkH0 = pv.h; blinkT = 0; blinkOn = false; audio.click(); }
function toggleHood() {
  if (!player.userData.hood) return;
  if (!hoodOpen && pv.speed > 1.5) { toast('Stop the car to open the hood', 1.2); return; }
  hoodOpen = !hoodOpen; if (hoodOpen) { player.userData.engine && (player.userData.engine.visible = true); toast('Drag to look around the engine', 1.6); }
}
function updateBlink(dt) {
  if (blink === -1 || blink === 1) {
    let dh = pv.h - blinkH0; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    if (Math.abs(dh) > 1.1 && Math.abs(pv.steer) < 0.15) blink = 0;       // auto-cancel after the turn
  }
  blinkT -= dt; if (blink && blinkT <= 0) { blinkT = 0.38; blinkOn = !blinkOn; audio.click(); }
  if (!blink) blinkOn = false;
  const L = blinkOn && (blink === -1 || blink === 2), R = blinkOn && (blink === 1 || blink === 2);
  const ud = player.userData;
  $('blinkHUD').textContent = (L ? '◀' : '\u2003') + (R ? '▶' : '\u2003');
  ctl('bl').classList.toggle('lit', L); ctl('br').classList.toggle('lit', R);
  return { L, R };
}
// ------------------------------------------------------------------ damage
let crackTex = null;
function makeCrack() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d');
  x.strokeStyle = 'rgba(235,240,245,0.9)'; x.lineWidth = 1.6;
  for (const [ox, oy] of [[180, 300], [380, 220]]) for (let k = 0; k < 16; k++) {
    let px = ox, py = oy, a = k / 16 * 6.28 + Math.random() * 0.3; x.beginPath(); x.moveTo(px, py);
    for (let j = 0; j < 8; j++) { a += (Math.random() - 0.5) * 0.6; px += Math.cos(a) * 30; py += Math.sin(a) * 30; x.lineTo(px, py); } x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function dentables() {
  const ud = player.userData;
  if (!ud.dent) { ud.dent = []; ud.body.traverse(o => { if (o.isMesh && !/_Interior|_Seats|_SteeringWheel|_Screen_|ENG_|Glass/.test(o.name + (o.parent ? o.parent.name : '')) && !/Glass|Leather/.test(o.material.name)) ud.dent.push(o); }); }
  return ud.dent;
}
function dent(hit, amt) {
  player.updateMatrixWorld(true);
  const W = new THREE.Vector3(hit.x, player.position.y + 0.65, hit.z), dir = new THREE.Vector3(hit.nx, 0, hit.nz);
  for (const o of dentables()) {
    if (!o.userData.orig) { o.geometry = o.geometry.clone(); o.userData.orig = o.geometry.attributes.position.array.slice(); }
    const inv = o.matrixWorld.clone().invert(), P0 = W.clone().applyMatrix4(inv), dl = dir.clone().transformDirection(inv);
    const pos = o.geometry.attributes.position, a = pos.array, orig = o.userData.orig; let moved = false;
    for (let k = 0; k < a.length; k += 3) {
      const dx = a[k] - P0.x, dy = (a[k + 1] - P0.y) * 0.6, dz = a[k + 2] - P0.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > 0.8) continue;
      const f = amt * (1 - d / 0.8) ** 2;
      const nx = a[k] + dl.x * f, ny = a[k + 1] + dl.y * f - f * 0.15, nz = a[k + 2] + dl.z * f;
      if (Math.hypot(nx - orig[k], ny - orig[k + 1], nz - orig[k + 2]) > 0.3) continue;
      a[k] = nx; a[k + 1] = ny; a[k + 2] = nz; moved = true;
    }
    if (moved) { pos.needsUpdate = true; o.geometry.computeVertexNormals(); }
  }
}
function repairVisual() {
  const ud = player.userData;
  for (const o of ud.dent || []) if (o.userData.orig) { o.geometry.attributes.position.array.set(o.userData.orig); o.geometry.attributes.position.needsUpdate = true; o.geometry.computeVertexNormals(); }
  (ud.mats['M_Glass_Tinted'] || []).forEach(m => { m.map = null; m.color.set(0x0b1216); m.needsUpdate = true; });
}
const smokeN = 60, smokeGeo = new THREE.BufferGeometry(), smokeArr = new Float32Array(smokeN * 3), smokeLife = new Float32Array(smokeN);
smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokeArr, 3));
const puffTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
const smoke = new THREE.Points(smokeGeo, new THREE.PointsMaterial({ color: 0x6a6a6a, size: 1.4, map: puffTex, alphaTest: 0.01, transparent: true, opacity: 0.4, depthWrite: false }));
smoke.frustumCulled = false; scene.add(smoke);
let smokeK = 0, smokeAcc = 0;
function updateSmoke(dt) {
  if (pv.damage > 0.55) {
    smokeAcc += dt * (pv.damage - 0.5) * 40;
    while (smokeAcc > 1) {
      smokeAcc--; const k = smokeK++ % smokeN, f = pv.geo.a * 0.75;
      smokeArr[k * 3] = pv.x + Math.cos(pv.h) * f + (Math.random() - 0.5) * 0.6; smokeArr[k * 3 + 1] = 1.0; smokeArr[k * 3 + 2] = pv.z - Math.sin(pv.h) * f + (Math.random() - 0.5) * 0.6; smokeLife[k] = 2.5;
    }
  }
  for (let k = 0; k < smokeN; k++) { if (smokeLife[k] > 0) { smokeLife[k] -= dt; smokeArr[k * 3 + 1] += dt * 1.4; } else smokeArr[k * 3 + 1] = -50; }
  smokeGeo.attributes.position.needsUpdate = true;
  smoke.material.color.setHex(pv.damage > 0.85 ? 0x262626 : pv.damage > 0.7 ? 0x444444 : 0x6a6a6a); smoke.material.opacity = 0.35 + Math.max(0, pv.damage - 0.6) * 0.8;
}
// ------------------------------------------------------------------ weather
let wet = 0, rainTarget = 0, weatherT = 40;
const rainN = [1500, 3000, 5000][S.quality], rainArr = new Float32Array(rainN * 6), rainGeo = new THREE.BufferGeometry();
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainArr, 3));
const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xaab4c0, transparent: true, opacity: 0.45 }));
rain.frustumCulled = false; scene.add(rain);
for (let k = 0; k < rainN; k++) { rainArr[k * 6] = (Math.random() - 0.5) * 60; rainArr[k * 6 + 1] = Math.random() * 30; rainArr[k * 6 + 2] = (Math.random() - 0.5) * 60; }
// weather follows the day: a forecast per in-game day (morning mist, afternoon showers or a storm, sometimes a wet night)
let fc = null, fcDay = -1, dayN = 0, todPrev = 12.5, mist = 0, mistT = 0;
function makeForecast() {
  const f = { mist: rnd() < 0.5, rain: null, night: rnd() < 0.2 };
  if (rnd() < 0.55) { const a = 11 + rnd() * 8; f.rain = { a, b: a + 1.5 + rnd() * 2.5, k: rnd() < 0.28 ? 1 : 0.55 }; }
  return f;
}
const hh = h => String(Math.floor(h)).padStart(2, '0') + ':' + String(Math.floor((h % 1) * 60)).padStart(2, '0');
function fcText(f) {
  const p = [];
  if (f.mist) p.push('mist early on'); 
  if (f.rain) p.push((f.rain.k > 0.8 ? 'a storm' : 'showers') + ' from about ' + hh(f.rain.a) + ' to ' + hh(f.rain.b)); else p.push('dry through the afternoon');
  if (f.night) p.push('light rain tonight');
  return p.join(', ');
}
function dayWeather(dt) {
  if (tod < todPrev - 12) dayN++; todPrev = tod;
  if (fcDay !== dayN) { fc = makeForecast(); fcDay = dayN; }
  const h = tod; let r = 0;
  if (fc.rain && h >= fc.rain.a && h < fc.rain.b) r = fc.rain.k;
  if (fc.night && (h > 21.5 || h < 2)) r = Math.max(r, 0.45);
  if (r !== rainTarget) { if (r > rainTarget) toast(r > 0.8 ? '⛈ Storm rolling in' : '🌧 Rain starting', 1.5); else if (!r) toast('🌤 The rain is clearing', 1.4); rainTarget = r; }
  mistT = fc.mist && h > 4.8 && h < 8.6 ? 1 : 0;
  if (!fc.told && h > 6.4 && h < 7.5) { fc.told = 1; toast('📻 Forecast: ' + fcText(fc), 3.2); }
}
function updateWeather(dt) {
  if (S.weather === 'auto') dayWeather(dt);
  else { mistT = 0; rainTarget = { clear: 0, rain: 0.6, storm: 1 }[S.weather] ?? 0; }
  mist += (mistT - mist) * Math.min(1, dt * 0.15);
  wet += (rainTarget - wet) * Math.min(1, dt * 0.25);
  const n = Math.floor(rainN * wet); rain.visible = n > 10; rainGeo.setDrawRange(0, n * 2);
  if (rain.visible) {
    rain.position.set(camera.position.x, camera.position.y - 12, camera.position.z);
    const fall = (22 + wet * 8) * dt, wind = 3 * wet * dt;
    for (let k = 0; k < n; k++) {
      const i = k * 6; let y = rainArr[i + 1] - fall; if (y < 0) y += 30;
      rainArr[i] += wind; if (rainArr[i] > 30) rainArr[i] -= 60;
      rainArr[i + 1] = y; rainArr[i + 3] = rainArr[i] + wind * 4; rainArr[i + 4] = y + 0.7; rainArr[i + 5] = rainArr[i + 2];
    }
    rainGeo.attributes.position.needsUpdate = true;
  }
  for (const m of city.roadMats) { m.userData.c0 ||= m.color.clone(); m.color.copy(m.userData.c0).multiplyScalar(1 - 0.4 * wet); m.roughness = 0.92 - 0.7 * wet; m.envMapIntensity = 1 + wet * 2; }
  pv.grip = 1 - 0.3 * wet;
  sun.intensity *= 1 - 0.75 * wet; renderer.toneMappingExposure *= 1 - 0.2 * wet;
  scene.fog.color.lerp(new THREE.Color(0x6d757e).multiplyScalar(0.25 + 0.75 * (1 - night)), wet * 0.8);
  scene.fog.near = 120 - 90 * wet; scene.fog.far = [380, 600, 900][S.quality] * (1 - 0.55 * wet);
  if (mist > 0.01) { scene.fog.near += (12 - scene.fog.near) * mist; scene.fog.far *= 1 - 0.62 * mist; scene.fog.color.lerp(new THREE.Color(0xc4cad0).multiplyScalar(0.35 + 0.65 * (1 - night)), mist * 0.75); }
  su.turbidity.value = 4 + wet * 16; su.rayleigh.value = 1.2 - wet * 0.9;
  radio.setRain(wet);
  if (wet > 0.85 && Math.random() < dt * 0.04) { audio.crash(0.6); hemi.intensity += 2; }   // distant thunder + flash
}
// ------------------------------------------------------------------ radio
const radio = new Radio(audio);
function radioNext() { toast('📻 ' + radio.cycle(), 1.4); }
// ------------------------------------------------------------------ input
const input = { steer: 0, gas: 0, brake: 0, hand: 0, keys: {}, steerTouch: null, gasT: 0, brakeT: 0 };
addEventListener('keydown', e => {
  input.keys[e.code] = true;
  if (e.code === 'KeyC') cycleCam(); if (e.code === 'KeyH' && !e.repeat) hornPress(true);
  if (e.code === 'KeyE' || e.code === 'Enter') doAction(); if (e.code === 'Escape' || e.code === 'KeyM') toggleMenu();
  if (e.code === 'KeyR') toggleGear(); if (e.code === 'Digit1' || e.code === 'BracketLeft') setBlink(-1); if (e.code === 'Digit2' || e.code === 'BracketRight') setBlink(1); if (e.code === 'Digit3') setBlink(2); if (e.code === 'KeyO') toggleHood(); if (e.code === 'KeyN') radioNext(); if (e.code === 'KeyB') toggleRadioPanel(); if (e.code === 'KeyQ') shift(-1); if (e.code === 'KeyZ') shift(1);
  if (e.code === 'KeyK') toggleCruise(); if (e.code === 'KeyV') cycleWiper(); if (e.code === 'KeyP') togglePhone(); if (e.code === 'KeyL') toggleSiren(); if (e.code === 'KeyG') setBlink(2); if (e.code === 'KeyF') toggleFoot(); if (e.code === 'KeyY') { if (RP.on) stopReplay(); else startReplay(); }
});
addEventListener('keyup', e => { input.keys[e.code] = false; if (e.code === 'KeyH') hornPress(false); });

const ctl = id => $('ctl-' + id);
function bindHold(id, on, off) {
  const el = ctl(id);
  el.addEventListener('pointerdown', e => { if (editMode) return; e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('on'); on(e); });
  const end = e => { if (editMode) return; el.classList.remove('on'); off && off(e); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}
// pedals: on/off buttons, or sliders where the finger's height on the pedal sets how hard (bottom = feather, top = floor it)
function pedal(id, key) {
  const el = ctl(id); let pid = null;
  const amt = e => { if (S.pedals !== 'slider') return 1; const r = el.getBoundingClientRect(); return clamp((r.bottom - e.clientY) / r.height * 1.15, 0.08, 1); };
  const set = v => { input[key] = v; el.style.setProperty('--f', (v * 100).toFixed(0) + '%'); };
  el.addEventListener('pointerdown', e => { if (editMode) return; e.preventDefault(); pid = e.pointerId; el.setPointerCapture(pid); el.classList.add('on'); set(amt(e)); });
  el.addEventListener('pointermove', e => { if (e.pointerId === pid) set(amt(e)); });
  const end = e => { if (e.pointerId !== pid) return; pid = null; el.classList.remove('on'); set(0); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('lostpointercapture', end);
}
pedal('gas', 'gasT'); pedal('brake', 'brakeT');
bindHold('hand', () => input.hand = 1, () => input.hand = 0);
bindHold('left', () => input.btnSteer = 1, () => input.btnSteer = 0);
bindHold('right', () => input.btnSteer = -1, () => input.btnSteer = 0);
bindHold('horn', () => hornPress(true), () => hornPress(false));
bindHold('cam', () => cycleCam());
bindHold('gear', () => toggleGear());
bindHold('up', () => shift(1)); bindHold('down', () => shift(-1));
bindHold('menu', () => toggleMenu());
bindHold('act', () => doAction());
bindHold('radio', () => duty ? toggleRadioPanel() : radioNext()); bindHold('haz', () => setBlink(2)); bindHold('cruise', () => toggleCruise()); bindHold('wipe', () => cycleWiper()); bindHold('phone', () => togglePhone()); bindHold('siren', () => toggleSiren()); bindHold('bl', () => setBlink(-1)); bindHold('br', () => setBlink(1)); bindHold('hood', () => toggleHood()); bindHold('door', () => toggleFoot());
canvas.addEventListener('pointerdown', () => { if (RP.on) stopReplay(); });
// steering wheel / slider
{
  const el = ctl('steer'); let id = null, a0 = 0, x0 = 0, base = 0, total = 0;
  const range = () => (Number(S.wheelDeg) || 360) * Math.PI / 180;   // wheel rotation for full lock
  const ang = e => { const r = el.getBoundingClientRect(); return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)); };
  el.addEventListener('pointerdown', e => { if (editMode) return; e.preventDefault(); id = e.pointerId; el.setPointerCapture(id); a0 = ang(e); x0 = e.clientX; base = -input.touchSteer || 0; total = base * range() / S.steerSens; });
  el.addEventListener('pointermove', e => {
    if (e.pointerId !== id) return;
    if (S.steer === 'slider') { const w = el.getBoundingClientRect().width / 2; input.touchSteer = clamp(-(e.clientX - x0) / w * 1.2 * S.steerSens, -1, 1); }
    else {   // follow the finger round and round: angles are unwrapped, so the wheel can spin past 180°
      let d = ang(e) - a0; d = Math.atan2(Math.sin(d), Math.cos(d)); a0 = ang(e);
      total = clamp(total + d, -range() / S.steerSens, range() / S.steerSens);
      input.touchSteer = clamp(-(total / range() * S.steerSens), -1, 1);
    }
  });
  const up = e => { if (e.pointerId === id) { id = null; input.touchSteer = 0; } };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
}
// look-around drag on the canvas
let look = { yaw: 0, pitch: 0, id: null, x: 0, y: 0 };
canvas.addEventListener('pointerdown', e => { look.id = e.pointerId; look.x = e.clientX; look.y = e.clientY; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => { if (e.pointerId !== look.id) return; look.yaw -= (e.clientX - look.x) * 0.006 * S.camSens; look.pitch = clamp(look.pitch + (e.clientY - look.y) * 0.004 * S.camSens, -0.4, 0.6); look.x = e.clientX; look.y = e.clientY; });
canvas.addEventListener('pointerup', () => { look.id = null; });
canvas.addEventListener('wheel', e => { S.camDist = clamp(S.camDist + e.deltaY * 0.005, 4, 12); });

function toggleGear() {
  if (pv.speed > 2) { toast(pv.mode === 'R' ? 'Stop to change direction' : 'Stop to engage reverse'); return; }
  pv.mode = pv.mode === 'R' ? 'D' : 'R'; pv.gear = 1;
}
function shift(d) { if (pv.mode !== 'D' || pv.spec.gears.length < 2) return; pv.manual = !(S.auto === true || S.auto === 'true'); if (!pv.manual) return; pv.gear = clamp(pv.gear + d, 1, pv.spec.gears.length); pv.shiftT = 0.2; pv.shifted = 1; }

function readInput(dt) {
  const k = input.keys;
  let steerK = (k.ArrowLeft || k.KeyA ? 1 : 0) - (k.ArrowRight || k.KeyD ? 1 : 0);
  if (input.btnSteer) steerK = input.btnSteer;
  let gas = Math.max(input.gasT, k.ArrowUp || k.KeyW ? 1 : 0), brake = Math.max(input.brakeT, k.ArrowDown || k.KeyS ? 1 : 0);
  let hand = Math.max(input.hand, k.Space ? 1 : 0);
  let target = input.touchSteer ?? 0; if (Math.abs(target) < 0.03) target = 0;   // small dead zone so a resting thumb doesn't creep
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const g of pads) if (g) {
    if (Math.abs(g.axes[0]) > 0.08) target = -g.axes[0];
    gas = Math.max(gas, g.buttons[7]?.value || 0); brake = Math.max(brake, g.buttons[6]?.value || 0); hand = Math.max(hand, g.buttons[0]?.pressed ? 1 : 0);
  }
  if (steerK) { input.steer += clamp(steerK - input.steer, -dt * 4 * S.steerSens, dt * 4 * S.steerSens); }
  else if (input.touchSteer != null && input.touchSteer !== 0 || Math.abs(target) > 0.01) input.steer += (target - input.steer) * Math.min(1, dt * 14);
  else input.steer += (0 - input.steer) * Math.min(1, dt * 8);
  input.gas += (gas - input.gas) * Math.min(1, dt * 9); input.brake += (brake - input.brake) * Math.min(1, dt * 12);
  // automatic reverse: hold brake at standstill
  if (pv.mode === 'D' && brake > 0.5 && pv.speed < 0.4 && gas < 0.1) { input.revHold = (input.revHold || 0) + dt; if (input.revHold > 0.45) { pv.mode = 'R'; input.revHold = 0; } }
  else if (pv.mode === 'R' && gas > 0.5 && pv.speed < 0.4) { pv.mode = 'D'; pv.gear = 1; }
  else input.revHold = 0;
  pv.steer = input.steer;
  if (pv.mode === 'R') { pv.throttle = input.brake; pv.brake = input.gas; } else { pv.throttle = input.gas; pv.brake = input.brake; }
  pv.hand = hand;
  applyCruise();
}

// ------------------------------------------------------------------ camera
let camMode = S.cam ?? 2; const CAMS = ['Chase', 'Far chase', 'Cockpit', 'Bonnet', 'Drone'];
let camSnap = true; const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
function cycleCam() { camMode = (camMode + 1) % CAMS.length; S.cam = camMode; persist(); camT = 0; FC.mode = null; toast(camMode === 4 ? '🛸 Drone camera: it follows you and flies ahead for fly-bys at speed' : CAMS[camMode] + ' camera', camMode === 4 ? 2 : 0.8); }
let camT = 1;
// soft cabin fill so the interior reads in first person (dark headliner otherwise)
const cabinLight = new THREE.PointLight(0xfff1e0, 0, 2.6, 1.2);
function updateCabinLight() {
  const ud = player && player.userData; if (!ud || !ud.body) return;
  if (cabinLight.parent !== ud.body) { ud.body.add(cabinLight); if (ud.sock) cabinLight.position.copy(ud.sock.position).add(new THREE.Vector3(0.25, 0.12, -0.3)); }
  cabinLight.intensity = camMode === 2 ? 1.6 + night * 0.6 : 0;
}
function updateCamera(dt) {
  if (drone && !window.__freeCam) { droneCamera(dt); return; }
  if (foot && !window.__freeCam) { footCamera(dt); return; }
  if (window.__freeCam) { const c = window.__freeCam; camera.position.set(...c.p); camera.lookAt(...c.t); camera.fov = c.fov || 60; camera.updateProjectionMatrix(); return; }
  if (camMode === 4 && !hoodOpen) { followDrone(dt); return; }
  const ud = player.userData, g = ud.geo;
  const f = new THREE.Vector3(Math.cos(pv.h), 0, -Math.sin(pv.h));
  if (look.id === null) { look.yaw *= Math.pow(0.02, dt); look.pitch *= Math.pow(0.05, dt); }
  const yaw = look.yaw + (pv.mode === 'R' && camMode < 2 && pv.speed > 1 ? Math.PI : 0);
  const fy = f.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  let pos, tgt, fov = 60;
  if (ud.hood && ud.hoodA > 0.05 && hoodOpen) {
    player.updateMatrixWorld(true);
    const ep = new THREE.Vector3(); (ud.engine || ud.hood).getWorldPosition(ep);
    const yawE = look.yaw * 1.5;
    const dir = f.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), yawE);
    pos = ep.clone().addScaledVector(dir, 3.0); pos.y += 2.1 + look.pitch * 2; tgt = ep.clone(); tgt.y += 0.15;
    const k = 1 - Math.exp(-dt * 8); camPos.lerp(pos, k); camLook.lerp(tgt, k);
    camera.position.copy(camPos); camera.lookAt(camLook); camera.fov += (55 - camera.fov) * k; camera.updateProjectionMatrix();
    return;
  }
  const base = new THREE.Vector3(pv.x, player.position.y, pv.z);
  if (camMode < 2) {
    const d = (camMode === 0 ? S.camDist : S.camDist * 1.6) * (0.85 + g.halfL / 5) + Math.max(0, g.halfL - 2.6) * 1.6;
    const h = (camMode === 0 ? 1.9 : 3.2) + g.roof * 0.5 + look.pitch * 3;
    pos = base.clone().addScaledVector(fy, -d); pos.y += h;
    tgt = base.clone().addScaledVector(fy, 2.5); tgt.y += 1.1 + Math.max(0, g.roof - 1.8) * 0.5;
    fov = 58 + Math.min(14, pv.speed * 0.25);
  } else {
    player.updateMatrixWorld(true);
    const local = camMode === 2 ? (ud.sock ? ud.sock.position.clone().add(new THREE.Vector3(0.0, 0.025, 0)) : new THREE.Vector3(0, 1.2, 0.38)) : new THREE.Vector3(g.a + g.cgx - 0.6, g.roof + 0.05, 0);
    pos = local.applyMatrix4(camMode === 2 ? ud.body.matrixWorld : ud.off.matrixWorld);
    if (camMode === 2) { const rt = new THREE.Vector3(Math.sin(pv.h), 0, Math.cos(pv.h)); pos.addScaledVector(f, clamp(-pv.ax * 0.006, -0.05, 0.05)).addScaledVector(rt, clamp(pv.ay * 0.004, -0.04, 0.04)); }
    const fwd = fy.clone(); fwd.y = -0.06 - look.pitch * 0.5;
    if (camMode === 2) fwd.applyAxisAngle(new THREE.Vector3(0, 1, 0), pv.steer * 0.12);
    tgt = pos.clone().addScaledVector(fwd, 10);
    fov = (camMode === 2 ? 72 : 68) + Math.min(7, pv.speed * 0.09);
  }
  const k = camSnap ? 1 : camMode >= 2 ? (camT < 1 ? 0.25 : 1) : 1 - Math.exp(-dt * 7);
  camT = Math.min(1, camT + dt * 3);
  camPos.lerp(pos, k); camLook.lerp(tgt, camSnap ? 1 : camMode >= 2 ? (camT < 1 ? 0.25 : 1) : 1 - Math.exp(-dt * 12));
  if (camSnap) { camPos.copy(pos); camLook.copy(tgt); camSnap = false; }
  camera.position.copy(camPos); camera.lookAt(camLook);
  if (camMode === 2) { camera.rotateZ(clamp(-pv.ay * 0.0035, -0.04, 0.04) + (pv.sus ? pv.sus.r * 0.6 : 0)); if (pv.speed > 38) camera.rotateX((Math.random() - 0.5) * 0.0012 * (pv.speed - 38) / 10); }
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 4); camera.updateProjectionMatrix();
  ud.body.visible = true;
}

// follow drone: a camera drone that trails the car, and at speed races ahead, hovers by the road and lets the car blast past
const FC = { mode: null, p: new THREE.Vector3(), a: new THREE.Vector3(), look: new THREE.Vector3(), t: 0, side: 1, fov: 55 };
function followDrone(dt) {
  const ud = player.userData; ud.body.visible = true;
  const f = new THREE.Vector3(Math.cos(pv.h), 0, -Math.sin(pv.h)), r = new THREE.Vector3(Math.sin(pv.h), 0, Math.cos(pv.h));
  const car = new THREE.Vector3(pv.x, player.position.y + 0.8, pv.z), v = pv.speed, hi = city.grid ? 7 : 4.5;
  if (!FC.mode) { FC.mode = 'chase'; FC.t = 0; FC.p.copy(car).addScaledVector(f, -14).add(new THREE.Vector3(0, hi, 0)); FC.look.copy(car); }
  FC.t += dt;
  let fov = 55, kLook = 1 - Math.exp(-dt * 6);
  if (FC.mode === 'chase') {
    // trail behind and to one side, swinging slowly; orbit when parked
    const sw = Math.sin(FC.t * 0.25) * 6;
    const want = v < 3 ? car.clone().add(new THREE.Vector3(Math.cos(FC.t * 0.25) * 10, hi - 1, Math.sin(FC.t * 0.25) * 10))
                       : car.clone().addScaledVector(f, -(9.5 + v * 0.05)).addScaledVector(r, sw * 0.8).add(new THREE.Vector3(0, hi - 3.2 + Math.min(2, v * 0.02), 0));
    if (v < 3) FC.p.lerp(want, 1 - Math.exp(-dt * 1.2));
    else { FC.off ||= FC.p.clone().sub(car); FC.off.lerp(want.clone().sub(car), 1 - Math.exp(-dt * 2.2)); FC.p.copy(car).add(FC.off); }
    FC.look.lerp(car.clone().addScaledVector(f, Math.min(5, v * 0.08)), kLook);
    fov = 46 + Math.min(8, v * 0.08);
    if (v > 22 && FC.t > 6) {   // pick a spot well ahead, beside the road, low down
      FC.off = null; FC.mode = 'ahead'; FC.t = 0; FC.side = Math.random() < 0.5 ? 1 : -1;
      FC.a.copy(car).addScaledVector(f, v * 2.4 + 30).addScaledVector(r, FC.side * (9 + Math.random() * 4)); FC.a.y = 1.4 + Math.random() * 3.5;
    }
  } else if (FC.mode === 'ahead') {   // sprint there (overtaking the car on the way)
    FC.p.lerp(FC.a, 1 - Math.exp(-dt * 3.2));
    FC.look.lerp(car, kLook);
    fov = 50;
    if (FC.p.distanceTo(FC.a) < 2 || FC.t > 3) { FC.mode = 'hold'; FC.t = 0; }
  } else {   // hold still and track the car through the pass, zooming to keep it framed
    FC.p.lerp(FC.a, 1 - Math.exp(-dt * 4));
    FC.look.lerp(car, 1 - Math.exp(-dt * 14));
    const d = FC.p.distanceTo(car); fov = clamp(2 * Math.atan2(4.2, d) * 57.3, 14, 62);
    const past = (car.x - FC.a.x) * f.x + (car.z - FC.a.z) * f.z;
    if (past > 40 || FC.t > 14 || v < 8) { FC.mode = 'chase'; FC.t = 0; FC.off = FC.p.clone().sub(car); }
  }
  FC.p.y = Math.max(FC.p.y, 1.2);
  // a touch of hover wobble
  const wob = new THREE.Vector3(Math.sin(performance.now() * 0.0013) * 0.06, Math.sin(performance.now() * 0.0017) * 0.05, 0);
  camera.position.copy(FC.p).add(wob); camera.lookAt(FC.look);
  camera.fov += (fov - camera.fov) * Math.min(1, dt * (FC.mode === 'hold' ? 6 : 3)); camera.updateProjectionMatrix();
  camPos.copy(camera.position); camLook.copy(FC.look);
}

// ------------------------------------------------------------------ collisions
const circlesOf = (x, z, h, g) => { const c = Math.cos(h), s = -Math.sin(h), o = g.halfL - g.halfW * 0.9; return [[x + c * o, z + s * o], [x, z], [x - c * o, z - s * o]]; };
function collide(dt) {
  const g = pv.geo, rr = g.halfW * 0.95;
  let impact = 0, hitAt = null;
  const push = (nx, nz, pen, cx, cz) => {
    pv.x += nx * pen; pv.z += nz * pen;
    const vn = pv.vx * nx + pv.vz * nz;
    if (vn < 0) {
      pv.vx -= 1.3 * vn * nx; pv.vz -= 1.3 * vn * nz; if (-vn > impact) hitAt = { x: cx - nx * rr, z: cz - nz * rr, nx, nz }; impact = Math.max(impact, -vn);
      const lx = cx - pv.x, lz = cz - pv.z; pv.r += (lx * nz - lz * nx) * vn * 0.04;
      pv.vx *= 0.92; pv.vz *= 0.92;
    }
  };
  for (const [cx, cz] of circlesOf(pv.x, pv.z, pv.h, g)) {
    for (const b of city.boxes) {
      if (cx < b.minX - 3 || cx > b.maxX + 3 || cz < b.minZ - 3 || cz > b.maxZ + 3) continue;
      const qx = clamp(cx, b.minX, b.maxX), qz = clamp(cz, b.minZ, b.maxZ);
      let dx = cx - qx, dz = cz - qz, d = Math.hypot(dx, dz);
      if (d < rr) {
        if (d < 1e-4) { const opts = [[cx - b.minX, -1, 0], [b.maxX - cx, 1, 0], [cz - b.minZ, 0, -1], [b.maxZ - cz, 0, 1]].sort((p, q) => p[0] - q[0]); push(opts[0][1], opts[0][2], opts[0][0] + rr, cx, cz); }
        else push(dx / d, dz / d, rr - d, cx, cz);
      }
    }
    for (const o of city.obbs) {
      const dx = cx - o.x, dz = cz - o.z, lim2 = o.hx + o.hz + 3; if (Math.abs(dx) > lim2 || Math.abs(dz) > lim2) continue;
      const c = Math.cos(o.rot), s = Math.sin(o.rot), lx = dx * c - dz * s, lz = dx * s + dz * c;
      const qx = clamp(lx, -o.hx, o.hx), qz = clamp(lz, -o.hz, o.hz), ex = lx - qx, ez = lz - qz, d = Math.hypot(ex, ez);
      if (d >= rr) continue;
      let nlx, nlz, pen;
      if (d < 1e-4) { const px = o.hx - Math.abs(lx), pz = o.hz - Math.abs(lz); if (px < pz) { nlx = Math.sign(lx) || 1; nlz = 0; pen = px + rr; } else { nlx = 0; nlz = Math.sign(lz) || 1; pen = pz + rr; } }
      else { nlx = ex / d; nlz = ez / d; pen = rr - d; }
      push(nlx * c + nlz * s, -nlx * s + nlz * c, pen, cx, cz);
    }
    for (const c of city.circles) {
      const dx = cx - c.x, dz = cz - c.z; if (Math.abs(dx) > 3 || Math.abs(dz) > 3) continue;
      const d = Math.hypot(dx, dz), m = rr + c.r; if (d < m && d > 1e-4) push(dx / d, dz / d, m - d, cx, cz);
    }
    for (const ai of traffic.cars) {
      if (ai.asleep || !ai.v.root.visible) continue;   // parked-away (rush-hour) cars are invisible: never collide with them
      if (Math.abs(ai.x - cx) > 8 || Math.abs(ai.z - cz) > 8) continue;
      for (const [ax, az] of circlesOf(ai.x, ai.z, ai.h, ai.v.geo)) {
        const dx = cx - ax, dz = cz - az, d = Math.hypot(dx, dz), m = rr + ai.v.geo.halfW * 0.95;
        if (d < m && d > 1e-4) {
          // relative velocity with the moving AI car
          const avx = Math.cos(ai.h) * ai.speed, avz = -Math.sin(ai.h) * ai.speed;
          pv.vx -= avx; pv.vz -= avz; push(dx / d, dz / d, m - d, cx, cz); pv.vx += avx * 0.6; pv.vz += avz * 0.6;
          if (work && work.a === ai && work.kind === 'stolen' && work.stage === 1 && (work.hitCD = (work.hitCD || 0)) <= performance.now()) { work.hitCD = performance.now() + 1500; work.hits++; toast(`💥 Hit ${work.hits}/3`, 0.8); }
          ai.wait = 3; ai.speed *= 0.3; if (!ai.honked) { ai.honked = 1; setTimeout(() => { audio.distantHorn(); ai.honked = 0; }, 400); }
        }
      }
    }
  }
  // city edge
  const B = city.bounds;
  if (pv.x < B.minX) push(1, 0, B.minX - pv.x, pv.x, pv.z); if (pv.x > B.maxX) push(-1, 0, pv.x - B.maxX, pv.x, pv.z);
  if (pv.z < B.minZ) push(0, 1, B.minZ - pv.z, pv.x, pv.z); if (pv.z > B.maxZ) push(0, -1, pv.z - B.maxZ, pv.x, pv.z);
  if (impact > 2.5) {
    audio.crash(impact / 15);
    const dmg = (impact - 2.5) * 0.02; if (hitAt && impact > 3.5) dent(hitAt, Math.min(0.19, (impact - 3.5) * 0.017)); pv.damage = Math.min(1, pv.damage + dmg); custom(save.current).damage = pv.damage;
    if (job && job.onboard) job.hits++;
    if (impact > 6) toast('Crash!', 0.6);
    shake = Math.min(0.6, impact / 25);
  }
}
let shake = 0;

// ------------------------------------------------------------------ taxi
const NAMES = ['Amira', 'Jonas', 'Leyla', 'Marco', 'Sara', 'Hiwa', 'Nadia', 'Tom', 'Rania', 'Dilan', 'Grace', 'Omar', 'Elif', 'Sam', 'Yara', 'Karwan'];
const TYPES = [
  { t: 'Commuter', p: 1, c: 1, tip: 1, a: 'Downtown, please. Long day.', z: 'Thanks, that was smooth.' },
  { t: 'In a hurry', p: 0.7, c: 0.6, tip: 1.6, a: 'I am late for a meeting. Step on it!', z: 'Made it! Keep the change.' },
  { t: 'Tourist', p: 1.6, c: 1.3, tip: 1.2, a: 'No rush, I want to see the city.', z: 'What a lovely town.' },
  { t: 'Parent with baby', p: 1.3, c: 2.2, tip: 1.3, a: 'Gently please, the baby is asleep.', z: 'She slept the whole way. Thank you.' },
  { t: 'Student', p: 0.75, c: 0.7, tip: 0.7, a: 'My exam starts soon!', z: 'Wish me luck!' },
  { t: 'Food delivery', p: 0.85, c: 1.8, tip: 1.1, a: 'Careful, there is a cake in this box.', z: 'Cake survived. Perfect.' },
  { t: 'VIP', p: 1.1, c: 1.7, tip: 2.6, a: 'Discretion and a calm ride, driver.', z: 'Acceptable. Very acceptable.', vip: 4.3 },
];
let taxiOn = false, job = null, offer = null;
const ringMat = new THREE.MeshBasicMaterial({ color: 0x3ddc84, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
const beamMat = new THREE.MeshBasicMaterial({ color: 0x3ddc84, transparent: true, opacity: 0.22, depthWrite: false });
const marker = new THREE.Group();
marker.add(new THREE.Mesh(new THREE.RingGeometry(3.4, 4, 40).rotateX(-Math.PI / 2), ringMat));
const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 60, 12, 1, true), beamMat); beam.position.y = 30; marker.add(beam);
marker.visible = false; scene.add(marker);
let paxMesh = null;
function setMarker(p, color) { marker.position.set(p.x, 0.06, p.z); ringMat.color.set(color); beamMat.color.set(color); marker.visible = true; }
function routeLen(a, b) { return Math.hypot(a.x - b.x, a.z - b.z) * 1.3 + 30; }
function routeLenGrid(a, b) {
  const n = v => [Math.round(v.x / P), Math.round(v.z / P)]; const [ai, aj] = n(a), [bi, bj] = n(b);
  return (Math.abs(ai - bi) + Math.abs(aj - bj)) * P + 30;
}
function newOffer() {
  let s, tries = 0;
  do { s = city.curbSpot(rnd); tries++; } while (tries < 40 && (Math.hypot(s.road.x - pv.x, s.road.z - pv.z) < 90 || Math.hypot(s.road.x - pv.x, s.road.z - pv.z) > 380));
  const pool = TYPES.filter(t => !t.vip || save.rep >= t.vip);
  const ty = pool[Math.floor(rnd() * pool.length)];
  offer = { ...s, ty, name: NAMES[Math.floor(rnd() * NAMES.length)] };
  if (!paxMesh) { paxMesh = MODELS.kit.scene.getObjectByName('PROP_Person').clone(); paxMesh.traverse(o => { if (o.isMesh && /Shirt/.test(o.material.name)) o.material = o.material.clone(); }); scene.add(paxMesh); }
  paxMesh.traverse(o => { if (o.isMesh && /Shirt/.test(o.material.name)) o.material.color.setHSL(rnd(), 0.6, 0.45); });
  paxMesh.position.copy(s.walk); paxMesh.rotation.y = s.face + Math.PI / 2; paxMesh.visible = true;
  setMarker(s.road, 0x3ddc84);
}
function startJob() {
  const o = offer; offer = null;
  let d, tries = 0;
  do { d = city.curbSpot(rnd); tries++; } while (tries < 60 && (routeLen(d.road, o.road) < 260 || routeLen(d.road, o.road) > 900));
  const len = routeLen(d.road, o.road);
  const repMult = 0.7 + save.rep * 0.12;
  job = { ...o, dest: d, len, t: 0, limit: (len / 8.5 + 25) * o.ty.p, hits: 0, harsh: 0, reds: 0, onboard: true,
    fare: (40 + len / 1000 * 85) * repMult * (CARS[save.current].taxiBonus || 1) };
  paxMesh.visible = false;
  setMarker(d.road, 0xffb21a);
  audio.chime(); say(`${o.name} (${o.ty.t}): “${o.ty.a}”`);
}
function finishJob() {
  const j = job; job = null; marker.visible = false;
  const late = Math.max(0, j.t - j.limit) / j.limit;
  let rating = 5 - j.hits * 0.8 - j.harsh * 0.25 - j.reds * 0.6 - late * 3;
  rating = clamp(rating, 1, 5);
  const early = j.t < j.limit * 0.75 ? 0.15 : 0;
  const tip = j.fare * Math.max(0, rating - 3) * 0.15 * j.ty.tip;
  const pay = j.fare * (1 + early) * (rating < 2 ? 0.5 : 1) + tip;
  save.money += pay * (careerPay('taxi') - 1); save.money += pay; save.earned += pay; save.trips++; careerAdd('taxi');
  save.ratings.push(rating); if (save.ratings.length > 20) save.ratings.shift();
  save.rep = save.ratings.reduce((a, b) => a + b, 0) / save.ratings.length;
  persist();
  paxMesh.position.copy(j.dest.walk); paxMesh.visible = true; setTimeout(() => { if (!offer && paxMesh) paxMesh.visible = false; }, 3000);
  audio.chime();
  showCard(`<h2>Trip complete</h2><p>${j.name} — ${j.ty.t}: “${rating >= 3.5 ? j.ty.z : 'That was… a ride.'}”</p>
    <div class="stars">${'★'.repeat(Math.round(rating))}${'☆'.repeat(5 - Math.round(rating))}</div>
    <div class="set" style="margin-top:12px"><label>Fare</label><div class="num">${fmt(j.fare)}</div>
    ${early ? `<label>Early bonus</label><div class="num">${fmt(j.fare * early)}</div>` : ''}<label>Tip</label><div class="num">${fmt(tip)}</div>
    <label>Collisions</label><div>${j.hits}</div><label>Harsh driving</label><div>${j.harsh}</div><label>Red lights run</label><div>${j.reds}</div>
    <label><b>Total</b></label><div class="num" style="font-size:26px;color:var(--amber)"><b>${fmt(pay)}</b></div></div>
    <div class="row" style="margin-top:16px"><button class="b pri" data-a="close">Next fare</button><button class="b" data-a="taxioff">End shift</button></div>`);
}
function updateTaxi(dt) {
  if (!taxiOn) { $('job').style.display = 'none'; return; }
  if (!job && !offer) newOffer();
  const box = $('job'); box.style.display = 'block';
  if (offer) {
    const d = Math.hypot(offer.road.x - pv.x, offer.road.z - pv.z);
    $('jobT').textContent = `Pick up ${offer.name}`; $('jobD').textContent = `${Math.round(d)} m`; $('jobTime').textContent = offer.ty.t; $('jobFare').textContent = '';
    $('jobSay').textContent = 'Pull up at the green marker and stop.';
    paxMesh.rotation.y += dt * (d < 30 ? 2 : 0);
    gpsTarget = offer.road;
    if (d < 7 && pv.speed < 1) startJob();
  } else if (job) {
    job.t += dt;
    const d = Math.hypot(job.dest.road.x - pv.x, job.dest.road.z - pv.z);
    const left = job.limit - job.t;
    $('jobT').textContent = `Drop off ${job.name}`; $('jobD').textContent = `${Math.round(d)} m`;
    $('jobTime').textContent = `${left < 0 ? '−' : ''}${Math.floor(Math.abs(left) / 60)}:${String(Math.floor(Math.abs(left) % 60)).padStart(2, '0')}`;
    $('jobTime').style.color = left < 0 ? 'var(--bad)' : left < 20 ? 'var(--amber)' : '';
    $('jobFare').textContent = fmt(job.fare);
    const g = Math.hypot(pv.ax, pv.ay) / 9.81;
    job.gT = (job.gT || 0) + (g > 0.55 / job.ty.c ? dt : -dt * 0.5); job.gT = Math.max(0, job.gT);
    if (job.gT > 1.2) { job.harsh++; job.gT = 0; say(`${job.name}: “Easy! ${job.ty.c > 1.5 ? 'Please drive gently.' : 'Whoa.'}”`); }
    gpsTarget = job.dest.road;
    if (d < 8 && pv.speed < 1) finishJob();
  }
}
let sayT = 0; function say(t) { $('jobSay').textContent = t; sayT = 6; }

// red-light detection for the player
let lastNode = null;
function checkRed() {
  if (!city.grid) return;
  const i = Math.round(pv.x / P), j = Math.round(pv.z / P), c = nodePos(i, j);
  const inside = Math.abs(pv.x - c.x) < 7 && Math.abs(pv.z - c.z) < 7;
  if (inside && lastNode !== i + ',' + j) {
    lastNode = i + ',' + j;
    const dx = Math.abs(pv.vx) > Math.abs(pv.vz) ? 1 : 0;
    if (pv.speed > 4 && city.axisState(dx) === 'Red' && emerg === 0 && !(traffic.junc && traffic.junc.i === i && traffic.junc.j === j)) { if (work && work.kind === 'school') schoolFault(work, 20, 'Ran a red light'); toast('Red light!', 1); if (job && job.onboard) job.reds++; if (rnd() < 0.3) setTimeout(() => pullOver('running a red light'), 1200); }
  } else if (!inside && Math.hypot(pv.x - c.x, pv.z - c.z) > 12) lastNode = null;
}

// ------------------------------------------------------------------ places, GPS, minimap
let gpsTarget = null, gpsName = '';
let near = null;
function updatePlaces() {
  near = null;
  for (const [k, z] of Object.entries(city.zones)) if (Math.hypot(pv.x - z.x, pv.z - z.z) < z.r) near = k;
  const act = ctl('act');
  const dl = (drone ? (drone.phase === 'home' ? null : 'RETURN DRONE ⤓') : null) || towerLabel() || incidentActLabel() || medicActLabel() || workActLabel();
  const label = dl || (near && pv.speed < 2 ? (near === 'garage' ? 'GARAGE' : near === 'dealer' ? 'DEALER' : near.startsWith('gas') ? 'REFUEL' : near === 'taxi' ? 'MY CARS' : null) : null);
  act.style.display = label ? 'grid' : 'none'; if (label) act.textContent = label;
  if (gpsTarget && !job && !offer && Math.hypot(gpsTarget.x - pv.x, gpsTarget.z - pv.z) < 20) { gpsTarget = null; toast('You have arrived', 1); }
}
function doAction() {
  if (overlay) return;
  if (drone) { recallDrone(); return; }
  if (towerLabel()) { toggleTower(); return; }
  if (incidentActLabel()) { incidentAct(); return; }
  if (medicActLabel()) { med.hold = 1; med.prog = 0; return; }
  if (workActLabel()) { workAct(); return; }
  if (!near || pv.speed > 2) return;
  if (near === 'garage') openGarage(); else if (near === 'dealer') openDealer(); else if (near.startsWith('gas')) openFuel(); else if (near === 'taxi') openMyCars();
}
const mm = $('mmc'), mmx = mm.getContext('2d');
let mmBase;
function buildMinimap() {
  const B = city.bounds, s = Math.min(0.6, 2600 / Math.max(B.maxX - B.minX, B.maxZ - B.minZ));
  const c = document.createElement('canvas'); c.width = (B.maxX - B.minX) * s; c.height = (B.maxZ - B.minZ) * s; const x = c.getContext('2d');
  x.fillStyle = '#2b3a25'; x.fillRect(0, 0, c.width, c.height);
  x.scale(s, s); x.translate(-B.minX, -B.minZ);
  if (city.grid) for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { x.fillStyle = '#4b5058'; x.fillRect(i * P + 7, j * P + 7, 50, 50); }
  if (city.id === 'coast') { x.fillStyle = '#1d4f6e'; x.fillRect(B.minX, B.maxZ - 60, B.maxX - B.minX, 200); }
  for (const z of Object.values(city.zones)) { x.fillStyle = z.color || (z.kit === 'LOT_Park' ? '#3f6b35' : '#7a5a1a'); x.fillRect(z.x - 18, z.z - 18, 36, 36); }
  x.lineCap = 'round'; x.lineJoin = 'round';
  for (const l of city.mapLines()) {
    x.strokeStyle = l.hw ? '#f0c060' : '#e8e8e8'; x.lineWidth = Math.max(6, l.w * 0.55); x.beginPath();
    l.pts.forEach(([px, pz], i) => i ? x.lineTo(px, pz) : x.moveTo(px, pz)); x.stroke();
  }
  mmBase = { c, s, B };
}
let gpsRoute = null, gpsT = 0, gpsFor = null;
function gpsPath(from, to) {
  gpsT -= 1 / 60;
  if (!gpsRoute || gpsFor !== to || gpsT <= 0) { gpsRoute = city.route(from, to); gpsFor = to; gpsT = 1.5; }
  return gpsRoute;
}
function drawMinimap() {
  const W = mm.width, s = mmBase.s, k = 2.2;
  mmx.save(); mmx.clearRect(0, 0, W, W);
  mmx.translate(W / 2, W / 2); mmx.rotate(pv.h - Math.PI / 2 + 0); mmx.scale(k, k);
  mmx.drawImage(mmBase.c, -(pv.x - mmBase.B.minX) * s, -(pv.z - mmBase.B.minZ) * s);
  mmx.scale(s, s); mmx.translate(-pv.x, -pv.z);
  if (gpsTarget) {
    mmx.strokeStyle = job ? '#ffb21a' : offer ? '#3ddc84' : '#4ea8ff'; mmx.lineWidth = 9; mmx.beginPath();
    gpsPath(pv, gpsTarget).forEach(([x, z], i) => i ? mmx.lineTo(x, z) : mmx.moveTo(pv.x, pv.z)); mmx.stroke();
    mmx.fillStyle = mmx.strokeStyle; mmx.beginPath(); mmx.arc(gpsTarget.x, gpsTarget.z, 14, 0, 7); mmx.fill();
  }
  mmx.fillStyle = '#ff5a4e';
  for (const ai of traffic.cars) if (Math.abs(ai.x - pv.x) < 160 && Math.abs(ai.z - pv.z) < 160) { mmx.fillRect(ai.x - 3, ai.z - 3, 6, 6); }
  mmx.restore();
  mmx.fillStyle = '#ffb21a'; mmx.beginPath(); mmx.moveTo(W / 2, W / 2 - 14); mmx.lineTo(W / 2 + 10, W / 2 + 10); mmx.lineTo(W / 2, W / 2 + 4); mmx.lineTo(W / 2 - 10, W / 2 + 10); mmx.fill();
  $('gpsd').textContent = gpsTarget ? `${gpsName || ''} ${Math.round(Math.hypot(gpsTarget.x - pv.x, gpsTarget.z - pv.z))} m` : '';
}

// ------------------------------------------------------------------ overlays / menus
let overlay = false, paused = false;
function showCard(html) { $('ovc').innerHTML = html; $('ov').classList.add('show'); overlay = true; }
function closeCard() { $('ov').classList.remove('show'); overlay = false; paused = false; }
$('ov').addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, v = b.dataset.v;
  ({
    close: closeCard, resume: closeCard,
    taxi: () => { taxiOn = !taxiOn; if (!taxiOn) { job = null; offer = null; marker.visible = false; if (paxMesh) paxMesh.visible = false; } closeCard(); toast(taxiOn ? 'Taxi shift started' : 'Free roam', 1); },
    taxioff: () => { taxiOn = false; offer = null; marker.visible = false; closeCard(); },
    gps: () => { const z = city.zones[v]; gpsTarget = new THREE.Vector3(z.x, 0, z.z); gpsName = z.label; closeCard(); },
    settings: openSettings, mycars: openMyCars, menu: openMenu,
    drive: () => { closeCard(); toast('Bringing it round…', 0.8); ensureModel(v).then(() => spawnPlayer(v)); },
    buy: () => { const c = CARS[v]; if (afford(c.price)) { spend(c.price); save.owned.push(v); persist(); audio.chime(); ensureModel(v).then(() => { spawnPlayer(v); openDealer(); }); } },
    paint: () => { custom(save.current).paint = v; applyCustom(player); persist(); openGarage('paint'); },
    rim: () => { custom(save.current).rim = v; applyCustom(player); persist(); openGarage('paint'); },
    leather: () => { custom(save.current).leather = v; applyCustom(player); persist(); openGarage('paint'); },
    tint: () => { custom(save.current).tint = +v; applyCustom(player); persist(); openGarage('paint'); },
    ride: () => { custom(save.current).ride = +v; applyCustom(player); persist(); openGarage('paint'); },
    night: () => { const c = custom(save.current); c.night = !c.night; applyCustom(player); persist(); openGarage('paint'); },
    up: () => { const c = custom(save.current), u = UPGRADES[v], lvl = c.up[v] + 1, cost = u.cost[lvl];
      if (lvl < u.steps.length && afford(cost)) { spend(cost); c.up[v] = lvl; applyCustom(player); persist(); audio.chime(); } openGarage('perf'); },
    repair: () => { const cost = Math.round(pv.damage * 1500); if (afford(cost)) { spend(cost); pv.damage = 0; repairVisual(); custom(save.current).damage = 0; persist(); } openGarage('perf'); },
    fuel: () => { const need = 1 - pv.fuel, cost = Math.round(need * 90); if (afford(cost)) { spend(cost); pv.fuel = 1; persist(); audio.chime(); } closeCard(); },
    tow: () => { spend(Math.min(150, save.money)); const z = city.zones.gas1 || city.spawn; Object.assign(pv, { x: z.x, z: z.z + 20, vx: 0, vz: 0, r: 0, h: 0 }); pv.fuel = Math.max(pv.fuel, 0.15); camSnap = true; closeCard(); },
    sandbox: () => { S.sandbox = !S.sandbox; persist(); toast(S.sandbox ? 'Sandbox: infinite money' : 'Career mode', 1.2); openMenu(); },
    map: () => { if ((save.map || 'city') === v) { closeCard(); return; } save.map = v; save.fuel[save.current] = pv.fuel; persist(); location.reload(); },
    layout: () => { closeCard(); setEdit(true); },
    replay: () => startReplay(),
    tyres: () => { const cost = 400; if (afford(cost)) { spend(cost); pv.wear = 1; pv.tyreT = 25; custom(save.current).wear = 1; persist(); audio.chime(); } openGarage('perf'); },
    tune: () => { const c = custom(save.current); c.tune ||= {}; const [k, val] = v.split(':'); c.tune[k] = +val; applyCustom(player); persist(); openGarage('perf'); },
    reset: () => { localStorage.removeItem('mcd_save_v1'); location.reload(); },
  }[a] || (() => {}))();
});
$('ov').addEventListener('input', e => {
  const k = e.target.dataset.s; if (!k) return;
  let val = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' ? +e.target.value : e.target.value;
  if (val === 'true') val = true; else if (val === 'false') val = false;
  S[k] = val; applySettings(); persist();
  if (k === 'quality') toast('Graphics quality applies after reload', 1.5);
});
function toggleMenu() { if (overlay) { closeCard(); } else openMenu(); }
function openMenu() {
  paused = true;
  const gps = Object.entries(city.zones).filter(([k]) => !k.startsWith('park2') && k !== 'gas2').map(([k, z]) => `<button class="b" data-a="gps" data-v="${k}">${z.label}</button>`).join('');
  showCard(`<h2>Paused</h2><p>${CARS[save.current].name} · ${save.trips} trips · ${fmt(save.earned)} earned · rating ${save.rep.toFixed(2)}</p>
    <div class="row"><button class="b pri" data-a="resume">Resume</button><button class="b" data-a="taxi">${taxiOn ? 'End taxi shift' : 'Start taxi shift'}</button>
    <button class="b" data-a="mycars">My cars</button><button class="b" data-a="settings">Settings</button><button class="b ${S.sandbox ? 'pri' : ''}" data-a="sandbox">Sandbox ${S.sandbox ? 'ON' : 'OFF'}</button><button class="b" data-a="replay">▶ Replay last 15 s</button>${pv.fuel < 0.02 ? '<button class="b" data-a="tow">Call a tow ($150)</button>' : ''}</div>
    <h3>Set GPS</h3><div class="row">${gps}</div>
    <h3>Maps</h3><div class="row">${Object.entries(MAPS).map(([k, m]) => `<button class="b ${(save.map || 'city') === k ? 'pri' : ''}" data-a="map" data-v="${k}">${m.name} · ${m.size}</button>`).join('')}</div>
    <h3>Controls</h3><p>Touch: steer with the wheel (or slider), right thumb on GAS/BRAKE. Hold BRAKE when stopped to reverse. Drag the view to look around.<br>
    Keyboard: arrows/WASD drive · Space handbrake · C camera · H horn · 1/2 blinkers · 3 hazards · O hood · E action · F get out / in · L lights &amp; siren · B radio · P phone · Y replay · R reverse · M menu.</p>`);
}
function openSettings() {
  const sel = (k, opts) => `<select data-s="${k}">${opts.map(([v, l]) => `<option value="${v}" ${S[k] == v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const rng = (k, a, b, st) => `<input type="range" data-s="${k}" min="${a}" max="${b}" step="${st}" value="${S[k]}">`;
  showCard(`<h2>Settings</h2><div class="set">
    <label>Steering</label>${sel('steer', [['wheel', 'Virtual wheel'], ['slider', 'Sliding control'], ['buttons', 'Left / right buttons']])}
    <label>Wheel rotation (full lock)</label>${sel('wheelDeg', [['180', '180°'], ['270', '270°'], ['360', '360° (one full turn)'], ['540', '540°'], ['720', '720° (two turns)']])}
    <label>Pedals</label>${sel('pedals', [['slider', 'Sliders (press higher = more)'], ['buttons', 'On / off buttons']])}
    <label>Steering sensitivity</label>${rng('steerSens', 0.5, 2, 0.05)}
    <label>Camera sensitivity</label>${rng('camSens', 0.3, 2.5, 0.05)}
    <label>Chase distance</label>${rng('camDist', 4, 12, 0.1)}
    <label>Gearbox</label>${sel('auto', [['true', 'Automatic'], ['false', 'Manual (+ / −)']])}
    <label>Traction control</label>${sel('aidTC', [[1, 'On'], [0, 'Off']])}
    <label>ABS brakes</label>${sel('aidABS', [[1, 'On'], [0, 'Off']])}
    <label>Stability control</label>${sel('aidESC', [[1, 'On'], [0, 'Off']])}
    <label>Time of day</label>${sel('timeMode', [['auto', 'Day/night cycle'], ['day', 'Always day'], ['dusk', 'Sunset'], ['night', 'Always night']])}
    <label>Weather</label>${sel('weather', [['auto', 'Changing'], ['clear', 'Clear'], ['rain', 'Rain'], ['storm', 'Storm']])}
    <label>Radio volume</label>${rng('radioVol', 0, 1, 0.05)}
    <label>Vibration (tablet)</label>${sel('vibe', [[true, 'On'], [false, 'Off']])}
    <label>Auto resolution</label>${sel('autoRes', [[true, 'On: keep it smooth'], [false, 'Off']])}
    <label>FPS counter</label>${sel('fps', [[false, 'Hidden'], [true, 'Shown']])}
    <label>Units</label>${sel('units', [['kmh', 'km/h'], ['mph', 'mph']])}
    <label>Graphics</label>${sel('quality', [[0, 'Battery saver'], [1, 'Balanced (tablet)'], [2, 'High']])}
    <label>Volume</label>${rng('volume', 0, 1, 0.05)}
    <label>Control opacity</label>${rng('opacity', 0.2, 1, 0.05)}
    <label>Control size</label>${rng('scale', 0.7, 1.4, 0.05)}
    <label>Sandbox (infinite money, all cars)</label><input type="checkbox" data-s="sandbox" ${S.sandbox ? 'checked' : ''} style="width:28px;height:28px">
  </div><div class="row" style="margin-top:16px"><button class="b" data-a="layout">Move controls</button><button class="b" data-a="menu">Back</button><button class="b" data-a="reset">Reset progress</button></div>`);
}
function carCard(id, btns) {
  const c = CARS[id];
  return `<div class="car"><img src="assets/thumbs/${id}.jpg" alt="${c.name}"><div class="in"><b>${c.name}</b><div class="st">${c.cls} · ${c.kw} kW · ${c.mass} kg · ${c.drive}</div><div class="st">${c.desc}</div><div class="row">${btns}</div></div></div>`;
}
function openDealer() {
  paused = true;
  showCard(`<h2>Veyra Motors dealership</h2><p>Balance <b class="num" style="color:var(--amber)">${money()}</b>. Every brand in town is sold here.</p><div class="grid">${CAR_ORDER.map(id => {
    const own = save.owned.includes(id) || S.sandbox, c = CARS[id];
    return carCard(id, own ? `<button class="b pri" data-a="drive" data-v="${id}">${save.current === id ? 'Driving' : 'Drive'}</button>` : `<button class="b ${afford(c.price) ? 'pri' : ''}" data-a="buy" data-v="${id}" ${afford(c.price) ? '' : 'disabled'}>Buy ${S.sandbox ? 'free' : fmt(c.price)}</button>`);
  }).join('')}</div><div class="row" style="margin-top:14px"><button class="b" data-a="close">Leave</button></div>`);
}
function openMyCars() {
  paused = true;
  const list = CAR_ORDER.filter(id => save.owned.includes(id) || S.sandbox);
  showCard(`<h2>My cars</h2><div class="grid">${list.map(id => carCard(id, `<button class="b ${save.current === id ? '' : 'pri'}" data-a="drive" data-v="${id}">${save.current === id ? 'Driving' : 'Drive'}</button>`)).join('')}</div>
    <div class="row" style="margin-top:14px"><button class="b" data-a="close">Close</button></div>`);
}
function openGarage(tab = 'paint') {
  paused = true; const c = custom(save.current);
  const sw = (a, list, cur) => list.map(x => `<div class="sw ${cur === x ? 'sel' : ''}" style="background:${x}" data-a="${a}" data-v="${x}" role="button" aria-label="${x}"></div>`).join('');
  const perf = Object.entries(UPGRADES).map(([k, u]) => { const lvl = c.up[k], nxt = lvl + 1 < u.steps.length;
    return `<label>${u.label} ${'●'.repeat(lvl)}${'○'.repeat(u.steps.length - 1 - lvl)}</label><div>${nxt ? `<button class="b" data-a="up" data-v="${k}" ${afford(u.cost[lvl + 1]) ? '' : 'disabled'}>Upgrade ${S.sandbox ? 'free' : fmt(u.cost[lvl + 1])}</button>` : 'Maxed'}</div>`; }).join('');
  showCard(`<h2>Torque &amp; Tint</h2><p>${CARS[save.current].name} · balance <b class="num" style="color:var(--amber)">${money()}</b> · paint and styling are free</p>
        <h3>Paint</h3><div class="row">${sw('paint', PAINTS, c.paint)}</div>
    <h3>Wheels</h3><div class="row">${sw('rim', RIMS, c.rim)}</div>
    <h3>Interior leather</h3><div class="row">${sw('leather', LEATHERS, c.leather)}</div>
    <h3>Window tint</h3><div class="row">${['Light', 'Factory', 'Dark', 'Limo'].map((l, i) => `<button class="b ${c.tint === i ? 'pri' : ''}" data-a="tint" data-v="${i}">${l}</button>`).join('')}</div>
    <h3>Body</h3><div class="row">${[-3, -2, -1, 0, 1, 2].map(i => `<button class="b ${c.ride === i ? 'pri' : ''}" data-a="ride" data-v="${i}">${i ? (i > 0 ? '+' : '') + (i * 12) + ' mm' : 'Stock'}</button>`).join('')}
    <button class="b ${c.night ? 'pri' : ''}" data-a="night">Black chrome pack</button></div>
    <h3>Performance</h3><div class="set">${perf}<label>Repair (${Math.round(pv.damage * 100)}% damage)</label><div><button class="b" data-a="repair" ${pv.damage > 0 ? '' : 'disabled'}>Repair ${fmt(pv.damage * 1500)}</button></div>
    <label>Tyres (${Math.round(pv.wear * 100)}% tread, ${Math.round(pv.tyreT)}°C)</label><div><button class="b" data-a="tyres" ${pv.wear < 0.98 ? '' : 'disabled'}>New tyres ${fmt(400)}</button></div></div>
    <h3>Setup (free)</h3><div class="set">${[['stiff', 'Suspension', [[-0.25, 'Soft'], [0, 'Stock'], [0.25, 'Firm'], [0.45, 'Track']]], ['bias', 'Brake balance', [[-0.08, 'Rear'], [0, 'Stock'], [0.07, 'Front']]], ['final', 'Gearing', [[-0.08, 'Long (top speed)'], [0, 'Stock'], [0.1, 'Short (acceleration)']]]]
      .map(([k, l, o]) => `<label>${l}</label><div class="row">${o.map(([v, n]) => `<button class="b ${((c.tune || {})[k] || 0) === v ? 'pri' : ''}" data-a="tune" data-v="${k}:${v}">${n}</button>`).join('')}</div>`).join('')}</div>
    <div class="row" style="margin-top:16px"><button class="b pri" data-a="close">Done</button><button class="b" data-a="mycars">My cars</button></div>`);
}
function openFuel() {
  paused = true; const need = 1 - pv.fuel, ev = CARS[save.current].sound === 'ev';
  showCard(`<h2>Petrona</h2><p>${ev ? 'Battery' : 'Tank'} at ${Math.round(pv.fuel * 100)}%.</p><div class="row"><button class="b pri" data-a="fuel" ${need > 0.01 ? '' : 'disabled'}>${ev ? 'Charge' : 'Fill up'} ${fmt(need * 90)}</button><button class="b" data-a="close">Leave</button></div>`);
}

// ------------------------------------------------------------------ controls layout
const DEF_LAYOUT = {steer: [2, 52], left: [3, 74], right: [16, 74], gas: [89, 56], brake: [78, 64], hand: [79, 40], gear: [90, 38], up: [69, 44], down: [69, 58], act: [44, 70], bl: [29, 87], br: [66, 87], door: [26, 41], drone: [26, 29], dup: [88, 38], ddn: [88, 60], cam: [27.5, 2.2], horn: [33.1, 2.2], hood: [38.7, 2.2], radio: [44.3, 2.2], cruise: [49.9, 2.2], wipe: [55.5, 2.2], siren: [61.1, 2.2], haz: [66.7, 2.2], phone: [72.3, 2.2], menu: [77.9, 2.2]};
const LAYOUT_V = 4;   // bump to reset saved positions when the default layout changes
if (save.layoutV !== LAYOUT_V) { save.layout = {}; save.layoutV = LAYOUT_V; }
let editMode = false;
function applySettings() {
  const isSlider = S.steer === 'slider', isBtn = S.steer === 'buttons';
  ctl('steer').className = 'ctl' + (isSlider ? ' slider' : isBtn ? ' buttons' : '');
  ctl('left').classList.toggle('show', isBtn); ctl('right').classList.toggle('show', isBtn);
  ctl('gas').classList.toggle('slide', S.pedals === 'slider'); ctl('brake').classList.toggle('slide', S.pedals === 'slider');
  const manual = S.auto === false || S.auto === 'false';
  ctl('up').style.display = manual ? 'grid' : 'none'; ctl('down').style.display = manual ? 'grid' : 'none';
  for (const [k, def] of Object.entries(DEF_LAYOUT)) {
    const el = ctl(k), p = save.layout[k] || def;
    el.style.left = p[0] + '%'; el.style.top = p[1] + '%';
    el.style.opacity = S.opacity; el.style.transform = `scale(${S.scale})`;
  }
  if (pv) { pv.manual = manual; pv.aids = { tc: +S.aidTC, abs: +S.aidABS, esc: +S.aidESC }; }
  if (audio) audio.setVolume(S.volume);
  radio.vol = +S.radioVol;
  $('unit').textContent = S.units === 'mph' ? 'mph' : 'km/h';
}
function setEdit(on) {
  editMode = on; document.body.classList.toggle('edit', on);
  if (on) { toast('Drag controls to move them. Tap ☰ to finish.', 3); paused = true; } else { paused = false; persist(); }
}
document.querySelectorAll('.ctl').forEach(el => {
  let id = null, ox = 0, oy = 0;
  el.addEventListener('pointerdown', e => { if (!editMode) return; if (el.dataset.c === 'menu') { setEdit(false); return; } id = e.pointerId; el.setPointerCapture(id); const r = el.getBoundingClientRect(); ox = e.clientX - r.left; oy = e.clientY - r.top; });
  el.addEventListener('pointermove', e => { if (!editMode || e.pointerId !== id) return; const x = (e.clientX - ox) / innerWidth * 100, y = (e.clientY - oy) / innerHeight * 100; save.layout[el.dataset.c] = [clamp(x, 0, 95), clamp(y, 0, 92)]; el.style.left = x + '%'; el.style.top = y + '%'; });
  el.addEventListener('pointerup', () => { id = null; });
});

// ------------------------------------------------------------------ HUD
let toastT = 0;
function toast(t, s = 1.2) { const el = $('toast'); el.textContent = t; el.style.opacity = 1; toastT = s; }
function updateHUD(dt) {
  const kmh = pv.speed * 3.6, sp = S.units === 'mph' ? kmh * 0.621 : kmh;
  $('spd').textContent = Math.round(sp);
  $('gear').textContent = pv.mode === 'R' ? 'R' : pv.mode === 'N' ? 'N' : (pv.spec.gears.length > 1 ? (pv.manual ? 'M' : 'D') + pv.gear : 'D');
  ctl('gear').textContent = pv.mode;
  $('rpmB').style.width = clamp(pv.rpm / pv.spec.redline * 100, 0, 100) + '%';
  $('rpmT').textContent = pv.spec.sound === 'ev' ? Math.round(Math.abs(pv.throttle) * pv.spec.kw) + ' kW' : Math.round(pv.rpm / 100) * 100;
  $('fuelB').style.width = pv.fuel * 100 + '%'; $('fuelL').textContent = pv.spec.sound === 'ev' ? 'Battery' : 'Fuel';
  const w = [pv.tcA > 0.05 ? '<b style="color:#ffb21a">TC</b>' : '', pv.absA > 0.05 ? '<b style="color:#ffb21a">ABS</b>' : '', pv.escA > 0.05 ? '<b style="color:#ffb21a">ESC</b>' : '',
    !pv.aids.tc ? '<span style="color:#888">TC OFF</span>' : '', night > 0.3 || lightsOn ? '<b style="color:#4ea8ff">◐</b>' : ''].filter(Boolean).join(' ');
  const hot = pv.engT > 108 ? `<b style="color:#ff3b30">🌡${Math.round(pv.engT)}°</b> · ` : '', tyr = pv.wear < 0.45 ? '<b style="color:#ffb21a">TYRES</b> · ' : '';
  $('dmgT').innerHTML = (w ? w + ' · ' : '') + hot + tyr + (surfName !== 'road' && !foot ? surfName + ' · ' : '') + `Damage ${Math.round(pv.damage * 100)}%`;
  $('money').textContent = money();
  $('rep').textContent = '★ ' + save.rep.toFixed(1);
  const m = $('mode'); m.textContent = duty ? ({ police: 'Traffic police', patrol: 'Patrol police', medic: 'Paramedic', dot: 'Highway service', courier: 'Courier', bus: 'Bus driver', school: 'Driving school', sweep: 'Street sweeper' })[duty] + (flowPost && duty === 'police' ? ' 2' : '') + (drone ? ' · 🛸' : '') + (foot ? ' · 🚶' : '') : foot ? 'On foot' : city.track ? (MAPS[save.map] || {}).name : taxiOn ? 'Taxi on duty' : 'Free roam'; m.className = taxiOn || duty ? 'taxi' : '';
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').style.opacity = 0; }
  if (pv.fuel <= 0 && !overlay && !paused) { toast('Out of fuel — open the menu to call a tow', 2); }
}

// ------------------------------------------------------------------ main loop
const steerSvg = document.querySelector('#ctl-steer svg');
const litMat = new THREE.MeshStandardMaterial({ color: 0xffb000, emissive: 0xff9a00, emissiveIntensity: 4 });
const offMat = new THREE.MeshStandardMaterial({ color: 0x664411, roughness: 0.3, metalness: 0.2 });
let dashT = 0;
function drawDash(dt) {
  const d = player.userData.dash; dashT -= dt; if (dashT > 0 || (!d.Cluster && !d.Infotainment)) return; dashT = 0.1;
  const sp = pv.spec, mph = S.units === 'mph', v = Math.round(pv.speed * 3.6 * (mph ? 0.621 : 1));
  if (d.Cluster) {
    const { x, cv } = d.Cluster, W = cv.width, H = cv.height, style = DASH[save.current] || 'binnacle';
    const ev = sp.sound === 'ev', kmh = pv.speed * 3.6, vmax = mph ? 160 : 260;
    const rf = ev ? Math.abs(pv.throttle) : pv.rpm / sp.redline, rmax = Math.ceil(sp.redline / 1000) + (ev ? 0 : 1);
    const gear = pv.mode === 'R' ? 'R' : pv.mode === 'N' ? 'N' : sp.gears.length > 1 ? (pv.manual ? 'M' : 'D') + pv.gear : 'D';
    x.textBaseline = 'middle'; x.textAlign = 'center';
    const bg = x.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, style === 'classic' ? '#0a0b0d' : '#060a12'); bg.addColorStop(1, '#020305');
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    const dial = (cx, cy, R, frac, max, step, label, red, col, modern) => {
      const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25, n = Math.round(max / step);
      x.fillStyle = modern ? '#070b12' : '#0d0f12'; x.beginPath(); x.arc(cx, cy, R, 0, 7); x.fill();
      if (modern) { x.lineWidth = 10; x.strokeStyle = '#141c28'; x.beginPath(); x.arc(cx, cy, R - 8, a0, a1); x.stroke(); x.strokeStyle = col; x.beginPath(); x.arc(cx, cy, R - 8, a0, a0 + (a1 - a0) * clamp(frac, 0, 1)); x.stroke(); }
      else { x.lineWidth = 3; x.strokeStyle = '#3a3f46'; x.beginPath(); x.arc(cx, cy, R - 2, 0, 7); x.stroke(); }
      for (let i = 0; i <= n * 2; i++) {
        const t = i / (n * 2), a = a0 + (a1 - a0) * t, big = i % 2 === 0, r0 = R - (modern ? 18 : 6);
        x.strokeStyle = red && t > red ? '#ff3b30' : '#d8dee6'; x.lineWidth = big ? 4 : 2;
        x.beginPath(); x.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); x.lineTo(cx + Math.cos(a) * (r0 - (big ? 16 : 9)), cy + Math.sin(a) * (r0 - (big ? 16 : 9))); x.stroke();
        if (big) { x.fillStyle = red && t > red ? '#ff6a5e' : '#c8d0da'; x.font = `600 ${Math.round(R * 0.15)}px sans-serif`; x.fillText(Math.round(i / 2 * step), cx + Math.cos(a) * (r0 - 34), cy + Math.sin(a) * (r0 - 34)); }
      }
      const a = a0 + (a1 - a0) * clamp(frac, 0, 1.02);
      x.save(); x.shadowColor = col; x.shadowBlur = 12; x.strokeStyle = col; x.lineWidth = 5; x.lineCap = 'round';
      x.beginPath(); x.moveTo(cx - Math.cos(a) * 16, cy - Math.sin(a) * 16); x.lineTo(cx + Math.cos(a) * (R - 22), cy + Math.sin(a) * (R - 22)); x.stroke(); x.restore();
      x.fillStyle = '#20262e'; x.beginPath(); x.arc(cx, cy, 15, 0, 7); x.fill();
      x.fillStyle = '#8a97a8'; x.font = `500 ${Math.round(R * 0.11)}px sans-serif`; x.fillText(label, cx, cy + R * 0.42);
    };
    const bar = (bx, by, bw, frac, col, label) => { x.fillStyle = '#1a2029'; x.fillRect(bx, by, bw, 10); x.fillStyle = col; x.fillRect(bx, by, bw * clamp(frac, 0, 1), 10); x.fillStyle = '#8a97a8'; x.font = '18px sans-serif'; x.fillText(label, bx + bw / 2, by + 26); };
    if (style === 'wide') {   // full digital: big speed, rpm bar, map on the right
      x.fillStyle = '#0b1220'; x.fillRect(16, 18, W * 0.62, 18);
      const g2 = x.createLinearGradient(16, 0, 16 + W * 0.62, 0); g2.addColorStop(0, '#2f7dff'); g2.addColorStop(0.8, '#33d1ff'); g2.addColorStop(1, '#ff3b30');
      x.fillStyle = g2; x.fillRect(16, 18, W * 0.62 * clamp(rf, 0, 1), 18);
      x.fillStyle = '#fff'; x.font = 'bold 150px sans-serif'; x.fillText(v, W * 0.33, H * 0.5);
      x.fillStyle = '#8a97a8'; x.font = '28px sans-serif'; x.fillText(mph ? 'mph' : 'km/h', W * 0.33, H * 0.5 + 86);
      x.fillStyle = '#33d1ff'; x.font = 'bold 70px sans-serif'; x.fillText(gear, W * 0.08, H * 0.5);
      x.fillStyle = '#8a97a8'; x.font = '22px sans-serif'; x.fillText(ev ? Math.round(Math.abs(pv.throttle) * sp.kw) + ' kW' : (pv.rpm / 1000).toFixed(1) + 'k rpm', W * 0.08, H * 0.5 + 60);
      x.save(); x.beginPath(); x.roundRect(W * 0.66, 14, W * 0.32, H - 28, 18); x.clip(); x.drawImage(mm, 0, 0, mm.width, mm.height, W * 0.66, 14 - (W * 0.32 - (H - 28)) / 2, W * 0.32, W * 0.32); x.restore();
      x.strokeStyle = '#1e2a3a'; x.lineWidth = 3; x.beginPath(); x.roundRect(W * 0.66, 14, W * 0.32, H - 28, 18); x.stroke();
      bar(W * 0.47, H - 62, 150, pv.fuel, pv.fuel < 0.15 ? '#ff4a3d' : '#3ddc84', (ev ? 'Battery ' : 'Fuel ') + Math.round(pv.fuel * 100) + '%');
    } else {
      const modern = style === 'binnacle', R = 148;
      dial(196, 162, R, kmh * (mph ? 0.621 : 1) / vmax, vmax, mph ? 20 : 20, mph ? 'mph' : 'km/h', 0, modern ? '#4ea8ff' : '#ff6a2a', modern);
      dial(828, 162, R, rf, ev ? 100 : rmax, ev ? 20 : 1, ev ? 'power %' : 'rpm ×1000', ev ? 0 : sp.redline / 1000 / rmax, modern ? '#ffb21a' : '#ff6a2a', modern);
      x.fillStyle = '#fff'; x.font = 'bold 78px sans-serif'; x.fillText(modern ? v : gear, 512, 128);
      x.fillStyle = modern ? '#ffb21a' : '#8a97a8'; x.font = modern ? 'bold 46px sans-serif' : '24px sans-serif'; x.fillText(modern ? gear : 'GEAR', 512, modern ? 190 : 182);
      bar(430, 232, 164, pv.fuel, pv.fuel < 0.15 ? '#ff4a3d' : '#3ddc84', (ev ? 'Battery ' : 'Fuel ') + Math.round(pv.fuel * 100) + '%');
    }
    // telltales
    x.font = 'bold 40px sans-serif';
    if (blinkOn) { x.fillStyle = '#3ddc84'; if (blink === -1 || blink === 2) x.fillText('◀', W * 0.42, 34); if (blink === 1 || blink === 2) x.fillText('▶', W * 0.58, 34); }
    if (blink === 2) { x.fillStyle = blinkOn ? '#ff3b30' : '#5a1510'; x.fillText('▲', W * 0.5, 34); }
    x.font = 'bold 22px sans-serif'; const tt = [];
    if (cruise) tt.push(['#3ddc84', '⊙ ' + Math.round(cruise * 3.6 * (mph ? 0.621 : 1))]);
    if (night > 0.3 || lightsOn) tt.push(['#3ddc84', '◐']);
    if (wiperMode || wet > 0.15) tt.push(['#4ea8ff', '⌒ ' + ['', 'AUTO', 'HI'][wiperMode]]);
    if (pv.tcA > 0.05) tt.push(['#ffb21a', 'TC']); if (pv.absA > 0.05) tt.push(['#ffb21a', 'ABS']); if (pv.escA > 0.05) tt.push(['#ffb21a', 'ESC']);
    if (pv.hand > 0) tt.push(['#ff3b30', '(P)']); if (pv.damage > 0.3) tt.push(['#ffb21a', 'CHECK ENG']); if (pv.engT > 110) tt.push(['#ff3b30', 'TEMP']); if (pv.wear < 0.45) tt.push(['#ffb21a', 'TYRE']); if (sirenOn) tt.push([blinkClock ? '#ff3b30' : '#2a5aff', 'EMERG']);
    tt.forEach(([c, t], i) => { x.fillStyle = c; x.fillText(t, W * 0.5 + (i - (tt.length - 1) / 2) * 92, H - 22); });
    x.fillStyle = '#6b7685'; x.font = '18px sans-serif'; x.fillText(`${String(Math.floor(tod)).padStart(2, '0')}:${String(Math.floor((tod % 1) * 60)).padStart(2, '0')}   ${(save.odo || 0).toFixed(1)} km   ${pv.spec.sound === 'ev' ? '' : '🌡' + Math.round(pv.engT) + '°  '}tyres ${Math.round(pv.tyreT)}°   ${wet > 0.15 ? '🌧 ' : ''}${Math.round(14 + 8 * (1 - night) - wet * 4)}°C`, W * 0.5, 70);
    d.Cluster.tex.needsUpdate = true;
  }
  if (d.Infotainment) {
    const { x, cv } = d.Infotainment, W = cv.width, H = cv.height, port = H > W;
    x.save(); x.fillStyle = '#080b10'; x.fillRect(0, 0, W, H);
    // status bar
    const clock = String(Math.floor(tod)).padStart(2, '0') + ':' + String(Math.floor(tod % 1 * 60)).padStart(2, '0');
    x.fillStyle = '#121822'; x.fillRect(0, 0, W, 46);
    x.font = 'bold 26px sans-serif'; x.textAlign = 'right'; x.fillStyle = '#e8edf3'; x.fillText(clock, W - 16, 32);
    x.textAlign = 'left'; x.fillStyle = '#8a97a8'; x.font = '22px sans-serif'; x.fillText((wet > 0.3 ? '🌧 ' : '☀ ') + Math.round(14 + 8 * Math.sin((tod - 9) / 24 * 6.283)) + '°C', 16, 31);
    // map
    const ms = port ? W : H - 46, mx = 0, my = 46;
    x.drawImage(mm, 0, 0, mm.width, mm.height, mx, my, ms, port ? ms : ms);
    x.strokeStyle = 'rgba(255,255,255,.08)'; x.lineWidth = 2; x.strokeRect(mx + 1, my + 1, ms - 2, ms - 2);
    // info panel
    const px = port ? 20 : ms + 22, pw = (port ? W : W - ms) - 40; let py = port ? my + ms + 46 : 92;
    const line = (txt, font, col, gap) => { x.font = font; x.fillStyle = col; x.fillText(txt, px, py, pw); py += gap; };
    const t = work ? work.title : duty === 'medic' ? (med ? (med.stage === 'hosp' ? '🏥 To hospital' : '🚑 ' + med.kind) : 'EMS · awaiting call') : duty ? (incident ? '🚨 ' + incident.kind : 'Patrol · awaiting dispatch') : city.track ? 'Track day' : taxiOn ? (job ? 'Drop off ' + job.name : offer ? 'Pick up ' + offer.name : 'Taxi') : incident ? '⚠ Jam ahead' : 'Free roam';
    line(t, 'bold 30px sans-serif', '#e8edf3', 36);
    line(gpsTarget ? Math.round(Math.hypot(gpsTarget.x - pv.x, gpsTarget.z - pv.z)) + ' m to go' : 'No route set', '22px sans-serif', '#8a97a8', job ? 32 : 0);
    if (job) line('Fare ' + fmt(job.fare), 'bold 24px sans-serif', '#ffb21a', 0);
    py += port ? 96 : 104;
    x.font = 'bold 92px sans-serif'; x.fillStyle = '#fff'; x.fillText(v, px, py); const vw = x.measureText(v).width;
    x.font = '24px sans-serif'; x.fillStyle = '#8a97a8'; x.fillText(mph ? 'mph' : 'km/h', px + vw + 10, py);
    x.font = 'bold 40px sans-serif'; x.fillStyle = '#ffb21a'; x.textAlign = 'right';
    x.fillText(pv.mode === 'R' ? 'R' : sp.gears.length > 1 ? 'D' + pv.gear : 'D', px + pw, py); x.textAlign = 'left';
    py += 46;
    x.fillStyle = '#1d2633'; x.fillRect(px, py - 20, pw, 2); py += 14;
    line('♪ ' + radio.name, '24px sans-serif', '#4ea8ff', 34);
    line((S.sandbox ? 'Balance ∞' : 'Balance ' + fmt(save.money)) + '   ★ ' + save.rep.toFixed(1), '22px sans-serif', '#8a97a8', 32);
    if (cruise) line('Cruise ' + Math.round(cruise * (mph ? 2.237 : 3.6)), '22px sans-serif', '#3ddc84', 0);
    x.restore(); d.Infotainment.tex.needsUpdate = true;
  }
}
let last = performance.now(), hornT = 5, saveT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!player) return;
  if (editMode) { renderer.render(scene, camera); return; }
  if (RP.on) { updateTime(dt); stepReplay(dt); renderer.render(scene, camera); return; }
  city.updateLights(dt); updateTime(dt); updateWeather(dt); radio.update(); blinkClock = (performance.now() % 760) < 380;
  if (!paused) {
    if (foot) footInput(dt); else if (drone) droneHold(); else readInput(dt);
    pv.step(dt); updateSuspension(dt);
    collide(dt);
    traffic.update(dt, pv, (foot && !footInJunction() ? [{ x: pv.x, z: pv.z, ref: null }, { x: foot.x, z: foot.z, ref: null }] : [{ x: pv.x, z: pv.z, ref: null }]).concat(city.grid ? pedObstacles() : []), wet);
    walkers && walkers.update(dt, pv);
    updateSmoke(dt);
    updateTaxi(dt); checkRed(); updatePlaces(); updateIncidents(dt); updateLaps(dt);
  } else { pv.throttle = 0; }
  updateV6(dt);
  // visuals
  const gy = city.groundY(pv.x, pv.z);
  player.position.set(pv.x, player.position.y + (gy - player.position.y) * Math.min(1, dt * 10), pv.z);
  player.rotation.y = pv.h;
  const ud = player.userData, cg = pv.spec.cg;
  const su = pv.sus || { z: 0, p: 0, r: 0, w: [0, 0, 0, 0] }; void cg;
  const rough = surfName !== 'road' && !paused ? (Math.random() - 0.5) * 0.012 * Math.min(1, pv.speed / 8) : 0;
  const vib = rough + (pv.spec.sound === 'ev' || pv.fuel <= 0 ? 0 : 0.0009 * (1.25 - pv.rpm / pv.spec.redline) * (0.6 + pv.throttle) * Math.sin(now * 0.06 * (1 + pv.rpm / 900)));
  ud.body.position.y = su.z + vib; ud.body.rotation.z = su.p; ud.body.rotation.x = su.r + vib * 0.4;
  ['FL', 'FR', 'RL', 'RR'].forEach((k, i) => { const p = ud.pivots[k]; if (p) { p.baseY ??= p.position.y; p.position.y = p.baseY + su.w[i]; } });
  const lock = pv.spec.lock / (1 + pv.speed * pv.speed / 900);
  const Z = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion();
  for (const [k, p] of Object.entries(ud.pivots)) {
    if (k[0] === 'F') p.rotation.y = pv.steer * lock;
    if (p.wheel) { q.setFromAxisAngle(Z, -pv.spin); p.wheel.quaternion.copy(q).multiply(p.base); }
  }
  if (ud.brushes && ud.brushes.length) { const on = pv.speed > 0.3 || duty === 'sweep'; for (const b of ud.brushes) { b.a += (on ? 9 : 0) * b.s * dt; b.o.quaternion.copy(b.q).multiply(q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.a)); } }
  if (ud.sw) { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), pv.steer * (Number(S.wheelDeg) || 360) * Math.PI / 180); ud.sw.quaternion.copy(ud.swBase).multiply(q); }
  const bk = updateBlink(dt);
  ud.lampSets.L.forEach(m => { m.material = bk.L ? litMat : offMat; }); ud.lampSets.R.forEach(m => { m.material = bk.R ? litMat : offMat; });
  if (ud.hood) {
    ud.hoodA += ((hoodOpen ? 1 : 0) - ud.hoodA) * Math.min(1, dt * 3);
    ud.hood.rotation.z = ud.hoodA * 1.05 + (pv.damage > 0.5 ? 0.09 : 0);
    if (!hoodOpen && ud.hoodA < 0.01 && ud.engine) ud.engine.visible = false;
    if (hoodOpen && pv.speed > 3) hoodOpen = false;
  }
  ud.heads.forEach(L => { L.intensity = lightsOn ? 2500 : 0; });
  (ud.mats['M_Light_Head'] || []).forEach(m => { m.emissiveIntensity = lightsOn ? 6 : 2; });
  (ud.mats['M_Light_Tail'] || []).forEach(m => { m.emissiveIntensity = lightsOn ? 3 : 1.6; });
  if (aiNight !== lightsOn) { aiNight = lightsOn; aiLights.forEach(m => { m.material = lightsOn ? aiLightNight : sharedAI.light; }); }
  const braking = pv.brake > 0.1 || (pv.mode === 'R' && pv.throttle > 0);
  (ud.mats['M_Light_Brake'] || []).forEach(m => { m.emissiveIntensity = braking ? 4 : 0.15; });
  if (steerSvg) steerSvg.style.transform = `rotate(${-pv.steer * (S.steer === 'wheel' ? Number(S.wheelDeg) || 360 : 160)}deg)`;
  updateCamera(dt); updateWipers(dt); splash.userData.update(camera.position.x, camera.position.z, wet); city.sea && city.sea.userData.update(now / 1000);
  updateCabinLight();
  if (cabinOn !== (camMode === 2)) { cabinOn = camMode === 2; audio.setCabin(cabinOn); }
  if (sirenOn || blink === 2) updateBeacons();
  if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; shake *= Math.pow(0.02, dt); }
  sun.position.set(pv.x, 0, pv.z).addScaledVector(sunDir, 200); sun.target.position.set(pv.x, 0, pv.z);
  audio.update(pv, dt, !paused);
  hornT -= dt; if (hornT < 0) { hornT = 6 + Math.random() * 14; audio.distantHorn(); }
  save.odo = (save.odo || 0) + pv.speed * dt / 1000;
  saveT += dt; if (saveT > 10) { saveT = 0; save.fuel[save.current] = pv.fuel; custom(save.current).wear = pv.wear; persist(); }
  $('cluster').style.display = camMode === 2 ? 'none' : '';
  updateHUD(dt); drawMinimap(); drawDash(dt);
  sky.position.set(camera.position.x, 0, camera.position.z);   // the sky box travels with the camera (long maps leave its 4 km box)
  renderer.render(scene, camera);
}

// ------------------------------------------------------------------ v5 systems: suspension, bumps, cruise, wipers, drops, phone, incidents, police duty, laps
let cruise = 0, wiperMode = 0, wPh = 0, wPrev = 0, sirenOn = false, duty = null, dutyPrev = null, nearBumps = [], bumpT = 0, thudCD = 0;
const ensureModel = id => MODELS[id] ? Promise.resolve(MODELS[id]) : (MODEL_P[id] ||= load(URLS[id] || `assets/cars/${id}.glb`, id).then(g => (MODELS[id] = g)));
function toggleCruise() {
  if (cruise) { cruise = 0; toast('Cruise control off', 0.9); return; }
  if (pv.speed < 8 || pv.mode !== 'D') { toast('Cruise needs 30 km/h in Drive', 1.2); return; }
  cruise = pv.u; toast('Cruise set ' + Math.round(cruise * 3.6 * (S.units === 'mph' ? 0.621 : 1)) + (S.units === 'mph' ? ' mph' : ' km/h'), 1.1);
}
function applyCruise() {
  if (!cruise) return;
  if (pv.brake > 0.05 || pv.mode !== 'D' || pv.hand > 0) { cruise = 0; toast('Cruise cancelled', 0.8); return; }
  if (pv.throttle < 0.05) pv.throttle = clamp((cruise - pv.u) * 0.4 + 0.18, 0, 1);
}
function cycleWiper() { wiperMode = (wiperMode + 1) % 3; toast('Wipers: ' + ['off', 'auto', 'fast'][wiperMode], 0.9); }
// emergency lights: off -> lights only -> lights + siren
let emerg = 0;
let yelp = false;
function sirenKind() { const svc = CARS[save.current].service; return svc === 'medic' ? 'medic' : svc === 'dot' ? null : yelp ? 'yelp' : 'police'; }
// emergency vehicles blast an air horn; LIGHTS cycles lights -> wail -> yelp -> off
function hornPress(on) {
  const svc = CARS[save.current].service;
  if (svc === 'police' || svc === 'medic' || (svc === 'dot' && save.current !== 'sweep')) { audio.airHorn(on); return; }   // emergency vehicles: air horn
  audio.hornOn(on);
}
function setEmerg(m) {
  emerg = m; sirenOn = m > 0; audio.siren(m === 2 ? sirenKind() : null);
  const b = ctl('siren'); if (b) { b.textContent = ['LIGHTS', '🔵 ON', '🔊 SIREN'][m]; b.classList.toggle('on', m > 0); }
}
function toggleSiren() {
  if (!CARS[save.current].service) { toast('No emergency lights on this vehicle', 1); return; }
  const svc = CARS[save.current].service;
  // lights -> siren (wail) -> siren (yelp, police) -> off
  if (emerg === 2 && svc === 'police' && !yelp) { yelp = true; audio.siren(sirenKind()); toast('Siren: YELP', 0.9); return; }
  const next = (emerg + 1) % 3; yelp = false;
  setEmerg(svc === 'dot' && next === 2 ? 0 : next);   // DOT trucks have amber beacons but no siren
  toast(['Emergency lights off', 'Lights only: traffic pulls over', 'Lights and siren (WAIL): traffic pulls over'][emerg], 1.1);
}
// speed bumps (Blender props kit, instanced)
function propInstances(name, mats) {
  const src = MODELS.props && MODELS.props.scene.getObjectByName(name); if (!src || !mats.length) return;
  src.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(src.matrixWorld).invert();
  src.traverse(o => {
    if (!o.isMesh) return;
    const local = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    const im = new THREE.InstancedMesh(o.geometry, o.material, mats.length);
    mats.forEach((m, k) => im.setMatrixAt(k, new THREE.Matrix4().multiplyMatrices(m, local)));
    im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im);
  });
}
function placeBumpProps() {
  const bm = [], sg = [], Yv = new THREE.Vector3(0, 1, 0);
  for (const b of city.bumps || []) {
    const rot = Math.atan2(-b.fz, b.fx), lx = -b.fz, lz = b.fx, n = Math.ceil(b.hw * 2);
    for (let k = 0; k < n; k++) { const o = (k - (n - 1) / 2); bm.push(new THREE.Matrix4().compose(new THREE.Vector3(b.x + lx * o, 0.02, b.z + lz * o), new THREE.Quaternion().setFromAxisAngle(Yv, rot), new THREE.Vector3(1.9, 1.75, 1))); }
    for (const sd of [-1, 1]) sg.push(new THREE.Matrix4().compose(new THREE.Vector3(b.x + lx * sd * (b.hw + 1.4) - b.fx * sd * 14, 0, b.z + lz * sd * (b.hw + 1.4) - b.fz * sd * 14), new THREE.Quaternion().setFromAxisAngle(Yv, rot + (sd > 0 ? 0 : Math.PI)), new THREE.Vector3(1, 1, 1)));
  }
  propInstances('PROP_SpeedBump', bm); propInstances('PROP_SignBump', sg);
}
const roadAt = (x, z) => roadHeight(nearBumps, x, z);
function updateSuspension(dt) {
  bumpT -= dt; if (bumpT <= 0) { bumpT = 0.4; nearBumps = (city.bumps || []).filter(b => Math.hypot(b.x - pv.x, b.z - pv.z) < 60); }
  const vz0 = pv.sus ? pv.sus.vz : 0;
  const su = pv.suspend(dt, roadAt);
  thudCD -= dt; const jolt = Math.abs(su.vz - vz0); if (jolt > 0.12 && thudCD <= 0 && pv.speed > 1.5) { thudCD = 0.25; audio.burst(110, 0.22, Math.min(0.7, jolt * 1.8), 'lowpass'); audio.chirp(jolt); if (jolt > 0.14) { shake = Math.max(shake, Math.min(0.14, jolt * 0.12)); buzz(Math.min(90, 25 + jolt * 30)); } }
}
// windscreen raindrops (screen-space, cockpit view) cleared by the wiper sweep
const dropsCv = document.createElement('canvas'); dropsCv.id = 'drops';
Object.assign(dropsCv.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: 2 }); document.body.appendChild(dropsCv);
const dctx = dropsCv.getContext('2d'); let drops = [], dropsT = 0;
function updateDrops(dt, angs) {
  const show = camMode === 2 && !hoodOpen && (wet > 0.04 || drops.length);
  dropsCv.style.display = show ? '' : 'none'; if (!show) { drops.length = 0; return; }
  const W = dropsCv.width = Math.round(innerWidth * 0.5), H = dropsCv.height = Math.round(innerHeight * 0.5);
  const rate = wet * (40 + pv.speed * 3) * dt;
  for (let i = 0; i < rate; i++) if (drops.length < 420) drops.push({ x: Math.random(), y: Math.random() * 0.75, r: 0.5 + Math.random() * 2.2, s: 0 });
  const piv = [[0.62, 1.06, 0.72], [1.04, 1.06, 0.80]];
  drops = drops.filter(d => {
    d.y -= pv.speed * 0.0009 * dt * 60 * (0.3 + d.r * 0.2); d.s = Math.min(1, d.s + pv.speed * 0.02);
    for (let k = 0; k < 2; k++) {
      const [px, py, L] = piv[k], dx = (d.x - px) * W / H, dy = py - d.y, a = Math.atan2(dy, dx), r = Math.hypot(dx, dy);
      const a0 = Math.min(angs[0], angs[1]), a1 = Math.max(angs[0], angs[1]);
      if (r < L && a >= a0 - 0.04 && a <= a1 + 0.04 && a1 - a0 > 0.001) return false;
    }
    return d.y > -0.05;
  });
  dctx.clearRect(0, 0, W, H);
  for (const d of drops) {
    const x = d.x * W, y = d.y * H, r = d.r * (H / 400);
    const g = dctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(0.6, 'rgba(160,175,190,0.18)'); g.addColorStop(1, 'rgba(20,30,40,0.35)');
    dctx.fillStyle = g; dctx.beginPath(); dctx.ellipse(x, y, r, r * (1 + d.s * 2.5), 0, 0, Math.PI * 2); dctx.fill();
  }
}
function updateWipers(dt) {
  const ud = player.userData, on = wiperMode === 2 || (wiperMode === 1 && wet > 0.12);
  const prev = wPh;
  if (on || (wPh % (Math.PI * 2)) > 0.05) wPh += dt * (wiperMode === 2 || wet > 0.7 ? 5.2 : 3.4);
  if (!on && (wPh % (Math.PI * 2)) < 0.12 && wPh > 0.2 && Math.floor(prev / (Math.PI * 2)) !== Math.floor(wPh / (Math.PI * 2))) wPh = 0;
  if (Math.floor(prev / Math.PI) !== Math.floor(wPh / Math.PI)) audio.wiper();
  const a = 1.5 * 0.5 * (1 - Math.cos(wPh)), Yv = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion();
  for (const w of ud.wipers) { q.setFromAxisAngle(Yv, a); w.o.quaternion.copy(w.q).multiply(q); }
  const angs = [Math.PI - wPrev, Math.PI - a];
  updateDrops(dt, angs); wPrev = a;
}
// ------------------------------------------------------------------ phone
const phone = document.createElement('div'); phone.id = 'phone'; document.body.appendChild(phone);
let phoneApp = 'home', fleetJob = 'police';
function togglePhone() { phone.classList.toggle('open'); if (phone.classList.contains('open')) { phoneApp = 'home'; renderPhone(); } }
function renderPhone() {
  const t = Math.floor(tod), mm = Math.floor((tod % 1) * 60);
  const head = `<div class="ph-bar"><span>${String(t).padStart(2, '0')}:${String(mm).padStart(2, '0')}</span><span>📶 🔋</span></div>`;
  const back = `<button class="ph-back" data-p="home">‹ Home</button>`;
  let body = '';
  if (phoneApp === 'home') {
    body = `<div class="ph-grid">${[['sos', '🚨', 'Emergency'], ['weather', '🌦', 'Weather'], ['mode', '🛂', 'Jobs'], ['radio', '📻', 'Radio'], ['time', '🕑', 'Time'], ['maps', '🗺', 'Maps']]
      .map(([k, i, n]) => `<button class="ph-app" data-p="${k}"><b>${i}</b>${n}</button>`).join('')}</div>`;
    if (incident) body += `<div class="ph-card warn">⚠ ${incident.kind} ahead · ${jamCount()} cars queued · ${Math.round(Math.hypot(incident.x - pv.x, incident.z - pv.z))} m</div>`;
  } else if (phoneApp === 'sos') {
    body = back + `<h4>Emergency services</h4>` + [['police', '👮 Police', '911'], ['traffic', '🚓 Traffic police', 'Clears jams and accidents'], ['dot', '🚧 Highway service (DOT)', 'Cones, debris, stalled cars'],
      ['tow', '🛻 Tow truck', 'Removes broken-down cars'], ['medic', '🚑 Ambulance', 'Medical emergency'], ['fire', '🚒 Fire department', 'Fires and crashes']]
      .map(([k, n, d]) => `<button class="ph-row" data-call="${k}"><b>${n}</b><small>${d}</small><i>📞</i></button>`).join('')
      + (responders.length ? `<div class="ph-card">${responders.map(r => `${r.cs} (${r.label}): ${r.state === 'scene' ? 'on scene' : r.state === 'leave' ? 'leaving' : 'ETA ' + Math.ceil(r.eta) + ' s'}`).join('<br>')}</div>` : '');
  } else if (phoneApp === 'weather') {
    body = back + `<h4>Weather</h4><div class="ph-card">Now: ${wet > 0.75 ? 'Storm' : wet > 0.15 ? 'Rain' : 'Clear'} · road grip ${Math.round(pv.grip * 100)}%${mist > 0.3 ? ' · misty' : ''}</div>${S.weather === 'auto' && fc ? `<div class="ph-card">📻 Today: ${fcText(fc)}</div>` : ''}` +
      [['auto', 'Automatic'], ['clear', '☀ Clear'], ['rain', '🌧 Rain'], ['storm', '⛈ Storm']].map(([k, n]) => `<button class="ph-row ${S.weather === k ? 'sel' : ''}" data-w="${k}"><b>${n}</b></button>`).join('');
  } else if (phoneApp === 'mode') {
    body = back + `<h4>Jobs</h4>` + [['free', '🚗 Free roam', 'Drive anywhere'], ['taxi', '🚕 Taxi driver', 'Pick up fares around town'], ['courier', '📦 Courier', 'Parcels, fragile goods and trailer freight'], ['police', '🚓 Traffic police', 'Crashes, jams, directing traffic · choose your car ›'], ['flow', '🚦 Traffic police 2', 'Endless rush hour at the busiest crossroads · choose your car ›'], ['patrol', '👮 Patrol police', 'Speeders, stolen cars, traffic stops (black and white)'], ['medic', '🚑 Paramedic', 'Medical calls in a fast ambulance'], ['dot', '🚧 Highway service (DOT)', 'Debris, potholes, lane closures, towing'], ['sweep', '🧹 Street sweeper', 'Clean littered streets with the brush truck'], ['bus', '🚌 Bus driver', 'Five-stop city routes: on time and smooth'], ['school', '🎓 Driving school', 'Lessons and the driving test with an instructor']]
      .map(([k, n, d]) => `<button class="ph-row ${(k === duty) || (k === 'taxi' && taxiOn) || (k === 'free' && !duty && !taxiOn) ? 'sel' : ''}" ${k === 'police' || k === 'flow' ? `data-p="fleet" data-fl="${k}"` : `data-m="${k}"`}><b>${n}</b><small>${d}${k !== 'free' ? ' · ' + RANKS[rankOf(k)][0] + ' (' + (save.career[k] || 0) + ' jobs)' : ''}</small></button>`).join('');
  } else if (phoneApp === 'radio') {
    body = back + `<h4>Radio</h4><div class="ph-card">♪ ${radio.name}</div><button class="ph-row" data-r="1"><b>Next station ▶</b></button>`;
  } else if (phoneApp === 'time') {
    body = back + `<h4>Time of day</h4>` + [['auto', 'Real cycle'], ['day', 'Always day'], ['night', 'Always night']].map(([k, n]) => `<button class="ph-row ${S.timeMode === k ? 'sel' : ''}" data-t="${k}"><b>${n}</b></button>`).join('');
  } else if (phoneApp === 'fleet') {
    const tc = TRAFFIC_FLEET.includes(save.trafficCar) ? save.trafficCar : 'vigil';
    body = `<button class="ph-back" data-p="mode">‹ Jobs</button><h4>${fleetJob === 'flow' ? 'Traffic police 2' : 'Traffic police'}: pick a car</h4>` + TRAFFIC_FLEET.map(id => { const c = CARS[id];
      return `<button class="ph-row ph-car ${id === tc ? 'sel' : ''}" data-pc="${id}"><img src="assets/thumbs/${id}.jpg" alt=""><b>${c.name}${id === 'vigil' ? ' 🛸' : ''}</b><small>${c.cls.replace('Traffic police ', '')} · ${c.kw} kW · ${c.drive}${id === 'vigil' ? ' · drone on the roof' : ''}</small></button>`; }).join('');
  } else if (phoneApp === 'maps') {
    body = back + `<h4>Travel to</h4>` + Object.entries(MAPS).map(([k, m]) => `<button class="ph-row ${(save.map || 'city') === k ? 'sel' : ''}" data-map="${k}"><b>${m.name}</b><small>${m.size}</small></button>`).join('');
  }
  const oldB = phone.querySelector('.ph-body'), keep = oldB && phone.dataset.app === phoneApp ? oldB.scrollTop : 0;
  phone.innerHTML = head + `<div class="ph-body">${body}</div><button class="ph-home" data-close="1"></button>`;
  phone.dataset.app = phoneApp;
  const nb = phone.querySelector('.ph-body'); if (nb) nb.scrollTop = keep;
}
phone.addEventListener('pointerdown', e => e.stopPropagation());
phone.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.close) { togglePhone(); return; }
  if (d.p) phoneApp = d.p;
  if (d.call) callService(d.call);
  if (d.w) { S.weather = d.w; persist(); toast('Weather: ' + d.w, 1); }
  if (d.t) { S.timeMode = d.t; persist(); }
  if (d.r) radioNext();
  if (d.fl) fleetJob = d.fl;
  if (d.pc) { save.trafficCar = d.pc; persist(); setDuty(fleetJob); phoneApp = 'mode'; }
  if (d.m) setDuty(d.m);
  if (d.map) { if ((save.map || 'city') !== d.map) { save.map = d.map; save.fuel[save.current] = pv.fuel; persist(); location.reload(); return; } }
  renderPhone();
});
// ------------------------------------------------------------------ incidents, emergency units (drive in on real roads), police radio, paramedic job
let incident = null, incT = 75; const responders = [];
const CALL = { police: ['police', 'Police unit'], traffic: ['traffic', 'Traffic police'], backup: ['police', 'Backup unit'], dot: ['dot', 'Highway service'], tow: ['tow', 'Tow truck'], medic: ['medic', 'Ambulance'], fire: ['fire', 'Fire unit'] };
const STREETS = ['Harbor Road', 'Pine Avenue', 'Station Street', 'Bay Drive', 'Ridge Road', 'Market Street', '5th Street', 'Lakeview Boulevard', 'Mill Lane', 'Coast Highway', 'Elm Street', 'Depot Road'];
const pick = a => a[Math.floor(rnd() * a.length)];
const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
const ME = () => duty === 'medic' ? 'Medic 12' : duty === 'patrol' ? 'Meridian 12' : duty === 'dot' ? 'Highway 12' : 'Traffic 12';
let csN = 3;
const callsign = svc => svc === 'medic' ? 'Medic ' + (3 + csN++ % 6) : svc === 'tow' ? 'Tow ' + (2 + csN++ % 5) : svc === 'dot' ? 'Highway ' + (4 + csN++ % 4) : svc === 'fire' ? 'Engine ' + (6 + csN++ % 3) : svc === 'traffic' ? 'Traffic ' + (20 + csN++ % 9) : 'Meridian ' + (21 + (csN++ * 7) % 40);
const num = cs => cs.split(' ').pop();
function jamCount() { if (!incident) return 0; return traffic.cars.filter(a => !a.stalled && a.speed < 1 && Math.hypot(a.x - incident.x, a.z - incident.z) < 110).length; }

// ---------------- police radio: log, HUD, spoken voices, normal chatter
const PR = { log: [], pend: [], chatT: 14, hud: $('radioHUD'), el: $('pradio'), open: false }; document.body.appendChild(PR.el); PR.el.style.zIndex = 40;
function rsay(from, text, opt = {}) {
  PR.log.push({ from, text, t: performance.now(), me: !!opt.me }); if (PR.log.length > 40) PR.log.shift();
  if (!(duty || opt.always)) return;
  audio.squelch();
  if (S.radioVoice !== false && window.speechSynthesis) {
    try {
      const u = new SpeechSynthesisUtterance(text.replace(/10-(\d+)/g, 'ten $1').replace(/[🚨⚠✔]/g, ''));
      const h = [...from].reduce((a, c) => a + c.charCodeAt(0), 0);
      u.rate = 1.12; u.pitch = opt.me ? 1 : 0.65 + (h % 8) * 0.09; u.volume = Math.min(1, 0.9 * (+S.volume || 1));
      speechSynthesis.speak(u);
    } catch (e) { /* no voice on this device */ }
  }
  renderRadio();
}
function later(sec, from, text, opt) { PR.pend.push({ t: sec, from, text, opt }); }
function renderRadio() {
  const now = performance.now(), recent = PR.log.filter(m => now - m.t < 9000).slice(-2);
  PR.hud.innerHTML = duty || recent.some(m => m.me) ? recent.map(m => `<div class="${m.me ? 'me' : ''}"><b>${m.from}:</b> ${m.text}</div>`).join('') : '';
  PR.hud.style.display = PR.hud.innerHTML ? '' : 'none';
  if (!PR.open) return;
  const btn = (k, t, s) => `<button data-rq="${k}"><b>${t}</b><small>${s}</small></button>`;
  PR.el.innerHTML = `<div class="pr-head"><span>📻 ${duty === 'medic' ? 'EMS' : 'Police'} radio · ${ME()}</span><button data-rq="close">✕</button></div>
    <div class="pr-log">${PR.log.slice(-9).map(m => `<div class="${m.me ? 'me' : ''}"><b>${m.from}</b> ${m.text}</div>`).join('') || '<div>Channel quiet…</div>'}</div>
    <div class="pr-grid">${btn('backup', '🚓 Backup', '10-78')}${btn('tow', '🛻 Tow truck', 'Remove vehicle')}${btn('medic', '🚑 Ambulance', 'Injured person')}${btn('dot', '🚧 Highway svc', 'Debris, cones')}
    ${btn('onscene', '📍 On scene', '10-23')}${btn('avail', '✅ Available', '10-8')}${btn('ack', '👍 Copy', '10-4')}${btn('voice', S.radioVoice !== false ? '🔊 Voice on' : '🔇 Voice off', 'Spoken radio')}</div>`;
}
function toggleRadioPanel() { PR.open = !PR.open; PR.el.classList.toggle('open', PR.open); renderRadio(); }
PR.el.addEventListener('pointerdown', e => e.stopPropagation());
PR.el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; radioRequest(b.dataset.rq); renderRadio(); });
function radioRequest(k) {
  const me = ME(), n = num(me); audio.click();
  if (k === 'close') { toggleRadioPanel(); return; }
  if (k === 'voice') { S.radioVoice = S.radioVoice === false; persist(); return; }
  if (k === 'ack') { rsay(me, '10-4.', { me: 1, always: 1 }); return; }
  if (k === 'onscene') { rsay(me, `${me}, 10-23, on scene.`, { me: 1, always: 1 }); later(2, 'Dispatch', `Copy ${n}, on scene at ${clock()}.`, { always: 1 }); return; }
  if (k === 'avail') {
    rsay(me, `${me}, 10-8, available.`, { me: 1, always: 1 }); later(2, 'Dispatch', `10-4 ${n}.`, { always: 1 });
    responders.filter(r => r.target === 'player').forEach(r => { if (r.state !== 'leave') { later(4, r.cs, `${num(r.cs)} clearing, back in service.`, { always: 1 }); unitLeave(r); } });
    return;
  }
  const where = incident && Math.hypot(incident.x - pv.x, incident.z - pv.z) < 140 ? incident : 'player';
  const svc = k === 'backup' ? 'police' : k, role = k;
  if (responders.some(r => r.role === role && r.target === where && r.state !== 'leave')) { rsay('Dispatch', `${n}, a ${CALL[k][1].toLowerCase()} is already assigned to you.`, { always: 1 }); return; }
  const ask = { backup: 'requesting backup at my location', tow: 'requesting a tow truck', medic: 'requesting an ambulance, one injured', dot: 'requesting highway service for debris on the roadway' }[k];
  rsay(me, `Dispatch, ${me}, ${ask}.`, { me: 1, always: 1 });
  if (where !== 'player') where.req[k] = true;
  dispatchUnit(svc, role, where, 2.5);
}
const clock = () => String(Math.floor(tod)).padStart(2, '0') + String(Math.floor(tod % 1 * 60)).padStart(2, '0') + ' hours';
function chatter(dt) {
  for (const p of PR.pend) p.t -= dt;
  while (PR.pend.length && PR.pend[0].t <= 0) { const p = PR.pend.shift(); rsay(p.from, p.text, p.opt); }
  PR.pend.sort((a, b) => a.t - b.t);
  if (!duty || (PR.chatT -= dt) > 0) return;
  PR.chatT = 22 + rnd() * 30;
  const u = callsign('police'), n = num(u), st = pick(STREETS), m = callsign('medic');
  const lines = [
    () => { rsay(u, `Dispatch, ${u}, traffic stop on ${st}, grey hatchback, one occupant.`); later(3, 'Dispatch', `Copy ${n}, advise when code 4.`); later(28, u, `${n}, code 4, verbal warning issued. Back in service.`); },
    () => { rsay(u, `${u}, going 10-7 at the depot for coffee, fifteen minutes.`); later(3, 'Dispatch', `Copy ${n}. Enjoy.`); },
    () => { rsay('Dispatch', `Any unit near ${st}, report of a loose dog in the roadway.`); later(4, u, `${u} has it, two minutes out.`); },
    () => rsay(m, `${m}, transporting one to Meridian General, stable.`),
    () => { rsay(u, `Dispatch, ${u}, show me 10-8.`); later(2.5, 'Dispatch', `10-4 ${n}.`); },
    () => { rsay('Dispatch', `${u}, see the caller on ${st} about a parking complaint.`); later(3, u, '10-4, en route.'); },
    () => rsay(u, `${u}, running speed checks on ${st}. Quiet ${night > 0.5 ? 'tonight' : 'today'}.`),
    () => wet > 0.3 ? rsay('Dispatch', 'All units, be advised: heavy rain, roads are slick, watch your speed.') : rsay(u, `${n}, the lights at ${st} and ${pick(STREETS)} are flashing amber. Can someone notify the city?`),
    () => PR.kudos ? (rsay(u, `${u} to ${num(ME())}, nice work on that last scene.`), PR.kudos = 0) : rsay('Dispatch', `Units be advised, ${pick(STREETS)} is closed for roadworks until further notice.`),
  ];
  pick(lines)();
}

// ---------------- AI emergency units: route on the road network, keep right, overtake queues, park smartly
function prepPath(pts) {
  const Q = [];
  for (const [x, z] of pts) if (!Q.length || Math.hypot(x - Q[Q.length - 1].x, z - Q[Q.length - 1].z) > 1.2) Q.push({ x, z });
  const O = Q.map((p, k) => {
    if (k === 0 || k === Q.length - 1) return p;
    const a = Q[k - 1], b = Q[k + 1]; let fx = b.x - a.x, fz = b.z - a.z; const L = Math.hypot(fx, fz) || 1;
    return { x: p.x - fz / L * 1.8, z: p.z + fx / L * 1.8 };
  });
  const cum = [0]; for (let k = 1; k < O.length; k++) cum.push(cum[k - 1] + Math.hypot(O[k].x - O[k - 1].x, O[k].z - O[k - 1].z));
  return { P: O, cum, len: cum[cum.length - 1] || 0 };
}
function pathAt(pa, s) {
  if (pa.P.length < 2) return pa.P[0];
  s = Math.max(0, Math.min(pa.len, s)); const c = pa.cum; let lo = 0, hi = c.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= s) lo = m; else hi = m; }
  const a = pa.P[lo], b = pa.P[hi], t = (s - c[lo]) / ((c[hi] - c[lo]) || 1);
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}
function parkFor(u) {
  if (u.target === 'player') { const fx = Math.cos(pv.h), fz = -Math.sin(pv.h); return { x: pv.x - fx * 13 + Math.sin(pv.h) * 0.6, z: pv.z - fz * 13 + Math.cos(pv.h) * 0.6, h: pv.h }; }
  const I = u.target, fx = Math.cos(I.h), fz = -Math.sin(I.h), rx = Math.sin(I.h), rz = Math.cos(I.h);
  const [d, side, ang] = { backup: [-17, 2.2, 0.3], officer: [-17, 2.2, 0.3], police: [-17, 2.2, 0.3], tow: [8.5, 0, 0], medic: [17, 1.2, 0], dot: [-32, 2.4, 0], fire: [-26, 2.0, 0] }[u.role] || [-20, 2, 0];
  return { x: I.x + fx * d + rx * side, z: I.z + fz * d + rz * side, h: I.h + ang };
}
function startPoint(to) {
  let best = null, bs = 1e9;
  for (let k = 0; k < 24; k++) {
    const c = city.curbSpot(rnd).road, d = Math.hypot(c.x - to.x, c.z - to.z), dp = Math.hypot(c.x - pv.x, c.z - pv.z);
    const score = Math.abs(d - 230) + (dp < 110 ? 400 : 0); if (score < bs) { bs = score; best = c; }
  }
  return best || { x: to.x - 150, z: to.z };
}
function dispatchUnit(svc, role, target, delay = 3) {
  if (responders.filter(r => r.state !== 'leave').length >= 6) { rsay('Dispatch', 'All units are committed, stand by.', { always: 1 }); return null; }
  const fl = TRAFFIC_FLEET.filter(k => MODELS[k]), id = svc === 'traffic' && fl.length ? pick(fl) : SERVICE[svc] || 'sentinel', cs = callsign(svc);
  const u = { svc, id, cs, role, target, label: CALL[svc === 'police' ? 'police' : svc][1], state: 'wait', delay, t: 0, s: 0, speed: 0, lat: 0, blockT: 0, spin: 0, vmax: svc === 'tow' || svc === 'dot' ? 15 : svc === 'medic' ? 27 : 21, code3: svc !== 'tow' && svc !== 'dot' };
  u.park = parkFor(u); const st = startPoint(u.park); u.x = st.x; u.z = st.z;
  u.path = prepPath(city.route({ x: st.x, z: st.z }, u.park)); u.h = 0;
  u.eta = delay + u.path.len / (u.vmax * 0.62);
  responders.push(u); ensureModel(id).catch(() => {});
  if (target !== 'player' && target) target.units.push(u);
  if (role !== 'pullover') later(delay * 0.5, 'Dispatch', `${u.cs}, respond ${role === 'backup' || target === 'player' ? 'to assist ' + num(ME()) : 'to the ' + (target.kind || 'scene').toLowerCase()}${target !== 'player' && target ? ' on ' + target.street : ''}.`, { always: 1 });
  if (role !== 'pullover') later(delay * 0.5 + 2.2, u.cs, `${num(u.cs)} copies, ${u.code3 ? 'rolling code 3' : 'en route'}, ETA ${Math.round(u.eta / 5) * 5} seconds.`, { always: 1 });
  return u;
}
function unitLeave(u) {
  u.state = 'leave'; u.t = 0;
  const far = startPoint({ x: u.x, z: u.z }); u.path = prepPath(city.route({ x: u.x, z: u.z }, far)); u.s = 0; u.lat = 0;
  u.park = { x: far.x, z: far.z, h: u.h };
}
function driveUnit(u, dt) {
  const pa = u.path, left = pa.len - u.s;
  const p0 = pathAt(pa, u.s), p1 = pathAt(pa, u.s + 6), p2 = pathAt(pa, u.s + 22);
  const da = Math.abs(wrapA(Math.atan2(-(p2.z - p1.z), p2.x - p1.x) - Math.atan2(-(p1.z - p0.z), p1.x - p0.x)));
  let vT = Math.min(u.vmax, Math.max(5.5, u.vmax * (1 - da / 1.3)));
  vT = Math.min(vT, Math.sqrt(2 * 3.2 * Math.max(0, left)) + 0.2);
  const fx = Math.cos(u.h), fz = -Math.sin(u.h);
  let laneBlocked = false;
  if (left > 14) {
    const obs = traffic.cars.map(a => [a.x, a.z, a.speed, a]).concat([[pv.x, pv.z, pv.speed, null]]);
    for (const [ox, oz, osp, a] of obs) {
      const rx = ox - u.x, rz = oz - u.z, ah = rx * fx + rz * fz, lat = rx * Math.sin(u.h) + rz * Math.cos(u.h);
      if (ah > -6 && ah < 24 && Math.abs(lat + u.lat) < 1.9 && osp < 3) laneBlocked = true;
      if (ah > 0 && ah < 16 && Math.abs(lat) < 1.9) vT = Math.min(vT, ah < 7 ? 0 : osp + (ah - 7) * 0.9);
      if (a && u.code3 && ah > 0 && ah < 75 && Math.abs(lat) < 9 && !(incident && Math.hypot(a.x - incident.x, a.z - incident.z) < 80)) a.yieldT = 2.5;
    }
  }
  if (laneBlocked) u.blockT = 3; else u.blockT = Math.max(0, u.blockT - dt);
  const want = u.blockT > 0 && left > 14 ? -3.5 : 0;            // swing into the opposite lane around a stopped queue
  u.lat += Math.max(-dt * 1.8, Math.min(dt * 1.8, want - u.lat));
  if (want < 0) vT = Math.max(vT, Math.abs(u.lat) > 2.8 ? Math.min(u.vmax * 0.55, 10) : 2.5);
  u.speed += Math.max(-9 * dt, Math.min(3.6 * dt, vT - u.speed));
  if (u.speed < 0.3 && left > 14) { u.stuck = (u.stuck || 0) + dt; if (u.stuck > 6) { u.s += 8; u.stuck = 0; } } else u.stuck = 0;
  u.s = Math.min(pa.len, u.s + u.speed * dt);
  const p = pathAt(pa, u.s), q = pathAt(pa, u.s + 5);
  const ht = left < 9 && u.state === 'drive' ? u.park.h : (Math.hypot(q.x - p.x, q.z - p.z) > 0.2 ? Math.atan2(-(q.z - p.z), q.x - p.x) : u.h);
  const dh = wrapA(ht - u.h); u.h += dh * Math.min(1, dt * 4.5);
  u.x = p.x + Math.sin(u.h) * u.lat; u.z = p.z + Math.cos(u.h) * u.lat;
  u.brake = vT < u.speed - 0.5; u.steer = Math.max(-0.4, Math.min(0.4, dh * 1.5));
  return left < 0.6 && u.speed < 0.4;
}
function updateUnits(dt) {
  let sirenNear = null;
  for (const u of responders) {
    if (u.state === 'wait') {
      u.delay -= dt; u.eta -= dt; if (u.delay > 0) continue;
      if (!MODELS[u.id]) { u.delay = 0.5; continue; }
      u.ai = makeAICar(u.id); u.state = 'drive'; const p1 = pathAt(u.path, 5); u.h = Math.atan2(-(p1.z - u.z), p1.x - u.x);
    }
    u.eta = Math.max(0, u.eta - dt);
    if (u.state === 'drive' || u.state === 'leave') {
      if (u.target === 'player' && u.state === 'drive' && (u.repath = (u.repath || 0) - dt) <= 0) {
        u.repath = 3; const np = parkFor(u); if (Math.hypot(np.x - u.park.x, np.z - u.park.z) > 12) { u.park = np; u.path = prepPath(city.route({ x: u.x, z: u.z }, np)); u.s = 0; }
      }
      const arrived = driveUnit(u, dt);
      if (u.code3 && u.state === 'drive' && Math.hypot(u.x - pv.x, u.z - pv.z) < 170) sirenNear = u.svc === 'medic' ? 'medic' : 'police';
      if (u.state === 'drive' && arrived) unitArrive(u);
      if (u.state === 'leave' && (u.s > Math.min(u.path.len - 1, 190) || (u.s > 40 && Math.hypot(u.x - pv.x, u.z - pv.z) > 260))) unitGone(u);
    } else if (u.state === 'scene') unitWork(u, dt);
    if (u.target === 'player' && u.state === 'scene' && Math.hypot(pv.x - u.x, pv.z - u.z) > 45) { u.state = 'drive'; u.repath = 0; if (rnd() < 0.5) later(1, u.cs, `${num(u.cs)}, I'm right behind you, ${num(ME())}.`); }
    if (u.ai) {
      u.ai.root.position.set(u.x, city.groundY(u.x, u.z) > 0 ? 0.15 : 0, u.z); u.ai.root.rotation.y = u.h;
      u.spin += u.speed * dt / u.ai.r; u.ai.wheelSpin(u.spin, u.steer || 0); u.ai.setBrake(u.brake || u.state === 'scene');
      u.ai.flash && u.ai.flash(blinkClock); u.ai.setBlink(u.svc === 'tow' && u.state === 'scene' ? 2 : 0);
      if (u.towing) { const a = u.towing, fx = Math.cos(u.h), fz = -Math.sin(u.h); a.v.root.position.set(u.x - fx * 6.8, 0.25, u.z - fz * 6.8); a.v.root.rotation.set(0, u.h, 0.06); a.v.root.visible = true; }
    }
  }
  for (let i = responders.length - 1; i >= 0; i--) if (responders[i].done) responders.splice(i, 1);
  const want = emerg === 2 ? sirenKind() : sirenNear;
  if (want !== PR.siren) { PR.siren = want; audio.siren(want); }
}
function unitArrive(u) {
  u.state = 'scene'; u.t = 0; u.speed = 0;
  const I = u.target !== 'player' ? u.target : null;
  rsay(u.cs, pick([`${num(u.cs)} on scene.`, `${num(u.cs)}, 10-23.`, `${num(u.cs)}, arriving on scene now.`]), { always: !!(I && I.player) || u.target === 'player' });
  if (!I) { u.t = u.role === 'backup' || u.role === 'police' ? -120 : -40; return; }
  if (u.role === 'backup') { I.backup = true; later(2.5, u.cs, `${num(u.cs)}, I've got the back of the queue blocked. Second lane is covered.`, { always: I.player }); }
  if (u.role === 'officer') I.officer = u;
}
function unitWork(u, dt) {
  u.t += dt; const I = u.target !== 'player' ? u.target : null;
  if (!I) { if (u.t > 0) { later(0.5, u.cs, `${num(u.cs)}, clearing, back in service.`); unitLeave(u); } return; }
  if (I !== incident) { unitLeave(u); return; }
  if (u.role === 'tow' && !I.towed && u.t > 11) {
    I.towed = true; u.towing = I.ai; I.ai.towedBy = u; if (I.ai2) { I.ai2.stalled = false; }
    rsay(u.cs, `${num(u.cs)}, vehicle is hooked. Clearing the scene.`, { always: I.player }); unitLeave(u);
  }
  if (u.role === 'medic' && !I.medicDone && u.t > 13) { I.medicDone = true; rsay(u.cs, `${num(u.cs)}, patient treated, transporting to Meridian General. Stable.`, { always: I.player }); unitLeave(u); }
  if (u.role === 'dot' && !I.dotDone && u.t > 11) { I.dotDone = true; I.debris.forEach(o => scene.remove(o)); I.debris = []; rsay(u.cs, `${num(u.cs)}, roadway is clear of debris.`, { always: I.player }); }
  if (u.role === 'fire' && u.t > 12) unitLeave(u);
}
function unitGone(u) {
  if (u.ai) scene.remove(u.ai.root); u.done = true;
  if (u.towing) { const a = u.towing; a.towedBy = null; a.stalled = false; a.v.root.rotation.set(0, a.h, 0); traffic.place && traffic.place(a); u.towing = null; }
}

// ---------------- incidents: multi-step scenes
const KINDS = [
  { k: 'breakdown', name: 'Broken-down car', w: 3, steps: ['secure', 'flares', 'talk', 'tow', 'direct', 'reopen'],
    say: ['The engine just died on me, officer. It won\'t even crank.', 'Smoke came out of the hood, so I pulled over as fast as I could.', 'I think the timing belt went. There was a loud bang.'] },
  { k: 'collision', name: 'Rear-end collision', w: 3, two: true, steps: ['secure', 'flares', 'talk', 'medic', 'report', 'tow', 'direct', 'reopen'],
    say: ['He just slammed into the back of me at the light!', 'I looked down for one second… I\'m so sorry.'], hurt: ['My neck really hurts. I can\'t turn my head.', 'The other driver is holding his arm, he looks hurt.'] },
  { k: 'debris', name: 'Debris blocking the lane', w: 2, steps: ['secure', 'flares', 'talk', 'dot', 'direct', 'reopen'],
    say: ['A mattress and some boxes fell off a pickup right in front of me!', 'There\'s wood and metal all over the lane, I nearly hit it.'] },
  { k: 'truck', name: 'Stalled delivery truck', w: 1.5, steps: ['secure', 'backup', 'flares', 'talk', 'tow', 'direct', 'reopen'],
    say: ['The gearbox is gone. I\'ve got a full load of furniture back there.', 'Air brakes locked up and she won\'t move.'] },
  { k: 'junction', name: 'Gridlock: signals out', w: 0, steps: ['secure', 'junction', 'signals'], say: ['The lights have been dead for twenty minutes!'] },
];
const STEP = {
  secure: { txt: 'Park behind the scene with emergency lights on', ai: 3 },
  backup: { txt: 'Radio for backup to block the second lane', radio: 'backup', ai: 2 },
  flares: { txt: 'Get out and place flares and cones', act: 'PLACE FLARES', foot: 1, ai: 4 },
  talk: { txt: 'Walk up to the car and talk to the driver', act: 'TALK TO DRIVER', foot: 1, r: 4.5, ai: 5 },
  medic: { txt: 'Radio for an ambulance for the injured', radio: 'medic', ai: 2 },
  report: { txt: 'Write the accident report', act: 'WRITE REPORT', hold: 5, ai: 6 },
  tow: { txt: 'Radio for a tow truck', radio: 'tow', ai: 2 },
  dot: { txt: 'Radio highway service to clear the debris', radio: 'dot', ai: 2 },
  direct: { txt: 'On foot, direct traffic: choose which side stops and which side goes', foot: 1, ai: 9 },
  reopen: { txt: 'Collect the cones and reopen the road (on foot)', act: 'REOPEN ROAD', foot: 1, ai: 3 },
  junction: { txt: 'On foot in the junction: choose which sides GO and which STOP', foot: 1, ai: 9 },
  signals: { txt: 'Reset the traffic signals (on foot, hold)', act: 'RESET SIGNALS', foot: 1, hold: 4, r: 22, ai: 3 },
};
const flareMat = new THREE.MeshBasicMaterial({ color: 0xff3020, toneMapped: false }), flareGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.35, 6);
function addCones(I) {
  I.closed = true;
  const src = MODELS.props && MODELS.props.scene.getObjectByName('PROP_Cone');
  const fx = Math.cos(I.h), fz = -Math.sin(I.h), rx = Math.sin(I.h), rz = Math.cos(I.h);
  for (const [d, o] of [[6, 0.2], [10, 0.7], [14, 1.2], [18, 1.7], [24, 2.2]]) {
    const x = I.x - fx * d - rx * o, z = I.z - fz * d - rz * o;
    if (src) { const c = src.clone(); c.position.set(x, 0, z); scene.add(c); I.objs.push(c); }
  }
  for (const d of [30, 40, 50]) { const f = new THREE.Mesh(flareGeo, flareMat); f.position.set(I.x - fx * d - rx * 0.8, 0.06, I.z - fz * d - rz * 0.8); f.rotation.z = Math.PI / 2; scene.add(f); I.objs.push(f); }
}
function addDebris(I) {
  const fx = Math.cos(I.h), fz = -Math.sin(I.h), rx = Math.sin(I.h), rz = Math.cos(I.h);
  const mats = [new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 0.9 }), new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.9 }), new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.8 })];
  for (let k = 0; k < 7; k++) {
    const m = new THREE.Mesh(k === 1 ? new THREE.BoxGeometry(1.9, 0.22, 1.4) : k === 6 ? new THREE.TorusGeometry(0.33, 0.12, 8, 16) : new THREE.BoxGeometry(0.3 + rnd() * 0.6, 0.25 + rnd() * 0.4, 0.3 + rnd() * 0.5), mats[k === 1 ? 1 : k === 6 ? 2 : 0]);
    const d = 5 + rnd() * 8, o = (rnd() - 0.5) * 3; m.position.set(I.x + fx * d + rx * o, 0.15, I.z + fz * d + rz * o); m.rotation.set(k === 6 ? Math.PI / 2 : 0, rnd() * 3, 0); scene.add(m); I.debris.push(m);
  }
}
function spawnIncident(force) {
  const list = traffic.cars.filter(a => a.phase === 'road' && !a.stalled && !a.towedBy && Math.hypot(a.x - pv.x, a.z - pv.z) > 90 && Math.hypot(a.x - pv.x, a.z - pv.z) < (duty === 'police' ? 700 : 450));
  if ((force === 'junction' || (!force && city.grid && rnd() < (duty === 'police' ? 0.5 : 0.3))) && spawnJunctionJam()) return;
  if (!list.length) return;
  let tot = 0; KINDS.forEach(k => tot += k.w); let r = rnd() * tot, K = KINDS[0]; for (const k of KINDS) { r -= k.w; if (r <= 0) { K = k; break; } }
  if (force) K = KINDS.find(k => k.k === force) || K;
  const ai = list[Math.floor(rnd() * list.length)]; ai.stalled = true;
  const I = { ai, x: ai.x, z: ai.z, h: ai.h, K, kind: K.name, steps: K.steps.slice(), step: 0, stepT: 0, hold: 0, prog: 0, req: {}, units: [], objs: [], debris: [], t: 0, pen: 0, street: pick(STREETS), injured: K.k === 'collision' && rnd() < 0.65, player: duty === 'police', autoT: 60 + rnd() * 50 };
  if (K.two) {   // the car behind ran into it
    const b = traffic.cars.filter(a => a !== ai && !a.stalled && a.phase === 'road' && (a.e ? a.e === ai.e && a.dir === ai.dir : a.i === ai.i && a.j === ai.j && a.d === ai.d) && a.s < ai.s && a.s > ai.s - 80).sort((p, q) => q.s - p.s)[0];
    if (b) { b.stalled = true; b.s = Math.max(0, ai.s - 6.2); I.ai2 = b; }
  }
  if (K.k === 'debris') addDebris(I);
  incident = I; feedScene(I, 2, 0);
  if (duty === 'police') {
    gpsTarget = new THREE.Vector3(ai.x, 0, ai.z);
    rsay('Dispatch', `${num(ME())}, respond to a ${K.name.toLowerCase()} on ${I.street}, traffic is backing up.`, { always: 1 });
    later(2.5, ME(), `${ME()} copies, en route.`, { me: 1, always: 1 });
    toast('🚨 Dispatch: ' + K.name + ' on ' + I.street + '. Follow the GPS.', 3); audio.chime();
  } else toast('⚠ Traffic alert: ' + K.name.toLowerCase() + ' on ' + I.street + '. Call it in on your phone (P).', 2.6);
}
function curStep() { const I = incident; return I && I.steps[I.step]; }
function nextStep() {
  const I = incident; I.step++; I.stepT = 0; I.prog = 0; I.hold = 0;
  while (I.steps[I.step] === 'medic' && !I.injured) I.step++;
  if (I.step >= I.steps.length) resolveIncident(I.player && duty === 'police');
  else if (I.player) audio.click();
}
function radioStepDone(I, k) { return k === 'tow' ? I.towed : k === 'medic' ? I.medicDone : k === 'dot' ? I.dotDone : k === 'backup' ? I.backup : false; }
function updateIncident(dt) {
  if (!city.track && !incident) { incT -= dt; if (incT <= 0) spawnIncident(); }
  const I = incident; if (!I) return;
  I.t += dt; const k = curStep(), st = STEP[k], d = Math.hypot(I.x - pv.x, I.z - pv.z);
  const actor = duty === 'police' ? 'player' : I.officer && I.officer.state === 'scene' ? 'ai' : null;
  if (duty === 'police') I.player = true;
  if (!actor && duty !== 'police') {   // nobody handling it yet: dispatch sends an AI officer
    I.autoT -= dt;
    if (I.autoT <= 0 && !I.units.some(u => u.role === 'officer')) { dispatchUnit('traffic', 'officer', I, 1); toast('🚓 Traffic police dispatched to the ' + I.kind.toLowerCase(), 1.6); }
    if (I.t > 480) resolveIncident(false);
    return;
  }
  I.stepT += dt;
  if (actor === 'ai') {   // smart AI officer works the checklist on its own
    if (st.radio) {
      if (!I.req[k]) { I.req[k] = true; rsay(I.officer.cs, `Dispatch, ${I.officer.cs}, requesting ${({ tow: 'a tow truck', medic: 'an ambulance', dot: 'highway service', backup: 'backup' })[k]} at the ${I.kind.toLowerCase()}.`); dispatchUnit(k === 'backup' ? 'police' : k, k, I, 2); }
      if (radioStepDone(I, k)) nextStep();
    } else if (k === 'junction') {   // the AI officer gives each side a turn
      const J = I.junc; J.mode = 'manual'; J.aiT = (J.aiT || 0) + dt;
      if (J.aiT > 12) { J.aiT = 0; J.slot = ((J.slot || 0) + 1) % J.ap.length; }
      J.go.clear(); if (J.aiT > 2.5) J.go.add(jKey(J.ap[J.slot || 0]));
      if ((I.feedT = (I.feedT || 0) + dt) > 30) { I.feedT = 0; feedJunction(I, 2); }
      if (junctionDone(I) || I.stepT > 130) nextStep();
    } else if (k === 'direct') {   // the AI officer alternates the two directions
      if (!I.flow) { I.flow = { with: 'go', against: 'stop' }; feedScene(I, 3, 3); } I.flowT = (I.flowT || 0) + dt;
      if (I.flowT > (I.flow.with === 'go' ? 13 : 9)) { I.flowT = 0; const w = I.flow.with === 'go'; I.flow.with = 'stop'; I.flow.against = 'stop'; setTimeout(() => { if (I.flow) { I.flow.with = w ? 'stop' : 'go'; I.flow.against = w ? 'go' : 'stop'; } }, 2500); }
      if (directDone(I) || I.stepT > 110) { I.flow = null; nextStep(); }
    } else if (I.stepT > st.ai) {
      if (k === 'flares') addCones(I);
      if (k === 'talk' && I.injured) later(1, I.officer.cs, `${num(I.officer.cs)}, I have one injured, neck pain.`);
      nextStep();
    }
    return;
  }
  // the player works the scene
  const stopped = pv.speed < 2, lit = emerg > 0;
  if (!I.endless && d < 60 && !lit && pv.speed < 6 && (I.warn = (I.warn || 0) - dt) <= 0) { I.warn = 4; I.pen += 1; toast('Lights on (L) to protect the scene', 1.4); }
  if (k === 'secure') { if (d < 40 && stopped && lit) { I.prog += dt / 2; if (I.prog >= 1) { rsay(ME(), `${ME()}, 10-23 at the ${I.kind.toLowerCase()}. Securing the scene.`, { me: 1, always: 1 }); nextStep(); } } }
  else if (st.radio) { if (radioStepDone(I, k)) nextStep(); else if (!I.req[k] && I.stepT > 25 && (I.nag = (I.nag || 0) - dt) <= 0) { I.nag = 20; toast('Use the police radio (📻 / B) to ' + st.txt.toLowerCase(), 2); } }
  else if (k === 'junction') {
    const J = I.junc;
    if ((foot && footDist(I.x, I.z) < 40) || droneNear(I, 70)) {
      if (J.mode !== 'manual') { J.mode = 'manual'; J.go.clear(); feedJunction(I, 2); I.feedT = 0; toast('You are in charge. Tap a side to let it GO, tap again to STOP it.', 2.6); }
      if ((I.feedT += dt) > (I.endless ? 2.5 : 22)) { I.feedT = 0; const q = junctionQueues(J); if (Object.values(q).reduce((a, b) => a + b, 0) < (I.endless ? 30 : 5)) feedJunction(I, I.endless ? 3 : 2); }
      if (I.endless) { flowPostTick(I, dt); return; }
      I.prog = Math.min(1, jPassed(J) / jNeed(I));
      if (junctionDone(I)) { J.go = new Set(J.ap.map(jKey)); nextStep(); toast('Junction cleared! Now reset the signals.', 2.2); }
    } else { if (J.mode === 'manual' && footDist(I.x, I.z) > 60) J.mode = 'out'; if ((I.footNag = (I.footNag || 0) - dt) <= 0 && d < 60) { I.footNag = 8; toast('Get out (🚪 OUT) and walk into the junction to direct traffic', 1.8); } }
  }
  else if (k === 'direct') {
    if ((foot && footDist(I.x, I.z) < 45) || droneNear(I, 70)) {
      if (!I.flow) { I.flow = { with: 'stop', against: 'go' }; feedScene(I, 10, 8); I.feedT = 0; }
      if ((I.feedT += dt) > 6 && (I.qWith || 0) < 6) { I.feedT = 0; feedScene(I, 6, 0); }
      if ((I.feedA = (I.feedA || 0) + dt) > 3 && (I.qAg || 0) < 5) { I.feedA = 0; feedScene(I, 0, 5); }
      const need = I.backup ? 5 : 7; I.prog = Math.min(1, ((I.passed || 0) / need) * 0.7 + Math.min(1, (I.agPassed || 0) / 3) * 0.3);
      if (directDone(I) || (I.stepT > 160 && (I.passed || 0) >= 2)) { I.flow = { with: 'go', against: 'go' }; nextStep(); I.flow = null; toast('Traffic is flowing again. Collect the cones.', 2); }
    } else if ((I.footNag = (I.footNag || 0) - dt) <= 0 && d < 60) { I.footNag = 8; toast('Get out (🚪 OUT) and walk to the scene to direct traffic', 1.8); }
  }
  if (st.foot && st.act && !foot && d < 50 && pv.speed < 2 && (I.footNag = (I.footNag || 0) - dt) <= 0) { I.footNag = 8; toast('Get out of the car (🚪 OUT) to ' + st.act.toLowerCase(), 1.8); } else if (st.hold && I.hold > 0) {
    if ((d < 25 && stopped) || footDist(I.x, I.z) < 25) { I.prog += dt / st.hold; toast(`${st.txt}… ${Math.round(Math.min(1, I.prog) * 100)}%`, 0.3); if (I.prog >= 1) nextStep(); } else { I.hold = 0; I.prog = 0; }
  }
}
function incidentActLabel() {
  const I = incident; if (!I || duty !== 'police') return null;
  const k = curStep(), st = STEP[k]; if (!st || !st.act || I.hold) return null;
  if (st.foot) return foot && footDist(I.x, I.z) < (st.r || 30) ? st.act : null;
  if (pv.speed > 2) return null;
  return Math.hypot(I.x - pv.x, I.z - pv.z) < (st.r || 30) ? st.act : null;
}
function incidentAct() {
  const I = incident, k = curStep(), st = STEP[k];
  if (k === 'flares') { addCones(I); toast('Flares lit and cones set out', 1.2); nextStep(); }
  else if (k === 'talk') {
    const line = I.injured && I.K.hurt ? pick(I.K.hurt) : pick(I.K.say); I.quote = line;
    toast('💬 “' + line + '”', 3.2);
    if (I.injured) later(2, ME(), `${ME()}, one injured at the scene. Stand by.`, { me: 1, always: 1 });
    nextStep();
  } else if (st.hold) { I.hold = 1; I.prog = 0; }
  else if (k === 'reopen') nextStep();
}
function resolveIncident(byPlayer) {
  const I = incident; if (!I) return;
  if (!I.towed && I.ai) { I.ai.stalled = false; } if (I.ai2) I.ai2.stalled = false; endJunction(I);
  towerOff(); I.objs.forEach(o => scene.remove(o)); I.debris.forEach(o => scene.remove(o));
  I.units.forEach(u => { if (u.state === 'scene' || u.state === 'drive' || u.state === 'wait') { if (u.state === 'wait') u.done = true; else unitLeave(u); } });
  if (byPlayer) {
    const tBonus = Math.max(0, 240 - I.t) * 1.2, jam = jamCount();
    const pay = Math.max(120, Math.round((200 + I.steps.length * 60 + jam * 25 + tBonus - I.pen * 40) * careerPay('police'))); careerAdd('police');
    if (!S.sandbox) save.money += pay; save.rep = Math.min(5, save.rep + 0.06); persist(); audio.chime();
    rsay(ME(), `${ME()}, scene is clear, road is open. Back in service.`, { me: 1, always: 1 }); later(2.5, 'Dispatch', `Copy ${num(ME())}, good work.`, { always: 1 });
    toast(`✔ Scene cleared in ${Math.floor(I.t / 60)}:${String(Math.floor(I.t % 60)).padStart(2, '0')} · Paid ${fmt(pay)}`, 3); PR.kudos = 1;
  } else toast('✔ Road cleared. Traffic is moving again.', 2);
  incident = null; incT = duty === 'police' ? 30 + rnd() * 30 : 90 + rnd() * 80; if (duty === 'police') gpsTarget = null;
}
function callService(k) {   // phone calls (any mode)
  const svc = CALL[k][0];
  const near = incident && Math.hypot(incident.x - pv.x, incident.z - pv.z) < 500 ? incident : null;
  let role = k === 'traffic' || k === 'police' ? (near && duty !== 'police' && !near.units.some(u => u.role === 'officer') ? 'officer' : 'backup') : k;
  const target = (role === 'officer') || (near && ['tow', 'dot'].includes(k)) || (near && k === 'medic' && near.injured) ? near : 'player';
  const u = dispatchUnit(svc, role, target, 2); if (!u) return;
  if (target !== 'player') target.req[k === 'traffic' || k === 'police' ? 'officer' : k] = true;
  toast(`📞 ${u.label} dispatched (${u.cs}), ETA ${Math.round(u.eta)} s`, 2);
}

// ---------------- paramedic job
const PATIENTS = [['Fall at home, possible broken hip', 0], ['Chest pain, trouble breathing', 1], ['Cyclist knocked down, head injury', 1], ['Severe allergic reaction', 1], ['Sprained ankle in the park', 0], ['Diabetic emergency', 1], ['Kitchen burn', 0]];
let med = null, medT = 6, hospital = null, patientMesh = null;
function setupHospital() {
  const B = city.bounds, cx = (B.minX + B.maxX) / 2, cz = (B.minZ + B.maxZ) / 2, R = (() => { let s = 4242; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();
  let best = null, bd = 1e9; for (let k = 0; k < 40; k++) { const s = city.curbSpot(R), d = Math.hypot(s.road.x - cx, s.road.z - cz); if (d < bd) { bd = d; best = s; } }
  if (!best) return;
  hospital = best; city.zones.hospital = { x: best.walk.x, z: best.walk.z, r: 1, kit: 'HOSP', color: '#d0453a' };
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 320; const x = cv.getContext('2d');
  x.fillStyle = '#f4f4f2'; x.fillRect(0, 0, 256, 320); x.fillStyle = '#d0302a'; x.fillRect(98, 30, 60, 170); x.fillRect(43, 85, 170, 60);
  x.fillStyle = '#1d3f8a'; x.font = 'bold 44px sans-serif'; x.textAlign = 'center'; x.fillText('HOSPITAL', 128, 262); x.font = 'bold 26px sans-serif'; x.fillText('EMERGENCY', 128, 300);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 4.2, 8), new THREE.MeshStandardMaterial({ color: 0x999999, metalness: 0.6, roughness: 0.4 })); pole.position.y = 2.1; g.add(pole);
  const sign = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.0, 0.12), [0, 0, 0, 0, 0, 0].map((_, i) => i === 4 || i === 5 ? new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.35 }) : new THREE.MeshStandardMaterial({ color: 0xdddddd })));
  sign.position.y = 4.6; g.add(sign);
  const bay = new THREE.Mesh(new THREE.PlaneGeometry(9, 6), new THREE.MeshStandardMaterial({ color: 0xd0453a, transparent: true, opacity: 0.35 })); bay.rotation.x = -Math.PI / 2; bay.position.set(0, 0.03, 0); 
  g.position.copy(best.walk); g.rotation.y = best.face; scene.add(g);
  bay.position.set(best.road.x, 0.03, best.road.z); bay.rotation.z = best.face; scene.add(bay);
}
function newPatient() {
  let s, tries = 0;
  do { s = city.curbSpot(rnd); tries++; } while (tries < 50 && (Math.hypot(s.road.x - pv.x, s.road.z - pv.z) < 140 || Math.hypot(s.road.x - pv.x, s.road.z - pv.z) > 650));
  const [kind, crit] = pick(PATIENTS), dist = Math.hypot(s.road.x - pv.x, s.road.z - pv.z) + Math.hypot(s.road.x - hospital.road.x, s.road.z - hospital.road.z);
  med = { s, kind, crit, stage: 'to', t: 0, cond: 100, drain: crit ? 100 / (dist / 9 + 70) : 0, comfort: 100, hits: pv.damage, hold: 0, prog: 0, dist };
  if (!patientMesh) { patientMesh = MODELS.kit.scene.getObjectByName('PROP_Person').clone(); scene.add(patientMesh); }
  patientMesh.position.set(s.walk.x, 0.3, s.walk.z); patientMesh.rotation.set(0, s.face, Math.PI / 2); patientMesh.visible = true;
  setMarker(s.road, 0xff3b30); gpsTarget = new THREE.Vector3(s.road.x, 0, s.road.z);
  rsay('Dispatch', `Medic 12, ${crit ? 'priority one' : 'priority three'}: ${kind.toLowerCase()} on ${pick(STREETS)}.`, { always: 1 });
  later(2.5, 'Medic 12', `Medic 12 copies, responding${crit ? ' code 3' : ''}.`, { me: 1, always: 1 });
  toast('🚑 ' + kind + (crit ? ' · CRITICAL' : ''), 2.6); audio.chime();
}
function updateMedic(dt) {
  if (duty !== 'medic') return;
  if (!hospital) { setupHospital(); if (!hospital) return; }
  if (!med) { medT -= dt; if (medT <= 0) newPatient(); return; }
  const m = med; m.t += dt;
  const tgt = m.stage === 'to' ? m.s.road : hospital.road, d = Math.hypot(tgt.x - pv.x, tgt.z - pv.z);
  m.cond = Math.max(0, m.cond - m.drain * dt * (m.stage === 'hosp' ? 0.45 : 1));
  if (m.stage === 'hosp') {
    if (Math.abs(pv.ax) > 6.5 || Math.abs(pv.ay) > 7.5) m.comfort = Math.max(0, m.comfort - dt * 25);
    if (pv.damage > m.hits + 0.02) { m.comfort = Math.max(0, m.comfort - 15); m.hits = pv.damage; toast('Careful! Your patient felt that.', 1.2); }
  }
  if (m.hold) {
    if (d < 22 && pv.speed < 1.5) { m.prog += dt / (m.stage === 'to' ? 7 : 3); toast(`${m.stage === 'to' ? 'Treating and loading the patient' : 'Handing over to the ER team'}… ${Math.round(Math.min(1, m.prog) * 100)}%`, 0.3); }
    else { m.hold = 0; m.prog = 0; }
    if (m.prog >= 1) {
      m.hold = 0; m.prog = 0;
      if (m.stage === 'to') {
        m.stage = 'hosp'; m.cond = Math.min(100, m.cond + 25); patientMesh.visible = false; setMarker(hospital.road, 0xff3b30); gpsTarget = new THREE.Vector3(hospital.road.x, 0, hospital.road.z);
        rsay('Medic 12', `Medic 12, patient on board, transporting ${m.crit ? 'code 3 ' : ''}to Meridian General.`, { me: 1, always: 1 }); later(2.5, 'Dispatch', 'Copy Medic 12, General has been notified.', { always: 1 });
      } else finishMedic();
    }
  }
}
function finishMedic() {
  const m = med; med = null; marker.visible = false; gpsTarget = null;
  const pay = Math.round((160 + m.dist * 0.45 + (m.crit ? 180 * m.cond / 100 : 60)) * (0.5 + m.comfort / 200) * careerPay('medic')); careerAdd('medic');
  if (!S.sandbox) save.money += pay; save.rep = Math.max(1, Math.min(5, save.rep + (m.comfort > 70 && m.cond > 30 ? 0.05 : -0.05))); persist(); audio.chime();
  rsay('Medic 12', 'Medic 12, patient handed over, back in service.', { me: 1, always: 1 });
  toast(`🏥 Patient delivered · condition ${Math.round(m.cond)}% · comfort ${Math.round(m.comfort)}% · Paid ${fmt(pay)}`, 3.4);
  medT = 12 + rnd() * 14;
}
function medicActLabel() {
  if (duty !== 'medic' || !med || med.hold || pv.speed > 1.5) return null;
  const tgt = med.stage === 'to' ? med.s.road : hospital.road;
  if (Math.hypot(tgt.x - pv.x, tgt.z - pv.z) > 22) return null;
  if (med.stage === 'to' && emerg === 0) return null;
  return med.stage === 'to' ? 'TREAT PATIENT' : 'HAND OVER';
}

// ---------------- task card (left), shared by police and paramedic work
let taskT = 0;
function renderTask(dt) {
  if ((taskT -= dt) > 0) return; taskT = 0.25;
  const el = $('taskHUD'); let h = '';
  if (work) h = workHTML();
  else if (['patrol', 'dot', 'courier', 'bus', 'school', 'sweep'].includes(duty)) h = `<b>${({ patrol: '👮 Patrol', dot: '🚧 Highway service', courier: '📦 Courier', bus: '🚌 Bus driver', school: '🎓 Driving school', sweep: '🧹 Street sweeper' })[duty]} · ${RANKS[rankOf(duty)][0]}</b><small>Waiting for the next job…${['patrol', 'dot'].includes(duty) ? ' 📻 (B) to talk' : ''}</small>`;
  else if (duty === 'police' && incident) {
    const I = incident;
    const shown = I.steps.map((k, i) => [k, i]).filter(([k, i]) => !(k === 'medic' && !I.injured) && i >= I.step - 1 && i <= I.step + 2);
    h = `<b>🚨 ${I.kind}</b><small>${I.street} · ${Math.round(Math.hypot(I.x - pv.x, I.z - pv.z))} m · ${jamCount()} cars queued · step ${I.step + 1}/${I.steps.length}</small><ol start="${shown.length ? shown[0][1] + 1 : 1}">` + shown.map(([k, i]) => {
      const st = STEP[k], cur = i === I.step, done = i < I.step;
      let extra = '';
      if (cur && st.radio) { const u = I.units.find(u => u.role === k && !u.done); extra = u ? (u.state === 'scene' ? ' · on scene' : ' · ETA ' + Math.ceil(u.eta) + ' s') : ' · use 📻'; }
      if (cur && (k === 'direct' || k === 'secure' || st.hold) && I.prog > 0) extra = ' · ' + Math.round(I.prog * 100) + '%';
      return `<li class="${done ? 'done' : cur ? 'cur' : ''}">${st.txt}${extra}</li>`;
    }).join('') + `</ol>` + (I.quote ? `<q>${I.quote}</q>` : '');
  } else if (duty === 'police') h = `<b>🚓 Traffic police · ${RANKS[rankOf('police')][0]}</b><small>Waiting for dispatch… use 📻 (B) to talk</small>`;
  else if (duty === 'medic') {
    if (!med) h = `<b>🚑 Paramedic on duty</b><small>Waiting for a call…</small>`;
    else {
      const m = med, bar = (v, c) => `<i class="bar"><i style="width:${v}%;background:${c}"></i></i>`;
      h = `<b>🚑 ${m.kind}</b><small>${m.stage === 'to' ? 'Drive to the patient, lights on, then TREAT' : 'Rush to Meridian General, then HAND OVER'} · ${Math.round(Math.hypot((m.stage === 'to' ? m.s.road : hospital.road).x - pv.x, (m.stage === 'to' ? m.s.road : hospital.road).z - pv.z))} m</small>`
        + (m.crit ? `<div class="lb">Condition ${Math.round(m.cond)}%</div>${bar(m.cond, m.cond > 50 ? '#3ddc84' : m.cond > 25 ? '#ffb21a' : '#ff3b30')}` : '')
        + (m.stage === 'hosp' ? `<div class="lb">Comfort ${Math.round(m.comfort)}%</div>${bar(m.comfort, '#4ea8ff')}` : '');
    }
  } else if (incident && incident.officer && Math.hypot(incident.x - pv.x, incident.z - pv.z) < 200) h = `<b>🚓 ${incident.officer.cs} working the scene</b><small>${STEP[curStep()].txt}</small>`;
  el.innerHTML = h; el.style.display = h ? '' : 'none';
  if (PR.hud.innerHTML && performance.now() - (PR.log[PR.log.length - 1] || { t: 0 }).t > 9000) renderRadio();
}
function updateIncidents(dt) {
  updateIncident(dt); updateUnits(dt); updateMedic(dt); chatter(dt); renderTask(dt);
  if (sirenOn) { const fx = Math.cos(pv.h), fz = -Math.sin(pv.h), reach = emerg === 2 ? 90 : 55; for (const a of traffic.cars) { if (incident && Math.hypot(a.x - incident.x, a.z - incident.z) < 80) continue; const rx = a.x - pv.x, rz = a.z - pv.z, ah = rx * fx + rz * fz; if (ah > -12 && ah < reach && Math.abs(rx * fz - rz * fx) < 9) a.yieldT = 2.5; } }
  if (phone.classList.contains('open') && (phoneT = (phoneT || 0) - dt) <= 0) { phoneT = 1; renderPhone(); }
}
let phoneT = 0;
async function setDuty(m) {
  const tc = TRAFFIC_FLEET.includes(save.trafficCar) ? save.trafficCar : 'vigil';
  const CARFOR = { police: tc, flow: tc, patrol: 'sentinel', medic: 'medic', dot: 'warden', bus: 'transit', school: 'wren', sweep: 'sweep' }, want = CARFOR[m] || null;
  if ((want || m === 'courier') && city.track) { toast('No work on the race track', 1.2); return; }
  if (m === 'flow' && !city.grid) { toast('Traffic police 2 works in Meridian City (choose it in Maps)', 2); return; }
  if (foot) toggleFoot();
  if (flowPost) endFlowPost();
  if (m === 'flow' && incident) resolveIncident(false);
  if (duty && duty !== m) {   // going off the previous shift
    if (duty === 'medic' && med) { med = null; patientMesh && (patientMesh.visible = false); marker.visible = false; gpsTarget = null; }
    if (work) endWork(false, 'Shift ended'); if (trail) { const t = detachTrailer(); if (t.kind === 'box') scene.remove(t.root); }
    duty = null; setEmerg(0);
    if (!want && dutyPrev) { await ensureModel(dutyPrev); spawnPlayer(dutyPrev); dutyPrev = null; }
  }
  taxiOn = false; job = null; offer = null; marker.visible = false;
  if (want) {
    if (save.current !== want) { if (!dutyPrev) dutyPrev = save.current; toast('Collecting your ' + CARS[want].cls.toLowerCase() + '…', 1); await ensureModel(want); spawnPlayer(want); }
    duty = m; workT = 6;
    if (m === 'flow') { duty = 'police'; if (!spawnFlowPost()) { toast('No crossroads free right now, try again', 1.6); duty = null; } return; }
    if (m === 'police') { incT = Math.min(incT, 6); toast('🚓 Traffic police: crashes and jams. Get out (🚪) to work the scene. Radio 📻 (B).', 3); rsay('Traffic 12', 'Traffic 12, 10-8, starting shift.', { me: 1, always: 1 }); later(2.5, 'Dispatch', 'Copy Traffic 12, good morning.', { always: 1 }); }
    else if (m === 'patrol') { toast('👮 Patrol police: speeders, stolen cars and calls. Lights (L) to pull people over.', 3); rsay('Meridian 12', 'Meridian 12, 10-8, on patrol.', { me: 1, always: 1 }); later(2.5, 'Dispatch', 'Copy Meridian 12.', { always: 1 }); }
    else if (m === 'dot') { toast('🚧 Highway service: beacons on (LIGHTS) at every job, then get out and work.', 3); rsay('Highway 12', 'Highway 12, in service.', { me: 1, always: 1 }); }
    else if (m === 'sweep') { workT = 3; toast('🧹 Street sweeper: drive the brushes over the litter below 25 km/h. Beacons on (LIGHTS).', 3.2); }
    else if (m === 'bus') { workT = 3; toast('🚌 Bus driver: stop at every stop, open the doors, keep it smooth and on time.', 3); }
    else if (m === 'school') { if (!city.grid) { toast('The driving school is in Meridian City (choose it in Maps)', 2); duty = null; return; } workT = 3; toast('🎓 Driving school: follow the instructor, signal (◀ ▶) before turns, obey limits and lights.', 3.2); }
    else { medT = 6; toast('🚑 On duty: paramedic. Treat patients and get them to Meridian General.', 2.8); rsay('Medic 12', 'Medic 12, in service.', { me: 1, always: 1 }); }
  } else if (m === 'courier') { duty = 'courier'; workT = 3; toast('📦 Courier shift: pick-ups and deliveries' + (['haul', 'ridge', 'atlas', 'tallis', 'warden', 'vigil'].includes(save.current) ? ', trailer freight too' : ''), 2.4); }
  else if (m === 'taxi') { if (city.track) { toast('No taxi work on the race track', 1.2); return; } taxiOn = true; toast('Taxi shift started', 1); }
  else toast('Free roam', 1);
}
// ------------------------------------------------------------------ lap timer (tracks)
const lap = { t0: 0, n: 0, last: 0, prevA: null, started: false };
function updateLaps(dt) {
  const el = $('lapHUD'); if (!city.track || !city.startLine) { el.style.display = 'none'; return; }
  if (city.g && city.g.straight) { speedHUD(el); return; }
  const L = city.startLine, dx = pv.x - L.x, dz = pv.z - L.z, a = dx * L.fx + dz * L.fz, lat = Math.abs(-dx * L.fz + dz * L.fx);
  const now = performance.now() / 1000;
  if (lap.prevA !== null && lap.prevA < 0 && a >= 0 && lat < L.hw) {
    if (lap.started) { lap.last = now - lap.t0; lap.n++; save.best ||= {}; const k = save.map; if (!save.best[k] || lap.last < save.best[k]) { save.best[k] = lap.last; persist(); toast('🏁 New best lap ' + fmtLap(lap.last), 2.4); audio.chime(); } else toast('Lap ' + fmtLap(lap.last), 1.6); }
    lap.started = true; lap.t0 = now;
  }
  lap.prevA = a;
  const best = save.best && save.best[save.map];
  el.style.display = 'block'; el.innerHTML = `<b>${lap.started ? fmtLap(now - lap.t0) : 'Cross the line'}</b><span>Lap ${lap.n + (lap.started ? 1 : 0)} · Last ${lap.last ? fmtLap(lap.last) : '–'} · Best ${best ? fmtLap(best) : '–'}</span>`;
}
// top-speed strip: live top speed, best per car, 0-100 and 0-200 times
const TS = { top: 0, t0: null, t100: null, t200: null, shown: 0 };
function speedHUD(el) {
  const kmh = pv.speed * 3.6, now = performance.now() / 1000, id = save.current;
  save.vmax ||= {}; const best = save.vmax[id] || 0;
  if (kmh < 1 && pv.throttle < 0.1) { TS.t0 = null; TS.t100 = TS.t200 = null; TS.top = 0; }
  else if (TS.t0 === null && pv.throttle > 0.3 && kmh < 3) TS.t0 = now;
  if (TS.t0 !== null) { if (TS.t100 === null && kmh >= 100) { TS.t100 = now - TS.t0; toast('0–100 km/h: ' + TS.t100.toFixed(2) + ' s', 1.6); } if (TS.t200 === null && kmh >= 200) { TS.t200 = now - TS.t0; toast('0–200 km/h: ' + TS.t200.toFixed(2) + ' s', 1.6); } }
  TS.top = Math.max(TS.top, kmh);
  if (TS.top > best + 0.5 && pv.throttle < 0.5 && TS.top > 60 && now - TS.shown > 3) { save.vmax[id] = Math.round(TS.top); persist(); TS.shown = now; toast(`🏁 New top speed for the ${CARS[id].name}: ${Math.round(TS.top)} km/h`, 2.4); audio.chime(); }
  const u = S.units === 'mph' ? 0.621 : 1, un = S.units === 'mph' ? 'mph' : 'km/h';
  el.style.display = 'block'; el.innerHTML = `<b>${Math.round(kmh * u)} ${un}</b><span>Top ${Math.round(TS.top * u)} · Best ${Math.round(Math.max(best, 0) * u)} ${un} · 0–100 ${TS.t100 ? TS.t100.toFixed(2) + ' s' : '–'} · 0–200 ${TS.t200 ? TS.t200.toFixed(2) + ' s' : '–'}</span>`;
}
const fmtLap = t => Math.floor(t / 60) + ':' + (t % 60).toFixed(2).padStart(5, '0');

let cabinOn = false;
const splash = makeSplashes();
function updateBeacons() {
  const ud = player.userData, f = (performance.now() % 300) < 150, ph = (performance.now() % 700) < 350;
  (ud.mats['M_Light_BarR'] || []).forEach(m => { m.emissiveIntensity = sirenOn && f ? 8 : 0.2; });
  (ud.mats['M_Light_BarB'] || []).forEach(m => { m.emissiveIntensity = sirenOn && !f ? 8 : 0.2; });
  (ud.mats['M_Light_BarA'] || []).forEach(m => { m.emissiveIntensity = sirenOn && ph ? 8 : 0.2; });
  (ud.mats['M_Button_Hazard'] || []).forEach(m => { m.emissiveIntensity = blink === 2 && blinkOn ? 4 : 0.3; });
}


// ================================================================== v6: surfaces, on foot, traffic control, patrol, DOT, courier, cameras, career
const buzz = ms => { if (S.vibe !== false && navigator.vibrate) { try { navigator.vibrate(ms); } catch (e) { /* not allowed */ } } };
const flashEl = document.createElement('div'); flashEl.id = 'flash'; document.body.appendChild(flashEl);
function camFlash() { flashEl.style.transition = 'none'; flashEl.style.opacity = 0.85; requestAnimationFrame(() => { flashEl.style.transition = 'opacity .6s'; flashEl.style.opacity = 0; }); }

// ---------------- road surfaces, puddles, vibration
let surfName = 'road', surfT = 0, rumbleT = 0, absT = 0;
function roadInfoAt(x, z) {
  if (city.grid) {
    const on = city.groundY(x, z) === 0 && x > -12 && z > -12 && x < N * P + 12 && z < N * P + 12;
    return { on, shoulder: on, limit: 50, hw: false };
  }
  const r = city.roadInfo(x, z); if (!r) return { on: false, shoulder: false, limit: 50 };
  return { on: r.d < r.hwid + 0.3, shoulder: r.d < r.hwid + 2.6, limit: city.track ? 0 : r.hw ? 100 : 50, hw: r.hw };
}
const pudMat = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.04, metalness: 0.7, transparent: true, opacity: 0, depthWrite: false });
const puddles = []; for (let k = 0; k < 18; k++) { const m = new THREE.Mesh(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), pudMat); m.visible = false; m.renderOrder = 1; scene.add(m); puddles.push(m); }
let pudT = 0;
const hash2 = (i, j) => { let h = (i * 374761393 + j * 668265263) >>> 0; h = (h ^ (h >>> 13)) * 1274126177 >>> 0; return (h ^ (h >>> 16)) / 4294967296; };
function placePuddles() {
  let n = 0; const ci = Math.floor(pv.x / 11), cj = Math.floor(pv.z / 11);
  for (let i = -10; i <= 10 && n < puddles.length; i++) for (let j = -10; j <= 10 && n < puddles.length; j++) {
    const a = ci + i, b = cj + j; if (hash2(a, b) > 0.035) continue;
    const x = a * 11 + 5.5 + (hash2(b, a) - 0.5) * 6, z = b * 11 + 5.5 + (hash2(a + 7, b) - 0.5) * 6;
    if (!roadInfoAt(x, z).on) continue;
    const m = puddles[n++], r = 1.1 + hash2(a + 3, b + 9) * 1.4; m.position.set(x, 0.035, z); m.scale.set(r, 1, r * (0.6 + hash2(a, b + 5) * 0.6)); m.rotation.y = hash2(b, a + 1) * 3; m.userData.r = r; m.visible = true;
  }
  for (; n < puddles.length; n++) puddles[n].visible = false;
}
let limitNow = 50;
function updateSurface(dt) {
  surfT -= dt;
  if (surfT <= 0) { surfT = 0.12; const ri = roadInfoAt(pv.x, pv.z); surfName = ri.on ? 'road' : ri.shoulder ? 'gravel' : 'grass'; limitNow = ri.limit; }
  pudT -= dt; if (pudT <= 0) { pudT = 1; if (wet > 0.3) placePuddles(); }
  pudMat.opacity = clamp((wet - 0.3) * 1.6, 0, 0.85); puddles.forEach(m => { if (wet < 0.3) m.visible = false; });
  let pud = false;
  if (wet > 0.35 && surfName === 'road') for (const m of puddles) if (m.visible && Math.hypot(m.position.x - pv.x, m.position.z - pv.z) < m.userData.r + 0.4) pud = true;
  const t = surfName === 'road' ? [1, 0] : surfName === 'gravel' ? [0.74, 0.014] : [0.58, 0.04];
  const aqua = pud && pv.speed > 17;
  pv.surf = t[0] * (aqua ? 0.45 : 1); pv.surfRoll = t[1] + (pud ? 0.015 : 0);
  if (aqua && !pv.aqua) { pv.aqua = 1; pv.r += (Math.random() - 0.5) * 0.3; toast('Aquaplaning!', 0.7); buzz(140); } else if (!pud) pv.aqua = 0;
  audio.env.off = !foot && surfName !== 'road' ? (surfName === 'gravel' ? 1 : 0.6) : 0; audio.env.wet = wet; audio.env.cabin = camMode === 2 && !foot;
  if (foot || paused) return;
  if (surfName !== 'road' && pv.speed > 3 && (rumbleT -= dt) <= 0) { rumbleT = 0.22; buzz(surfName === 'grass' ? 20 : 35); }
  if (pv.absA > 0.5 && pv.brake > 0.3 && (absT -= dt) <= 0) { absT = 0.11; buzz(25); audio.burst(140, 0.06, 0.12, 'lowpass'); }
  if (pv.engT > 112 && (pv.hotT = (pv.hotT || 0) - dt) <= 0) { pv.hotT = 8; toast('🌡 Engine overheating! Limp mode. Get it repaired.', 2.2); }
}

// ---------------- career ranks
const RANKS = [['Rookie', 0], ['Regular', 5], ['Senior', 15], ['Expert', 30], ['Legend', 60]];
save.career ||= {};
const rankOf = k => { const n = save.career[k] || 0; let r = 0; RANKS.forEach(([, t], i) => { if (n >= t) r = i; }); return r; };
const careerPay = k => 1 + rankOf(k) * 0.1;
function careerAdd(k) {
  const before = rankOf(k); save.career[k] = (save.career[k] || 0) + 1; const after = rankOf(k);
  if (after > before) setTimeout(() => { toast(`⭐ Promoted: ${RANKS[after][0]} ${({ taxi: 'driver', police: 'traffic officer', patrol: 'patrol officer', medic: 'paramedic', dot: 'highway worker', courier: 'courier', bus: 'bus driver', school: 'learner', sweep: 'sweeper' })[k] || ''} · +${after * 10}% pay`, 3.2); audio.chime(); }, 3500);
  persist();
}
const pay = (k, amt) => { amt = Math.round(amt * careerPay(k)); if (!S.sandbox) save.money += amt; save.earned = (save.earned || 0) + amt; careerAdd(k); persist(); return amt; };

// ---------------- on foot: a simple jointed figure with a walk cycle
function makeFigure(top, vest) {
  const g = new THREE.Group(), M = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 });
  const skin = M(0xc99a78), pants = M(0x1d2330), shoe = M(0x111111), shirt = M(top);
  const limb = (r, h, m) => { const p = new THREE.Group(), me = new THREE.Mesh(new THREE.CapsuleGeometry(r, h, 4, 8), m); me.position.y = -h / 2 - r * 0.6; p.add(me); return p; };
  const legL = limb(0.085, 0.72, pants), legR = limb(0.085, 0.72, pants); legL.position.set(0, 0.95, 0.11); legR.position.set(0, 0.95, -0.11);
  [legL, legR].forEach(l => { const f = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.11), shoe); f.position.set(0.05, -0.92, 0); l.add(f); });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.42, 4, 10), shirt); torso.position.y = 1.27; torso.scale.set(0.75, 1, 1.1);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 10), skin); head.position.y = 1.72;
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), M(0x2a1c12)); hair.position.y = 1.735; hair.rotation.z = 0.25;
  const armL = limb(0.06, 0.56, shirt), armR = limb(0.06, 0.56, shirt); armL.position.set(0, 1.53, 0.26); armR.position.set(0, 1.53, -0.26);
  [armL, armR].forEach(a => { const h = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), skin); h.position.y = -0.74; a.add(h); });
  g.add(legL, legR, torso, head, hair, armL, armR);
  if (vest) { const v = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.3, 4, 10), new THREE.MeshStandardMaterial({ color: vest, roughness: 0.6, emissive: vest, emissiveIntensity: 0.12 })); v.position.y = 1.3; v.scale.set(0.8, 1, 1.15); g.add(v); }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  g.userData = { legL, legR, armL, armR };
  return g;
}
function animFigure(g, ph, amp, wave) {
  const u = g.userData, s = Math.sin(ph) * amp;
  u.legL.rotation.z = s; u.legR.rotation.z = -s; u.armL.rotation.z = -s * 0.8; u.armR.rotation.z = s * 0.8;
  if (wave) { u.armR.rotation.x = -2.6 + Math.sin(performance.now() / 160) * 0.4; u.armR.rotation.z = 0; } else u.armR.rotation.x = 0;
}
const UNIFORM = { police: [0x1f2a44, 0xd8f000], patrol: [0x1a2236, null], dot: [0x3a3f46, 0xff7a00], medic: [0x2a5a3a, 0xd8f000], courier: [0x7a2e20, null], bus: [0x1452a0, null], school: [0x34506e, null], sweep: [0x3a3f46, 0xff7a00] };
let foot = null;   // { g, x, z, h, ph, v }
function nearCarDoor() { const g = pv.geo, rx = Math.sin(pv.h), rz = Math.cos(pv.h); return { x: pv.x - rx * (g.halfW + 0.75), z: pv.z - rz * (g.halfW + 0.75) }; }
function toggleFoot() {
  if (overlay) return;
  if (!foot) {
    if (drone) { toast('Bring the drone home first (RETURN)', 1.4); return; }
    if (pv.speed > 1.2) { toast('Stop the car first', 1); return; }
    if (trail && trail.kind === 'tow') { /* towed car stays hooked */ }
    const [top, vest] = UNIFORM[duty || (taxiOn ? 'courier' : '')] || [0x34506e, null];
    const d = nearCarDoor(), g = makeFigure(top, vest); scene.add(g);
    foot = { g, x: d.x, z: d.z, h: pv.h + Math.PI / 2, ph: 0, v: 0, runT: 0 }; foot.cy = foot.h;
    pv.vx = pv.vz = 0; pv.r = 0; cruise = 0; audio.click(); audio.burst(180, 0.25, 0.25, 'lowpass');
    toast('On foot · GAS walks, wheel turns, 🚪 gets back in', 2);
  } else {
    if (Math.hypot(foot.x - pv.x, foot.z - pv.z) > 4.2) { toast('Walk back to your car to get in', 1.2); return; }
    scene.remove(foot.g); foot = null; audio.burst(180, 0.25, 0.25, 'lowpass'); camSnap = true;
  }
  updateDoorBtn();
}
function updateDoorBtn() { updateFootControls(); const b = ctl('door'); if (b) { b.textContent = foot ? '🚗 IN' : '🚪 OUT'; b.classList.toggle('on', !!foot); } const cl = document.getElementById('cluster'); if (cl) cl.style.visibility = foot ? 'hidden' : ''; ctl('gas').textContent = foot ? 'WALK' : 'GAS'; ctl('brake').textContent = foot ? 'BACK' : 'BRAKE'; }
function footInput(dt) {
  const k = input.keys;
  const turn = clamp((k.ArrowLeft || k.KeyA ? 1 : 0) - (k.ArrowRight || k.KeyD ? 1 : 0) + (input.btnSteer || 0) + (input.touchSteer || 0) * 1.4, -1.5, 1.5);
  const fwd = Math.max(input.gasT, k.ArrowUp || k.KeyW ? 1 : 0) - Math.max(input.brakeT, k.ArrowDown || k.KeyS ? 1 : 0) * 0.6;
  foot.runT = fwd > 0.5 ? foot.runT + dt : 0;
  const vmax = fwd > 0 ? (foot.runT > 1.2 || k.ShiftLeft ? 4.2 : 1.9) : 1.1;
  foot.v += (fwd * vmax - foot.v) * Math.min(1, dt * 6);
  foot.h += turn * 2.6 * dt;
  const jm = Math.hypot(joy.x, joy.y);
  if (jm > 0.12) {   // joystick: push where you want to walk, relative to the camera
    const cy = foot.cy ?? foot.h, mx = Math.cos(cy) * joy.y + Math.sin(cy) * joy.x, mz = -Math.sin(cy) * joy.y + Math.cos(cy) * joy.x;
    const th = Math.atan2(-mz, mx); foot.h += clamp(wrapA(th - foot.h), -9 * dt, 9 * dt);
    foot.jogT = jm > 0.88 ? (foot.jogT || 0) + dt : 0;
    foot.v += ((foot.jogT > 0.5 ? 4.2 : 1.9 * Math.min(1, jm / 0.85)) - foot.v) * Math.min(1, dt * 6);
  }
  if (turn) foot.cy = (foot.cy ?? foot.h) + turn * 2.6 * dt;   // keyboard turning carries the view
  if (foot.tower) { foot.v = 0; foot.cy = (foot.tcy ??= foot.cy) + 0; foot.tcy += (joy.x * 1.6 - turn * 1.2) * dt; foot.cy = foot.tcy; foot.x = foot.tower.x; foot.z = foot.tower.z; }
  pv.throttle = 0; pv.brake = 1; pv.hand = 1; pv.steer *= 0.9;
}
function footBlocked(x, z) {
  const r = 0.32;
  const nb = (foot && foot.nb) || city.boxes, nc = (foot && foot.nc) || city.circles;
  for (const b of nb) if (x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r) return true;
  for (const o of city.obbs) { const dx = x - o.x, dz = z - o.z; if (Math.abs(dx) > o.hx + o.hz + 1 || Math.abs(dz) > o.hx + o.hz + 1) continue; const c = Math.cos(o.rot), s = Math.sin(o.rot), lx = dx * c - dz * s, lz = dx * s + dz * c; if (Math.abs(lx) < o.hx + r && Math.abs(lz) < o.hz + r) return true; }
  for (const c of nc) if (Math.hypot(x - c.x, z - c.z) < c.r + r) return true;
  const carHit = (cx, cz, h, g) => circlesOf(cx, cz, h, g).some(([px, pz]) => Math.hypot(x - px, z - pz) < g.halfW * 0.95 + r);
  if (carHit(pv.x, pv.z, pv.h, pv.geo)) return true;
  if (!nearManagedJunction(x, z)) for (const a of traffic.cars) if (!a.asleep && Math.abs(a.x - x) < 6 && Math.abs(a.z - z) < 6 && carHit(a.x, a.z, a.h, a.v.geo)) return true;
  for (const u of responders) if (u.ai && Math.abs(u.x - x) < 6 && Math.abs(u.z - z) < 6 && carHit(u.x, u.z, u.h, u.ai.geo)) return true;
  return false;
}
function updateFoot(dt) {
  const f = foot, fx = Math.cos(f.h), fz = -Math.sin(f.h);
  if ((f.ncT = (f.ncT || 0) - dt) <= 0 || Math.hypot(f.x - f.ncX, f.z - f.ncZ) > 15) {   // only test colliders near you (was all ~1300 every check)
    f.ncT = 0.6; f.ncX = f.x; f.ncZ = f.z;
    f.nc = city.circles.filter(c => Math.abs(c.x - f.x) < 40 && Math.abs(c.z - f.z) < 40);
    f.nb = city.boxes.filter(b => b.maxX > f.x - 40 && b.minX < f.x + 40 && b.maxZ > f.z - 40 && b.minZ < f.z + 40);
  }
  const nx = f.x + fx * f.v * dt, nz = f.z + fz * f.v * dt;
  if (!footBlocked(nx, nz)) { f.x = nx; f.z = nz; } else if (!footBlocked(nx, f.z)) f.x = nx; else if (!footBlocked(f.x, nz)) f.z = nz; else f.v *= 0.5;
  f.ph += Math.abs(f.v) * dt * 4.2;
  const wave = flowPanelOn();
  f.g.position.set(f.x, f.tower ? TOWER_H + 0.12 : city.groundY(f.x, f.z) + Math.abs(Math.sin(f.ph)) * 0.03 * Math.min(1, Math.abs(f.v)), f.z); f.g.rotation.y = f.tower ? f.cy : f.h;
  animFigure(f.g, f.ph, Math.min(0.65, Math.abs(f.v) * 0.24), wave);
  // traffic hitting a pedestrian
  if (!f.tower && !footInJunction()) for (const a of traffic.cars) if (!a.asleep && a.speed > 4 && Math.hypot(a.x - f.x, a.z - f.z) < 1.5) {
    a.wait = 3; a.speed = 0; toast('💥 Hit by a car! Hospital bill $250', 2.4); shake = 0.5; buzz(300);
    if (!S.sandbox) save.money = Math.max(0, save.money - 250); const d = nearCarDoor(); f.x = d.x; f.z = d.z; break;
  }
}
const camWall = (x, z) => ((foot && foot.nb) || city.boxes).some(b => x > b.minX - 0.3 && x < b.maxX + 0.3 && z > b.minZ - 0.3 && z < b.maxZ + 0.3);
function footCamera(dt) {
  const f = foot, yaw = (f.cy ?? f.h) + look.yaw;
  if (look.id === null && look.yaw) { if (f.tower) f.tcy = (f.tcy ?? f.cy) + look.yaw; else f.cy = (f.cy ?? f.h) + look.yaw; look.yaw = 0; }   // free camera: keep the view where you left it
  let pos, tgt;
  if (f.tower) { const C = f.tower.c, a = yaw, D = camMode === 1 ? 24 : 17; pos = new THREE.Vector3(C.x - Math.cos(a) * D, TOWER_H + (camMode === 1 ? 12 : 8) + look.pitch * 6, C.z + Math.sin(a) * D); tgt = new THREE.Vector3(C.x + Math.cos(a) * 3, 0, C.z - Math.sin(a) * 3); }
  else if (camMode === 2) { pos = new THREE.Vector3(f.x, 1.62, f.z); tgt = pos.clone().add(new THREE.Vector3(Math.cos(yaw), -0.05 - look.pitch * 0.6, -Math.sin(yaw))); }
  else {
    let d = camMode === 1 ? 7 : 4.6, up = 0;
    for (let t = 0.6; t <= d; t += 0.5) if (camWall(f.x - Math.cos(yaw) * t, f.z + Math.sin(yaw) * t)) { d = Math.max(1.1, t - 0.4); up = 0.9; break; }
    f.camD = (f.camD || d) + (d - (f.camD || d)) * Math.min(1, dt * 8); d = f.camD;
    pos = new THREE.Vector3(f.x - Math.cos(yaw) * d, 2.5 + up + look.pitch * 2.4 + (camMode === 1 ? 1.4 : 0), f.z + Math.sin(yaw) * d);
    tgt = new THREE.Vector3(f.x + Math.cos(yaw) * 0.8, 1.15, f.z - Math.sin(yaw) * 0.8);
  }
  const k = camSnap ? 1 : 1 - Math.exp(-dt * 9); camSnap = false;
  camPos.lerp(pos, k); camLook.lerp(tgt, k); camera.position.copy(camPos); camera.lookAt(camLook);
  camera.fov += (62 - camera.fov) * Math.min(1, dt * 4); camera.updateProjectionMatrix();
  foot.g.visible = camMode !== 2;
}
const footDist = (x, z) => foot ? Math.hypot(foot.x - x, foot.z - z) : 1e9;

// ---------------- traffic control at a scene: choose which side stops and which side goes
const flowEl = document.createElement('div'); flowEl.id = 'flow'; document.body.appendChild(flowEl);
flowEl.addEventListener('pointerdown', e => { e.stopPropagation(); const b = e.target.closest('button'); if (b && incident && incident.junc && b.dataset.side && b.dataset.side.startsWith('j:')) { const J = incident.junc, k = b.dataset.side.slice(2); if (k === 'stop') J.go.clear(); else if (k === 'next') { const q = incident.jq || {}, cur = [...J.go][0]; let best = null, bq = -1; for (const d of J.ap) { const dk = jKey(d); if (dk === cur && J.ap.length > 1) continue; if ((q[dk] || 0) > bq) { bq = q[dk] || 0; best = dk; } } J.go.clear(); if (best) J.go.add(best); } else if (J.go.has(k) && J.go.size === 1) J.go.clear(); else { J.go.clear(); J.go.add(k); } audio.burst(3200, 0.12, 0.25, 'highpass'); renderFlow(true); return; } if (!b || !incident || !incident.flow) return; const s = b.dataset.side; incident.flow[s] = incident.flow[s] === 'go' ? 'stop' : 'go'; audio.burst(3200, 0.12, 0.25, 'highpass'); renderFlow(true); });
const _povV = new THREE.Vector3();
// angle of a world point as seen from the player's view (0 = straight ahead, + = to the right)
function povAngle(x, z, ox, oz) {   // direction of (x,z) from the scene centre (ox,oz), measured against where the camera looks
  camera.getWorldDirection(_povV); const px = ox ?? camera.position.x, pz = oz ?? camera.position.z, yaw = Math.atan2(-_povV.z, _povV.x);
  const sx = x - px, sz = z - pz; return Math.atan2(sx * Math.sin(yaw) + sz * Math.cos(yaw), sx * Math.cos(yaw) - sz * Math.sin(yaw));
}
const povWord = a => Math.abs(a) < Math.PI / 4 ? '⬆ Ahead' : Math.abs(a) > Math.PI * 3 / 4 ? '⬇ Behind' : a > 0 ? '➡ Right' : '⬅ Left';
function flowPanelOn() { const I = incident; return !!(I && duty === 'police' && (curStep() === 'direct' || curStep() === 'junction') && ((foot && footDist(I.x, I.z) < 45) || droneNear(I, 70))); }
let flowT = 0;
function renderFlow(force) {
  const on = flowPanelOn(); flowEl.style.display = on ? (incident.junc ? 'grid' : 'flex') : 'none'; if (!on) { flowEl.classList.remove('j'); return; }
  if (!force && (flowT -= 0.016) > 0) return; flowT = 0.2;
  flowEl.classList.toggle('j', !!incident.junc); if (incident.junc) flowEl.style.display = 'grid';
  if (incident.junc) { flowEl.innerHTML = junctionPanelHTML(incident); return; }
  const I = incident, F = I.flow, need = I.backup ? 5 : 7;
  const fx = Math.cos(I.h), fz = -Math.sin(I.h);
  const aW = povAngle(I.x - fx * 40, I.z - fz * 40, I.x, I.z), aA = povAngle(I.x + fx * 40, I.z + fz * 40, I.x, I.z);
  const btn = (s, name, q, a) => `<button data-side="${s}" class="${F[s]}"><small>${povWord(a)} · ${name}</small><b>${F[s] === 'go' ? '🟢 GO' : '✋ STOP'}</b><small>${q} waiting</small></button>`;
  const bw = btn('with', 'blocked lane', I.qWith || 0, aW), ba = btn('against', 'oncoming', I.qAg || 0, aA);
  flowEl.innerHTML = (aW <= aA ? bw : ba)
    + `<div class="mid"><b>${I.passed || 0}/${need}</b> through<br><b>${I.agPassed || 0}/3</b> oncoming<br><small>Never let both sides go</small></div>`
    + (aW <= aA ? ba : bw);
}
const sideOf = (a, I) => Math.cos(a.h - I.h) > 0 ? 'with' : 'against';
function updateFlow(dt) {
  for (const a of traffic.cars) { a.holdAt = null; a.dodge = 0; a.vcap = null; if (a.ghost > 0) a.ghost -= dt; }
  applyRoadworks(dt);
  const I = incident; if (!I) return;
  if (I.junc) { updateJunction(I, dt); return; }
  const F = I.flow, fx = Math.cos(I.h), fz = -Math.sin(I.h), rx = Math.sin(I.h), rz = Math.cos(I.h);
  const W = [], A = [];
  for (const a of traffic.cars) {
    if (a.stalled || a.towedBy || a.asleep || a === I.ai || a === I.ai2) continue;
    const dx = a.x - I.x, dz = a.z - I.z; if (dx * dx + dz * dz > 150 * 150) continue;
    if (Math.abs(dx * rx + dz * rz) > 11) continue;                        // another street
    const along = dx * fx + dz * fz;
    if (sideOf(a, I) === 'with') { const al = -along; if (al > -40 && al < 120) W.push([a, al]); }
    else { const al = along; if (al > -40 && al < 120) A.push([a, al]); }
  }
  // who is inside the single-lane section right now (they always get to finish)
  const wIn = W.some(([a, al]) => (a.dodgeC || 0) > 1 && al < 34 && al > -24), aIn = A.some(([a, al]) => a.phase === 'road' && al < 36 && al > -30 && a.speed > 0.5);
  let qW = 0, qA = 0;
  for (const [a, al] of W) {
    if (!I.closed && !F) continue;
    const go = F && F.with === 'go', mid = (a.dodgeC || 0) > 1 && al < 34;
    if (mid || (go && !(aIn && al > 34))) {
      if (al < 46 && al > -24) { if (Math.abs(a.off - I.ai.off) < 1) a.dodge = a.off + 1.75; if (al > 0) a.flowSeen = true; }   // only the blocked lane swings out
      else if (al >= 46 && go) { /* rolling up to the cones */ }
      if (go && aIn && al > 34 && al < 50) a.holdAt = Math.max(0, al - 36);
      if (a.flowSeen && al < -7) { a.flowSeen = false; I.passed = (I.passed || 0) + 1; }
    } else if (al > 8) { a.holdAt = Math.max(0, al - 36); if (a.speed < 0.5) qW++; }
  }
  for (const [a, al] of A) {
    if (!F) continue;
    const stop = F.against === 'stop';
    if ((stop || wIn) && al > 30 && a.phase === 'road') { a.holdAt = Math.max(0, al - 34); if (a.speed < 0.5) qA++; }
    if (al > 0) a.flowSeenA = true; if (a.flowSeenA && al < -12) { a.flowSeenA = false; I.agPassed = (I.agPassed || 0) + 1; }
  }
  I.qWith = qW; I.qAg = qA;
  if (F && F.with === 'go' && F.against === 'go' && wIn && aIn && (I.nearT = (I.nearT || 0) - dt) <= 0) {
    I.nearT = 6; I.pen += 1; audio.distantHorn(); setTimeout(() => audio.distantHorn(), 300);
    W.forEach(([a]) => { if ((a.dodgeC || 0) > 1) a.ghost = 5; });         // squeeze past each other
    toast('⚠ Near miss! Stop one side before you let the other go.', 2.2);
  }
  if (F && I.player && qA > 3 && F.against === 'stop' && (I.honkT = (I.honkT || 0) - dt) <= 0) { I.honkT = 9; audio.distantHorn(); if ((I.angry = (I.angry || 0) + 1) % 3 === 0) toast('Oncoming drivers are getting impatient', 1.6); }
  if (F && I.player && qW > 4 && F.with === 'stop' && (I.honkW = (I.honkW || 0) - dt) <= 0) { I.honkW = 11; audio.distantHorn(); }
}
// bring traffic to the scene so there is a real queue to manage (cars are taken from far away)
function feedScene(I, nWith, nAg) {
  if (!traffic.spawnNear || !I.ai) return;
  const pool = traffic.cars.filter(a => !a.asleep && !a.stalled && !a.rogue && !a.pulled && !a.towedBy && !(work && work.a === a) && Math.hypot(a.x - pv.x, a.z - pv.z) > 160 && Math.hypot(a.x - I.x, a.z - I.z) > 160);
  // fill BOTH lanes on each side, packed close, starting behind whatever is already queued
  const other = I.ai.off > 3 ? 1.75 : 5.25, wb = 44 + Math.ceil((I.qWith || 0) / 2) * 8.5, ab = 40 + Math.ceil((I.qAg || 0) / 2) * 9;
  for (let k = 0; k < nWith && pool.length; k++) traffic.spawnNear(pool[pool.length - 1], I.ai, wb + Math.floor(k / 2) * 8.5, false, k % 2 ? other : I.ai.off) && pool.pop();
  for (let k = 0; k < nAg && pool.length; k++) traffic.spawnNear(pool[pool.length - 1], I.ai, ab + Math.floor(k / 2) * 9, true, k % 2 ? 5.25 : 1.75) && pool.pop();
}
function directDone(I) { return (I.passed || 0) >= (I.backup ? 5 : 7) && (I.agPassed || 0) >= 3; }

// ---------------- roadworks (static sites; DOT can create them)
const roadworks = [];
function addRoadworks(at, h, n = 5, t = 0) {
  const src = MODELS.props && MODELS.props.scene.getObjectByName('PROP_Cone'), objs = [];
  const fx = Math.cos(h), fz = -Math.sin(h), rx = Math.sin(h), rz = Math.cos(h);
  for (let k = 0; k < n; k++) { const c = src ? src.clone() : new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.6, 8), new THREE.MeshStandardMaterial({ color: 0xff6a00 })); c.position.set(at.x + fx * (k * 4 - 8) + rx * (k === 0 || k === n - 1 ? 0.6 : 0.2), 0, at.z + fz * (k * 4 - 8) + rz * 0.2); scene.add(c); objs.push(c); }
  const site = { x: at.x, z: at.z, objs, t }; roadworks.push(site); return site;
}
function applyRoadworks(dt) {
  for (let i = roadworks.length - 1; i >= 0; i--) {
    const w = roadworks[i];
    if (w.t > 0 && (w.t -= dt) <= 0) { w.objs.forEach(o => scene.remove(o)); roadworks.splice(i, 1); continue; }
    for (const a of traffic.cars) if (!a.asleep && Math.abs(a.x - w.x) < 40 && Math.abs(a.z - w.z) < 40 && Math.hypot(a.x - w.x, a.z - w.z) < 36) a.vcap = 6;
  }
}

// ---------------- towing: trailers and towed cars follow the hitch (and can jackknife)
let trail = null;
function hitchPt() { const g = pv.geo, b = g.halfL + 0.35; return { x: pv.x - Math.cos(pv.h) * b, z: pv.z + Math.sin(pv.h) * b }; }
function makeBoxTrailer() {
  const g = new THREE.Group(), white = new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.5 }), dark = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.7 });
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128; const x = cv.getContext('2d');
  x.fillStyle = '#eeeeea'; x.fillRect(0, 0, 512, 128); x.fillStyle = '#d2491a'; x.fillRect(0, 92, 512, 18); x.fillStyle = '#1d2a44'; x.font = 'bold 54px sans-serif'; x.textAlign = 'center'; x.fillText('MERIDIAN FREIGHT', 256, 70);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; const side = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.0, 2.0), [white, white, white, white, side, side]); body.position.y = 1.55; body.castShadow = true; g.add(body);
  const ch = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.16, 1.7), dark); ch.position.y = 0.5; g.add(ch);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.1, 0.12), dark); bar.position.set(2.75, 0.5, 0); g.add(bar);
  for (const z of [-0.98, 0.98]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.24, 18).rotateX(Math.PI / 2), dark); w.position.set(-0.3, 0.36, z); g.add(w); }
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.1, 1.8), new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 1.2 })); lamp.position.set(-2.32, 0.62, 0); g.add(lamp);
  return g;
}
function attachTrailer(root, L, kind, extra, a) {
  const H = hitchPt();
  trail = { root, L, kind, a, ax: H.x - Math.cos(pv.h) * L, az: H.z + Math.sin(pv.h) * L, th: pv.h, m0: pv.mass, I0: pv.I };
  pv.mass += extra; pv.I *= pv.mass / trail.m0; audio.burst(500, 0.3, 0.4, 'lowpass'); buzz(80);
}
function detachTrailer() { if (!trail) return null; const t = trail; pv.mass = t.m0; pv.I = t.I0; trail = null; audio.burst(500, 0.3, 0.4, 'lowpass'); return t; }
function updateTrailer(dt) {
  if (!trail) return; const T = trail, H = hitchPt();
  let dx = H.x - T.ax, dz = H.z - T.az; const d = Math.hypot(dx, dz) || 1;
  T.ax = H.x - dx / d * T.L; T.az = H.z - dz / d * T.L;
  let th = Math.atan2(-dz, dx), rel = wrapA(th - pv.h);
  if (wet > 0.4 && pv.speed > 20) th += Math.sin(performance.now() / 380) * 0.012 * wet;        // a little sway in the wet
  if (Math.abs(rel) > 1.2) {
    th = pv.h + Math.sign(rel) * 1.2; T.ax = H.x - Math.cos(th) * T.L; T.az = H.z + Math.sin(th) * T.L;
    if (!T.jk) { T.jk = 1; toast('Jackknifed! Straighten up before you reverse further.', 1.8); buzz(200); pv.vx *= 0.6; pv.vz *= 0.6; }
  } else if (Math.abs(rel) < 0.9) T.jk = 0;
  T.th = th; T.root.position.set(T.ax, T.kind === 'tow' ? 0.22 : 0, T.az); T.root.rotation.set(0, th, T.kind === 'tow' ? 0.05 : 0); T.root.visible = true;
  if (T.a) { T.a.x = T.ax; T.a.z = T.az; T.a.h = th; }
}

// ---------------- work for patrol police, highway service (DOT) and couriers
let work = null, workT = 10;
const ACTR = 3.2;
function pickCar(min = 120, max = 520) {
  const c = traffic.cars.filter(a => a.phase === 'road' && !a.stalled && !a.asleep && !a.towedBy && !a.rogue && !a.pulled && !(incident && (a === incident.ai || a === incident.ai2)) && Math.hypot(a.x - pv.x, a.z - pv.z) > min && Math.hypot(a.x - pv.x, a.z - pv.z) < max);
  return c.length ? pick(c) : null;
}
function farSpot(min = 140, max = 600) { let s, n = 0; do { s = city.curbSpot(rnd); n++; } while (n < 50 && (Math.hypot(s.road.x - pv.x, s.road.z - pv.z) < min || Math.hypot(s.road.x - pv.x, s.road.z - pv.z) > max)); return s; }
const roadAlong = s => { const h = s.face + Math.PI / 2; return { x: s.road.x - Math.sin(h) * 1.6, z: s.road.z - Math.cos(h) * 1.6, h }; };   // a little further into the lane
const QUOTES = {
  speeder: ['Sorry officer, I didn\'t realise how fast I was going.', 'I\'m late for work, my boss is going to kill me.', 'Was I speeding? The road was empty…', 'My speedometer must be broken!'],
  stolen: ['Okay, okay! I give up!', 'It\'s my cousin\'s car, I swear!', 'I just borrowed it…'],
  suspicious: ['Just waiting for my friend, officer.', 'I\'m on a delivery break, here\'s my licence.', 'Is there a problem? I live right here.'],
  disturbance: ['He\'s been playing loud music all night!', 'She scratched my car and won\'t pay!', 'We were just talking loudly, that\'s all.'],
};
function newWork() {
  const r = rnd();
  if (duty === 'patrol') {
    const street = pick(STREETS);
    if (r < 0.38) { const a = pickCar(); if (!a) return; a.rogue = true; a.cruise0 = a.cruise; a.rogueV = 21 + rnd() * 4;
      work = { kind: 'speeder', a, street, stage: 0, steps: ['Catch the speeding car', 'Lights on and stay right behind it', 'Get out and talk to the driver', 'Write the ticket'], close: 0, title: '🚗 Speeding vehicle', pay: 190 };
      rsay('Dispatch', `${num(ME())}, speeding vehicle on ${street}, a ${CARS[a.v.id] ? CARS[a.v.id].name : 'sedan'} doing about ${Math.round(a.rogueV * 3.6)}.`, { always: 1 });
    } else if (r < 0.6) { const a = pickCar(160, 600); if (!a) return; a.rogue = true; a.cruise0 = a.cruise; a.rogueV = 17;
      work = { kind: 'stolen', a, street, stage: 0, steps: ['Find the stolen car', 'Pursuit: stay close (or box it in)', 'Get out and arrest the driver'], press: 0, hits: 0, lost: 0, title: '🚨 Stolen car', pay: 430 };
      rsay('Dispatch', `All units, stolen vehicle last seen on ${street}. ${num(ME())}, you're closest.`, { always: 1 });
    } else if (r < 0.8) { const s = farSpot(); const id = pick(BOOT_TRAFFIC.filter(i => MODELS[i])); const v = makeAICar(id); const p = roadAlong(s); v.root.position.set(s.road.x, 0, s.road.z); v.root.rotation.y = p.h; v.setBlink && v.setBlink(0);
      work = { kind: 'suspicious', s, v, x: s.road.x, z: s.road.z, street, stage: 0, steps: ['Drive to the parked car', 'Get out and check the vehicle'], title: '🔎 Suspicious vehicle', pay: 150 };
      rsay('Dispatch', `${num(ME())}, caller reports a suspicious vehicle parked on ${street} for hours.`, { always: 1 });
    } else { const s = farSpot(); const g1 = makeFigure(0x7a3e9e), g2 = makeFigure(0x2f8a5a); g1.position.set(s.walk.x + 0.6, 0.12, s.walk.z); g2.position.set(s.walk.x - 0.6, 0.12, s.walk.z); g1.rotation.y = Math.PI; scene.add(g1, g2);
      work = { kind: 'disturbance', s, g: [g1, g2], x: s.walk.x, z: s.walk.z, street, stage: 0, steps: ['Drive to the address', 'Get out and calm things down'], title: '📢 Disturbance', pay: 160 };
      rsay('Dispatch', `${num(ME())}, neighbours arguing loudly on ${street}, please check it out.`, { always: 1 });
    }
  } else if (duty === 'dot') {
    const s = farSpot(), p = roadAlong(s), street = pick(STREETS);
    if (r < 0.3) {
      const I = { x: p.x, z: p.z, h: p.h, debris: [] }; addDebris(I);
      work = { kind: 'debris', x: p.x, z: p.z, h: p.h, items: I.debris, street, stage: 0, steps: ['Drive to the debris', 'Park behind it, beacons on', 'Get out and pick up every piece'], title: '🧹 Debris on the road', pay: 230, site: addRoadworks(p, p.h, 0) };
    } else if (r < 0.55) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(0.75, 14).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 1 })); m.position.set(p.x, 0.02, p.z); m.scale.z = 0.7; scene.add(m);
      work = { kind: 'pothole', x: p.x, z: p.z, m, street, stage: 0, steps: ['Drive to the pothole', 'Park nearby, beacons on', 'Get out and fill it (hold)'], title: '🕳 Pothole repair', pay: 200 };
    } else if (r < 0.78) {
      const fx = Math.cos(p.h), fz = -Math.sin(p.h), ghosts = [];
      const gm = new THREE.MeshBasicMaterial({ color: 0xff7a00, transparent: true, opacity: 0.35, depthWrite: false });
      for (let k = 0; k < 4; k++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.7, 10), gm); c.position.set(p.x - fx * (k * 4.5 - 6), 0.35, p.z - fz * (k * 4.5 - 6)); scene.add(c); ghosts.push(c); }
      work = { kind: 'closure', x: p.x, z: p.z, h: p.h, ghosts, placed: [], street, stage: 0, steps: ['Drive to the work zone', 'Park with beacons on', 'Get out and place the cones'], title: '🚧 Lane closure for a road crew', pay: 210 };
    } else {
      const a = pickCar(140, 520); if (!a) return; a.stalled = true;
      work = { kind: 'tow', a, street, stage: 0, steps: ['Drive to the broken-down car', 'Stop next to it and HOOK UP (hold)', 'Tow it to the depot', 'Unhook at the depot'], title: '🛻 Tow a broken-down car', pay: 320 };
    }
    rsay('Dispatch', `${num(ME())}, ${work.title.slice(2).toLowerCase()} on ${street}.`, { always: 1 });
  } else if (duty === 'sweep') newSweep();
  else if (duty === 'bus') newBusRoute();
  else if (duty === 'school') newLesson();
  else if (duty === 'courier') {
    const A = farSpot(80, 380), B = farSpot(250, 900), freight = ['haul', 'ridge', 'atlas', 'tallis', 'warden', 'vigil'].includes(save.current) && rnd() < 0.45;
    const fragile = !freight && rnd() < 0.5, what = freight ? 'trailer of furniture' : fragile ? pick(['box of glassware', 'wedding cake', 'aquarium', 'crate of eggs']) : pick(['parcels', 'office supplies', 'a laptop', 'flowers']);
    const dist = Math.hypot(A.road.x - B.road.x, A.road.z - B.road.z);
    work = { kind: 'courier', A, B, freight, fragile, what, cond: 100, dist, t: 0, limit: dist / 8 + 70, stage: 0, steps: [freight ? 'Collect the trailer (hold HITCH)' : 'Pick up the ' + what, 'Deliver it: drive smoothly', freight ? 'Unhitch at the drop' : 'Hand it over'], title: (freight ? '🚛 Freight: ' : fragile ? '📦 Fragile: ' : '📦 Deliver ') + what, pay: 120 + dist * 0.35 + (freight ? 260 : fragile ? 90 : 0) };
  }
  if (work) { audio.chime(); toast(work.title, 2.2); }
}
function endWork(ok, msg) {
  const w = work; if (!w) return; work = null; workT = w.kind === 'bus' || w.kind === 'school' || w.kind === 'sweep' ? 6 : 14 + rnd() * 14; if (w.kind === 'bus') busCleanup(w); if (w.kind === 'sweep') w.litter.forEach(l => scene.remove(l.m)); marker.visible = false; gpsTarget = null;
  if (w.a) { w.a.rogue = false; w.a.pulled = false; if (w.cruise0 || w.a.cruise0) w.a.cruise = w.a.cruise0; if (w.kind === 'tow') { w.a.stalled = false; w.a.towedBy = null; } }
  if (w.v) setTimeout(() => scene.remove(w.v.root), 4000);
  if (w.g) setTimeout(() => w.g.forEach(o => scene.remove(o)), 4000);
  if (w.m) setTimeout(() => { w.m.material.color.set(0x555555); }, 10);
  if (w.ghosts) w.ghosts.forEach(o => scene.remove(o));
  if (w.items) w.items.forEach(o => scene.remove(o));
  if (w.site) { const i = roadworks.indexOf(w.site); if (i >= 0) roadworks.splice(i, 1); }
  if (ok) {
    const k = duty, amt = pay(k, w.payNow ?? w.pay); audio.chime();
    toast(`✔ ${msg || 'Job done'} · Paid ${fmt(amt)}`, 3); save.rep = Math.min(5, save.rep + 0.03);
    if (duty === 'patrol' || duty === 'dot') { rsay(ME(), `${ME()}, call complete, back in service.`, { me: 1, always: 1 }); later(2.2, 'Dispatch', `Copy ${num(ME())}.`, { always: 1 }); }
  } else toast('✖ ' + (msg || 'Job failed'), 2.4);
}
function workTarget() {
  const w = work; if (!w) return null;
  if (w.a && !(w.kind === 'tow' && w.stage >= 2)) return { x: w.a.x, z: w.a.z };
  if (w.kind === 'tow') return city.zones.garage || city.zones.taxi || city.spawn;
  if (w.kind === 'courier') return w.stage === 0 ? w.A.road : w.B.road;
  if (w.kind === 'bus') { const st = w.stops[Math.min(w.stage, w.stops.length - 1)]; return st.s.road; }
  if (w.kind === 'sweep') { const l = w.litter.find(l => !l.done); return l ? { x: l.x, z: l.z } : { x: pv.x, z: pv.z }; }
  if (w.kind === 'school') { const n = w.nodes[Math.min(w.k, w.nodes.length - 1)]; return w.stage === 0 ? nodePos(n[0], n[1]) : { x: pv.x, z: pv.z }; }
  return { x: w.x, z: w.z };
}
function workActLabel() {
  const w = work; if (!w || w.holding) return null;
  const t = workTarget(), fd = footDist(t.x, t.z);
  switch (w.kind) {
    case 'speeder': return w.stage === 2 && fd < ACTR ? 'TALK TO DRIVER' : w.stage === 3 && fd < ACTR ? 'WRITE TICKET' : null;
    case 'stolen': return w.stage === 2 && fd < ACTR ? 'ARREST' : null;
    case 'suspicious': return w.stage === 1 && fd < 3.6 ? 'CHECK VEHICLE' : null;
    case 'disturbance': return w.stage === 1 && fd < 4 ? 'CALM THEM DOWN' : null;
    case 'debris': return w.stage === 2 && w.items.some(o => footDist(o.position.x, o.position.z) < 2.2) ? 'PICK UP' : null;
    case 'pothole': return w.stage === 2 && fd < 2.2 ? 'FILL POTHOLE' : null;
    case 'closure': return w.stage === 2 && w.ghosts.some(o => o.visible && footDist(o.position.x, o.position.z) < 2) ? 'PLACE CONE' : null;
    case 'tow': { const d = Math.hypot(t.x - pv.x, t.z - pv.z); return !foot && pv.speed < 1 && (w.stage === 1 && d < 13 ? 'HOOK UP' : w.stage === 3 && d < 16 ? 'UNHOOK' : null); }
    case 'bus': { const d = Math.hypot(t.x - pv.x, t.z - pv.z); return !foot && pv.speed < 0.6 && d < 11 && !w.served ? 'OPEN DOORS' : null; }
    case 'courier': { const d = Math.hypot(t.x - pv.x, t.z - pv.z); return !foot && pv.speed < 1 && d < 10 ? (w.stage === 0 ? (w.freight ? 'HITCH TRAILER' : 'LOAD') : (w.freight ? 'UNHITCH' : 'DELIVER')) : null; }
  }
  return null;
}
function workAct() {
  const w = work, lab = workActLabel(); if (!lab) return;
  const hold = (secs, done, cond) => { w.holding = { t: 0, secs, done, cond, lab }; };
  if (lab === 'TALK TO DRIVER') { w.quote = pick(QUOTES.speeder); toast('💬 “' + w.quote + '”', 3); w.stage = 3; }
  else if (lab === 'WRITE TICKET') hold(3, () => { w.a.pulled = false; endWork(true, 'Ticket issued'); });
  else if (lab === 'ARREST') hold(4, () => { w.quote = pick(QUOTES.stolen); toast('💬 “' + w.quote + '”', 2.4); w.a.pulled = false; w.a.rogue = false; w.a.cruise = w.a.cruise0; traffic.place(w.a, true); endWork(true, 'Suspect arrested, car recovered'); });
  else if (lab === 'CHECK VEHICLE') hold(4, () => { w.quote = pick(QUOTES.suspicious); toast('💬 “' + w.quote + '”', 2.6); endWork(true, rnd() < 0.3 ? 'Driver had a warrant: arrested' : 'Checked: all in order'); });
  else if (lab === 'CALM THEM DOWN') hold(4, () => { w.quote = pick(QUOTES.disturbance); toast('💬 “' + w.quote + '”', 2.6); endWork(true, 'Disturbance resolved'); });
  else if (lab === 'PICK UP') { const o = w.items.find(o => footDist(o.position.x, o.position.z) < 2.2); hold(1.2, () => { scene.remove(o); w.items.splice(w.items.indexOf(o), 1); if (!w.items.length) endWork(true, 'Road cleared'); }); }
  else if (lab === 'FILL POTHOLE') hold(6, () => endWork(true, 'Pothole filled'));
  else if (lab === 'PLACE CONE') { const g = w.ghosts.find(o => o.visible && footDist(o.position.x, o.position.z) < 2); hold(1, () => { g.visible = false; w.placed.push(g.position.clone()); if (w.placed.length === w.ghosts.length) { addRoadworks({ x: w.x, z: w.z }, w.h, 4, 150); endWork(true, 'Lane closed, the road crew can start'); } }); }
  else if (lab === 'HOOK UP') hold(4, () => { w.a.towedBy = 'player'; attachTrailer(w.a.v.root, w.a.v.geo.halfL + 1.1, 'tow', 1300, w.a); w.stage = 2; const z = workTarget(); setMarker(z, 0xffb21a); toast('Hooked! Tow it to the depot (follow the GPS)', 2); }, () => pv.speed < 1);
  else if (lab === 'UNHOOK') hold(3, () => { detachTrailer(); w.a.towedBy = null; w.a.stalled = false; traffic.place(w.a, true); endWork(true, 'Car delivered to the depot'); }, () => pv.speed < 1);
  else if (lab === 'HITCH TRAILER' || lab === 'LOAD') hold(3, () => { w.stage = 1; if (w.freight) { w.box = makeBoxTrailer(); scene.add(w.box); attachTrailer(w.box, 3.2, 'box', 1500); } setMarker(w.B.road, 0xffb21a); toast(w.fragile ? 'Fragile! Smooth on the brakes and corners' : 'Loaded. Deliver it!', 2); }, () => pv.speed < 1);
  else if (lab === 'OPEN DOORS') { const st = w.stops[w.stage]; hold(1.5 + (st.board + Math.min(st.off, w.pax)) * 0.6, () => busServe(w), () => pv.speed < 0.6); }
  else if (lab === 'UNHITCH' || lab === 'DELIVER') hold(3, () => { if (w.box) { const t = detachTrailer(); setTimeout(() => scene.remove(t.root), 3000); } const late = Math.max(0, w.t - w.limit); w.payNow = w.pay * (0.4 + 0.6 * w.cond / 100) * (late > 0 ? Math.max(0.5, 1 - late / 120) : 1.1); endWork(true, `Delivered · condition ${Math.round(w.cond)}%${late > 0 ? ' · late' : ' · on time'}`); }, () => pv.speed < 1);
  audio.click();
}
function updateWork(dt) {
  updateTrailer(dt);
  if (!['patrol', 'dot', 'courier', 'bus', 'school', 'sweep'].includes(duty)) { if (work) endWork(false, 'Shift ended'); return; }
  if (!work) { workT -= dt; if (workT <= 0) { newWork(); if (!work) workT = 5; } return; }
  const w = work, t = workTarget(), d = Math.hypot(t.x - pv.x, t.z - pv.z); w.t = (w.t || 0) + dt;
  if ((w.gpsT = (w.gpsT || 0) - dt) <= 0) { w.gpsT = 0.6; gpsTarget = new THREE.Vector3(t.x, 0, t.z); if (!w.a || w.kind === 'tow') if (w.kind === 'school' && w.stage === 1) marker.visible = false; else setMarker(t, duty === 'courier' ? 0xffb21a : 0x4ea8ff); else marker.visible = false; }
  if (w.holding) {
    const H = w.holding;
    const ok = H.cond ? H.cond() : !!foot;
    if (!ok) { w.holding = null; toast('Interrupted', 0.8); }
    else { H.t += dt; toast(`${H.lab}… ${Math.round(Math.min(1, H.t / H.secs) * 100)}%`, 0.3); if (H.t >= H.secs) { w.holding = null; H.done(); return; } }
  }
  const a = w.a;
  if (a && (w.kind === 'speeder' || w.kind === 'stolen')) {
    if (a.rogue) a.cruise = Math.max(a.cruise, a.rogueV);
    const behind = (pv.x - a.x) * Math.cos(a.h) + (pv.z - a.z) * -Math.sin(a.h) < 0;
    if (w.kind === 'speeder') {
      if (w.stage < 2) { w.stage = d < 120 ? 1 : 0; if (d < 38 && behind && emerg > 0) { w.close += dt; if (w.close > 3) { a.pulled = true; a.rogue = false; a.cruise = a.cruise0; w.stage = 2; toast('The driver is pulling over. Stop behind it and get out.', 2.4); rsay(ME(), `${ME()}, traffic stop on ${w.street}.`, { me: 1, always: 1 }); } } else w.close = Math.max(0, w.close - dt * 0.5); }
    } else {
      if (w.stage === 0 && (d < 45 || (d < 90 && emerg === 2))) { w.stage = 1; a.rogueV = 27; rsay(ME(), `${ME()}, I have eyes on the stolen vehicle, it's fleeing! In pursuit.`, { me: 1, always: 1 }); later(2, 'Dispatch', 'Copy, all units be advised, pursuit in progress.', { always: 1 }); toast('🚨 Pursuit! Stay close or ram it to stop it', 2.4); }
      if (w.stage === 1) {
        if (d < 45) w.press += dt; if (d > 380) { w.lost += dt; if (w.lost > 22) { a.rogue = false; a.cruise = a.cruise0; endWork(false, 'You lost the suspect'); return; } } else w.lost = 0;
        if (w.press > 28 || w.hits >= 3) { a.pulled = true; a.rogue = false; a.cruise = a.cruise0; w.stage = 2; toast('The suspect gave up! Get out and arrest them.', 2.4); rsay(ME(), `${ME()}, suspect has stopped, making the arrest.`, { me: 1, always: 1 }); }
      }
    }
  } else if (w.kind === 'suspicious' || w.kind === 'disturbance') { if (w.stage === 0 && d < 30) w.stage = 1; if (w.g) w.g.forEach((g, i) => animFigure(g, performance.now() / 300 + i, 0, true)); }
  else if (w.kind === 'debris' || w.kind === 'pothole' || w.kind === 'closure') {
    if (w.stage === 0 && d < 60) w.stage = 1;
    if (w.stage === 1 && d < 40 && (pv.speed < 1 || foot)) { if (emerg > 0) w.stage = 2; else if ((w.nag = (w.nag || 0) - dt) <= 0) { w.nag = 6; toast('Beacons on (LIGHTS) to protect your work zone', 1.6); } }
  } else if (w.kind === 'tow') { if (w.stage === 0 && d < 40) w.stage = 1; if (w.stage === 2 && d < 40) w.stage = 3; }
  else if (w.kind === 'bus') updateBus(w, dt);
  else if (w.kind === 'sweep') updateSweep(w, dt);
  else if (w.kind === 'school') updateSchool(w, dt);
  else if (w.kind === 'courier') {
    if (w.stage === 1) {
      const g = Math.hypot(pv.ax, pv.ay) / 9.81;
      if (w.fragile && g > 0.5) w.cond = Math.max(0, w.cond - dt * 30 * (g - 0.45));
      if (pv.damage > (w.dmg ??= pv.damage) + 0.01) { w.cond = Math.max(0, w.cond - (w.fragile ? 30 : 10)); w.dmg = pv.damage; toast('Ouch, the cargo took a hit!', 1.2); }
    }
  }
}
function workHTML() {
  const w = work; if (!w) return '';
  const t = workTarget(), d = Math.round(Math.hypot(t.x - pv.x, t.z - pv.z));
  const bar = (v, c) => `<i class="bar"><i style="width:${v}%;background:${c}"></i></i>`;
  let extra = '';
  if (w.kind === 'stolen' && w.stage === 1) extra = `<div class="lb">Pressure ${Math.round(Math.min(1, w.press / 28) * 100)}% · hits ${w.hits}/3</div>${bar(Math.min(100, w.press / 28 * 100), '#ff3b30')}`;
  if (w.kind === 'speeder' && w.stage < 2 && w.close > 0) extra = `<div class="lb">Pulling over ${Math.round(w.close / 3 * 100)}%</div>`;
  if (w.kind === 'debris' && w.stage === 2) extra = `<div class="lb">${w.items.length} pieces left</div>`;
  if (w.kind === 'closure' && w.stage === 2) extra = `<div class="lb">${w.placed.length}/${w.ghosts.length} cones placed</div>`;
  if (w.kind === 'sweep') { const n = w.litter.filter(l => l.done).length; extra = `<div class="lb">${n}/${w.litter.length} swept · ${Math.round(pv.speed * 3.6)} km/h ${pv.speed > 7 ? '⚠ too fast' : '✓'}</div>${bar(n / w.litter.length * 100, '#3ddc84')}`; }
  if (w.kind === 'bus') { const st = w.stops[Math.min(w.stage, w.stops.length - 1)], due = Math.round(st.due - w.t); extra = `<div class="lb">${w.pax} aboard · ${due >= 0 ? 'due in ' + due + ' s' : -due + ' s late'} · comfort ${Math.round(w.comfort)}%</div>${bar(w.comfort, w.comfort > 60 ? '#3ddc84' : '#ffb21a')}`; }
  if (w.kind === 'school') { const turn = w.stage === 0 ? turnAt(w.nodes, w.k) : 0; extra = `<div class="lb">${w.stage === 0 ? (turn === 0 ? '⬆ Straight on' : turn > 0 ? '➡ Turn right' : '⬅ Turn left') + ' · junction ' + Math.min(6, w.k) + '/6 · ' : ''}Score ${Math.round(w.score)} (pass ${w.test ? 80 : 70})</div>${bar(w.score, w.score >= (w.test ? 80 : 70) ? '#3ddc84' : '#ff3b30')}${w.faults.length ? `<small>${w.faults.slice(-2).join(' · ')}</small>` : ''}`; }
  if (w.kind === 'courier' && w.stage === 1) extra = `<div class="lb">Cargo ${Math.round(w.cond)}% · ${Math.max(0, Math.round(w.limit - w.t))} s left</div>${bar(w.cond, w.cond > 60 ? '#3ddc84' : '#ffb21a')}`;
  return `<b>${w.title}</b><small>${w.street || (w.kind === 'courier' ? 'Courier run' : '')} · ${d} m</small><ol>` + w.steps.map((s, i) => `<li class="${i < w.stage ? 'done' : i === w.stage ? 'cur' : ''}">${s}</li>`).join('') + '</ol>' + extra + (w.quote ? `<q>${w.quote}</q>` : '');
}

// ---------------- speed limits, speed cameras, police that pull YOU over
const speedCams = [];
function setupCameras() {
  if (city.track) return;
  const R = (() => { let s = 99; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();
  const poleM = new THREE.MeshStandardMaterial({ color: 0x8a8f96, metalness: 0.6, roughness: 0.4 }), boxM = new THREE.MeshStandardMaterial({ color: 0xd9a00a, roughness: 0.5 }), lensM = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.1 });
  for (let k = 0; k < 6; k++) {
    const s = city.curbSpot(R), g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.4, 8), poleM); pole.position.y = 1.7; g.add(pole);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.45, 0.4), boxM); box.position.y = 3.3; g.add(box);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 12).rotateX(Math.PI / 2), lensM); lens.position.set(0, 3.3, 0.22); g.add(lens);
    g.position.copy(s.walk); g.rotation.y = s.face + Math.PI; scene.add(g);
    speedCams.push({ x: s.road.x, z: s.road.z, cd: 0 });
  }
}
let po = null;
function pullOver(why) {
  if (po || duty || city.track || foot) return;
  const u = dispatchUnit('police', 'pullover', 'player', 1); if (!u) return;
  po = { u, why, stopT: 0, lostT: 0, say: 0 };
  toast('🚓 A patrol car saw you ' + why + '. Pull over!', 2.6);
}
function updateLaw(dt) {
  if (city.track) return;
  const kmh = pv.speed * 3.6, over = limitNow && kmh > limitNow + 8;
  for (const c of speedCams) {
    c.cd -= dt;
    if (c.cd <= 0 && over && emerg === 0 && !foot && Math.hypot(c.x - pv.x, c.z - pv.z) < 16) {
      c.cd = 15; camFlash(); const fine = Math.round(50 + (kmh - limitNow) * 5); spend(Math.min(fine, save.money)); persist(); audio.click();
      toast(`📸 Speed camera: ${Math.round(kmh)} km/h in a ${limitNow} zone · fine ${fmt(fine)}`, 2.8);
      if (kmh > limitNow + 30 && rnd() < 0.6) setTimeout(() => pullOver('speeding'), 1500);
    }
  }
  if (!po) return;
  const u = po.u; if (u.done || u.state === 'leave') { po = null; return; } if (u.state === 'wait') return;
  const d = Math.hypot(u.x - pv.x, u.z - pv.z);
  if (d < 70 && (po.say -= dt) <= 0) { po.say = 7; toast('🚓 “Pull over and stop the vehicle!”', 1.4); }
  if (d < 40 && pv.speed < 0.6) {
    po.stopT += dt;
    if (po.stopT > 4) { const fine = po.why === 'speeding' ? 240 : 180; spend(Math.min(fine, save.money)); save.rep = Math.max(1, save.rep - 0.1); persist(); toast(`🧾 Ticket for ${po.why}: ${fmt(fine)}. Drive safe!`, 3); later(3, u.cs, `${num(u.cs)}, citation issued, clearing.`); unitLeave(u); po = null; }
  } else po.stopT = 0;
  if (po && d > 300) { po.lostT += dt; if (po.lostT > 18) { toast('You got away… but they have your plate. Rating down.', 2.6); save.rep = Math.max(1, save.rep - 0.25); unitLeave(u); po = null; } } else if (po) po.lostT = 0;
}

// ---------------- emergency right of way: with lights on, every car approaching the junction you're heading into stops at its line
function emergencyRightOfWay() {
  if (!emerg || foot || drone || pv.speed < 1.5 || city.track) return;
  const fx = Math.cos(pv.h), fz = -Math.sin(pv.h);
  let N = null, bd = 1e9;
  if (city.grid) {
    for (let i = 0; i <= N_; i++) for (let j = 0; j <= N_; j++) {
      const x = i * P - pv.x, z = j * P - pv.z, d = Math.hypot(x, z), ah = x * fx + z * fz;
      if (d < 60 && ah > -9 && d < bd) { bd = d; N = { i, j }; }
    }
    if (!N) return;
    for (const a of traffic.cars) {
      if (a.asleep || a.phase !== 'road' || a.i + a.d[0] !== N.i || a.j + a.d[1] !== N.j) continue;
      const same = a.d[0] * fx + a.d[1] * fz > 0.7, ah = (a.x - pv.x) * fx + (a.z - pv.z) * fz;
      if (same && ah < 0) continue;   // behind me, same way: nothing to stop for
      a.emStop = 0.5;
    }
  } else if (city.g) {
    const n = city.nearestNode(pv.x + fx * 25, pv.z + fz * 25), nd = city.g.nodes[n];
    const x = nd.x - pv.x, z = nd.z - pv.z; if (Math.hypot(x, z) > 70 || x * fx + z * fz < -9) return;
    for (const a of traffic.cars) {
      if (a.asleep || a.phase !== 'road' || !a.e || traffic.endNode(a.e, a.dir) !== n) continue;
      const ah = (a.x - pv.x) * fx + (a.z - pv.z) * fz, same = Math.cos(a.h - pv.h) > 0.7;
      if (same && ah < 0) continue;
      a.emStop = 0.5;
    }
  }
}
// ---------------- rush hour: more cars morning and evening, fewer late at night
let rushT = 0;
function updateRush(dt) {
  if ((rushT -= dt) > 0 || city.track) return; rushT = 1.5; rushExtra();
  const h = tod, rush = (h > 7.2 && h < 9.6) || (h > 16.2 && h < 18.9), late = h < 5.5 || h > 22.5;
  const cars = traffic.cars, want = Math.round(cars.length * (rush ? 1 : late ? 0.45 : 0.78)), act = cars.filter(a => !a.asleep).length;
  const busy = a => a.stalled || a.rogue || a.towedBy || a.pulled || (work && work.a === a) || (incident && (a === incident.ai || a === incident.ai2));
  if (act > want) { const a = cars.find(a => !a.asleep && !busy(a) && Math.hypot(a.x - pv.x, a.z - pv.z) > 170); if (a) { a.asleep = true; a.v.root.visible = false; } }
  else if (act < want) { const a = cars.find(a => a.asleep); if (a) { traffic.place(a, true); a.asleep = false; a.speed = a.cruise * 0.6; } }
}
const isRush = () => (tod > 7.2 && tod < 9.6) || (tod > 16.2 && tod < 18.9);

// ---------------- living city: zebra-crossing pedestrians, bus stops, honking, driver mistakes, police chases
const DIR4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const peds = [], stopsAmb = []; let lifeInit = false, honkScan = 0, mistakeT = 25, chase = null, chaseT = 150, pedWarnT = 0;
const redLeft = ax => { const t = city.lightT; return ax === 'A' ? (t >= 17 ? 37 - t : 0) : (t < 18.5 ? 18.5 - t : t >= 35.5 ? 37 - t + 18.5 : 0); };
function lifeSetup() {
  lifeInit = true;
  if (city.grid) for (let k = 0; k < [5, 8, 12][S.quality]; k++) { const g = makeFigure(pick([0x2f5f9e, 0x9e2f2f, 0x2f8a5a, 0xd0a020, 0x444444, 0x7a3e9e, 0xc9c1ad, 0xe07a2f])); scene.add(g); const p = { g, st: 'idle', t: 0, ph: rnd() * 6 }; pedRespawn(p, true); peds.push(p); }
  if (!city.track) for (let k = 0; k < [4, 6, 9][S.quality]; k++) {   // bus stops with people waiting
    const sp = city.curbSpot(rnd); if (stopsAmb.some(o => Math.hypot(o.s.walk.x - sp.walk.x, o.s.walk.z - sp.walk.z) < 90)) continue;
    const st = { s: sp, pole: busStopMesh(sp), figs: [] }, n = 1 + Math.floor(rnd() * 3);
    for (let q = 0; q < n; q++) { const f = makeFigure(pick([0x2f5f9e, 0x9e2f2f, 0x2f8a5a, 0xd0a020, 0x444444, 0x7a3e9e])); const t = (q - n / 2) * 0.8 + 0.4; f.position.set(sp.walk.x + Math.cos(sp.face + Math.PI / 2) * t, 0.12, sp.walk.z - Math.sin(sp.face + Math.PI / 2) * t); f.rotation.y = sp.face + Math.PI + (rnd() - 0.5) * 0.8; f.userData.ph = rnd() * 6; scene.add(f); st.figs.push(f); }
    stopsAmb.push(st);
  }
}
// put a pedestrian at the curb of a zebra crossing near the player
function pedRespawn(p, any) {
  for (let n = 0; n < 30; n++) {
    const i = Math.floor(rnd() * (N + 1)), j = Math.floor(rnd() * (N + 1)), d = pick(DIR4);
    if (i + d[0] < 0 || j + d[1] < 0 || i + d[0] > N || j + d[1] > N) continue;
    const C = nodePos(i, j), dist = Math.hypot(C.x - pv.x, C.z - pv.z);
    if (!any && (dist < 35 || dist > 150)) continue;
    if (traffic.junc && traffic.junc.i === i && traffic.junc.j === j) continue;
    if (incident && Math.hypot(C.x - incident.x, C.z - incident.z) < 45) continue;
    const r = [-d[1], d[0]], side = rnd() < 0.5 ? 1 : -1, cx = C.x + d[0] * 8.9, cz = C.z + d[1] * 8.9;
    Object.assign(p, { i, j, d, ax: d[0] !== 0 ? 'A' : 'B', cx, cz, r, side, u: 7.9 * side, st: 'wait', t: 1 + rnd() * 4 });
    return true;
  }
  return false;
}
function pedPose(p, walking, dt) {
  const g = p.g, x = p.cx + p.r[0] * p.u, z = p.cz + p.r[1] * p.u; p.x = x; p.z = z;
  g.position.set(x, Math.abs(p.u) > 7 ? 0.15 : 0.02, z);
  const ud = g.userData; p.ph += dt * (walking ? 7.5 : 1.2);
  const sw = walking ? Math.sin(p.ph) * 0.55 : 0; ud.legL.rotation.z = sw; ud.legR.rotation.z = -sw; ud.armL.rotation.z = -sw * 0.8; ud.armR.rotation.z = sw * 0.8;
}
function updatePeds(dt) {
  for (const p of peds) {
    if (p.st === 'wait') {   // facing the road, waiting for the cars on this arm to get a red with time to spare
      p.g.rotation.y = Math.atan2(p.r[1] * p.side, -p.r[0] * p.side); p.t -= dt;
      if (p.t <= 0 && redLeft(p.ax) > 12.5 && !(traffic.junc && traffic.junc.i === p.i && traffic.junc.j === p.j)) { p.st = 'cross'; p.dir = -p.side; }
      pedPose(p, false, dt);
    } else if (p.st === 'cross') {
      p.u += p.dir * 1.35 * dt; p.g.rotation.y = Math.atan2(-p.r[1] * p.dir, p.r[0] * p.dir);
      // a car in the way? step back to the kerb (and the driver gets told off)
      if (!foot && pv.speed > 2 && Math.hypot(pv.x - p.x, pv.z - p.z) < 2.6 && Math.abs(p.u) < 7) {
        p.u = 7.9 * -p.dir; p.st = 'wait'; p.t = 3; p.side = -p.dir;
        if (pedWarnT <= 0) { pedWarnT = 8; toast('⚠ Pedestrian on the crossing! −$40', 1.6); spend(40); buzz(120); audio.burst(900, 0.15, 0.2, 'bandpass'); }
      }
      if (Math.abs(p.u) >= 7.9) { p.st = 'leave'; p.t = 4 + rnd() * 3; }
      pedPose(p, true, dt);
    } else if (p.st === 'leave') {   // walk off along the pavement, then reappear at another crossing
      p.t -= dt; const fx = p.d[0], fz = p.d[1]; p.cx += fx * 1.3 * dt; p.cz += fz * 1.3 * dt; p.g.rotation.y = Math.atan2(-fz, fx); pedPose(p, true, dt);
      if (p.t <= 0 && !pedRespawn(p, false)) pedRespawn(p, true);
    }
    p.g.visible = Math.hypot(p.x - pv.x, p.z - pv.z) < 170;
  }
  for (const st of stopsAmb) { const near = Math.hypot(st.s.walk.x - pv.x, st.s.walk.z - pv.z) < 170; st.pole.visible = near; for (const f of st.figs) { f.visible = near; if (near) { f.userData.ph += dt; f.rotation.y += Math.sin(f.userData.ph * 0.4) * dt * 0.08; } } }
}
// people on a crossing are obstacles for the AI traffic (they stop for them, turning cars give way)
const pedObstacles = () => peds.filter(p => p.st === 'cross' && Math.abs(p.u) < 7.2).map(p => ({ x: p.x, z: p.z, ref: 'ped' }));

// drivers behind you lean on the horn when you sit still at a green light
function updateHonks(dt) {
  if ((honkScan -= dt) > 0) return; honkScan = 0.5;
  if (pv.speed > 0.6 || emerg > 0 || foot || drone || incident && Math.hypot(incident.x - pv.x, incident.z - pv.z) < 60) { for (const a of traffic.cars) a.blockT = 0; return; }
  const fx = Math.cos(pv.h), fz = -Math.sin(pv.h);
  for (const a of traffic.cars) {
    if (a.asleep || a.phase !== 'road' || a.speed > 0.5) { a.blockT = 0; continue; }
    const rx = pv.x - a.x, rz = pv.z - a.z, ah = rx * fx + rz * fz, lat = Math.abs(rx * fz - rz * fx);
    if (ah < 3 || ah > 16 || lat > 1.8 || Math.cos(a.h - pv.h) < 0.85 || traffic.lightFor(a) !== 'Green' || a.greenT < 1.5) { a.blockT = 0; continue; }
    a.blockT = (a.blockT || 0) + 0.5;
    if (a.blockT >= 3 && (a.honkNext ?? 0) <= a.blockT) { a.honkNext = a.blockT + 3.5 + rnd() * 2; audio.carHorn(a.blockT > 9 ? 1.1 : 0.45, ah); if (a.blockT > 9 && !a.told) { a.told = 1; toast('The driver behind you is losing patience 📯', 1.6); } }
  }
}
// other drivers make mistakes now and then: brake-checks, drifting out of lane, running a red, dozing at a green
const MISTAKES = [];
function updateMistakes(dt) {
  for (let k = MISTAKES.length - 1; k >= 0; k--) {
    const m = MISTAKES[k], a = m.a; m.t -= dt;
    if (m.kind === 'drift' && m.t < 1.6) a.dodge = 0;
    if (m.kind === 'red' && (a.i + ',' + a.j + ',' + a.d) !== m.seg && a.phase === 'road') m.t = 0;
    if (m.t <= 0) { if (m.kind === 'red') a.rogue = false; if (m.kind === 'drift') { a.dodge = 0; a.noBlink = false; } if (m.kind === 'doze') a.react = m.react; MISTAKES.splice(k, 1); }
  }
  if ((mistakeT -= dt) > 0 || !city.grid) return; mistakeT = 18 + rnd() * 22;
  const fx = Math.cos(pv.h), fz = -Math.sin(pv.h);
  const near = traffic.cars.filter(a => !a.asleep && !a.rogue && !a.stalled && !a.pulled && a.phase === 'road' && !(work && work.a === a) && !(incident && (a === incident.ai || a === incident.ai2)) && !MISTAKES.some(m => m.a === a) && (() => { const rx = a.x - pv.x, rz = a.z - pv.z, d = Math.hypot(rx, rz); return d > 15 && d < 110 && (rx * fx + rz * fz) > -40; })());
  if (!near.length) return;
  const a = pick(near), kind = pick(['brake', 'drift', 'drift', 'red', 'doze']);
  if (kind === 'brake' && a.speed > 6) { a.wait = 1.2 + rnd(); MISTAKES.push({ a, kind, t: 3 }); }
  else if (kind === 'drift' && a.speed > 6) { a.dodge = 0.75; a.noBlink = true; MISTAKES.push({ a, kind, t: 4 }); }
  else if (kind === 'red' && a.len - a.s > 25) { a.rogue = true; MISTAKES.push({ a, kind, t: 25, seg: a.i + ',' + a.j + ',' + a.d }); }
  else if (kind === 'doze') { MISTAKES.push({ a, kind, t: 40, react: a.react }); a.react = 4.5 + rnd() * 2; }
}
// police chase passing through: a fleeing car and a patrol car on its tail, sirens heard across town
function updateChase(dt) {
  if (!city.grid) return;
  if (!chase) {
    if ((chaseT -= dt) > 0 || flowPost || (work && work.kind === 'stolen') || incident && incident.junc) return; chaseT = 160 + rnd() * 140;
    const cand = traffic.cars.filter(a => !a.asleep && a.phase === 'road' && !a.rogue && !a.stalled && !a.pulled && !(work && work.a === a) && !(incident && (a === incident.ai || a === incident.ai2)) && (() => { const d = Math.hypot(a.x - pv.x, a.z - pv.z); return d > 110 && d < 230; })() && a.s > 20);
    if (!MODELS.sentinel) { ensureModel('sentinel').catch(() => {}); chaseT = 5; return; }
    if (!cand.length) { chaseT = 10; return; }
    const r = pick(cand), keep = { cruise: r.cruise, style: r.style };
    r.trail = {}; r.rogue = true; r.cruise = 23; r.style = 1.45;
    const c = traffic.spawnBehind('sentinel', r, 20); if (!c) { r.trail = null; r.rogue = false; Object.assign(r, keep); return; }
    c.follow = r; c.rogue = true; c.cruise = 22.5; c.chaser = true;
    chase = { r, c, keep, t: 0, close: 0, done: 0 };
    rsay('Dispatch', `All units, ${pick(STREETS)}: vehicle failing to stop, patrol in pursuit.`, { always: 1 });
    toast('🚨 Police chase nearby: listen for the sirens', 2.2);
    return;
  }
  const { r, c } = chase; chase.t += dt;
  c.v.flash && c.v.flash(blinkClock);
  // traffic ahead of the chase pulls over
  for (const car of [r, c]) { if (car.pulled) continue; const fx = Math.cos(car.h), fz = -Math.sin(car.h); for (const a of traffic.cars) { if (a === r || a === c || a.asleep) continue; const rx = a.x - car.x, rz = a.z - car.z, ah = rx * fx + rz * fz; if (car === c && ah > 4 && ah < 55 && Math.abs(rx * fz - rz * fx) < 9) a.yieldT = 2; } }
  const dC = Math.hypot(c.x - camera.position.x, c.z - camera.position.z), cr = new THREE.Vector3(); camera.getWorldDirection(cr);
  const rgt = { x: -cr.z, z: cr.x }, pan = ((c.x - camera.position.x) * rgt.x + (c.z - camera.position.z) * rgt.z) / Math.max(1, dC);
  audio.farSiren(!chase.done || chase.done > 0, Math.pow(Math.max(0, 1 - dC / 420), 2) * 0.1, pan);
  // police on duty can help: get close with your lights on to box the runner in
  const dr = Math.hypot(r.x - pv.x, r.z - pv.z);
  if (!chase.done && emerg > 0 && (duty === 'patrol' || duty === 'police') && dr < 14) { chase.close += dt; if (chase.close > 4) { chase.done = 8; r.rogue = false; r.pulled = true; r.cruise = 0; c.vcap = 0; const pay = Math.round(300 * careerPay(duty === 'patrol' ? 'patrol' : 'police')); if (!S.sandbox) save.money += pay; persist(); audio.chime(); toast(`✔ Runner boxed in! +$${pay}`, 2.2); rsay('Dispatch', 'Suspect stopped, good work. Units can resume.', { always: 1 }); } }
  if (chase.done) chase.done = Math.max(0.001, chase.done - dt);
  const far = dr > 420 && Math.hypot(c.x - pv.x, c.z - pv.z) > 420;
  if (chase.t > 75 || far || (chase.done && chase.done <= 0.01)) endChase();
}
function endChase() {
  if (!chase) return; const { r, c, keep } = chase;
  r.rogue = false; r.trail = null; r.pulled = false; Object.assign(r, keep); traffic.remove(c);
  audio.farSiren(false); chase = null;
}
// evening rush hour: extra cars on the grid
function rushExtra() {
  if (!city.grid || flowPost || city.track) return;
  const h = tod, want = h > 16.2 && h < 18.9 ? Math.round(traffic.base * 0.45) : h > 7.2 && h < 9.6 ? Math.round(traffic.base * 0.2) : 0;
  const have = traffic.cars.length - traffic.base - (chase ? 1 : 0);
  if (have < want) { traffic.add(Math.min(4, want - have)); if (want - have > 4 && h > 16.2 && h < 16.5) toast('🚗 Evening rush hour: the streets are filling up', 2); }
  else if (have > want && !chase) { const extra = traffic.cars.slice(traffic.base).filter(a => !a.rogue && !a.pulled && !a.stalled && !(work && work.a === a) && !(incident && (a === incident.ai || a === incident.ai2)) && Math.hypot(a.x - pv.x, a.z - pv.z) > 170); if (extra.length) traffic.remove(extra[0]); }
}
function updateLife(dt) {
  if (city.track) return;
  if (!lifeInit) lifeSetup();
  pedWarnT -= dt;
  updatePeds(dt);
  if (city.grid) { updateHonks(dt); updateMistakes(dt); updateChase(dt); }
}

// ---------------- replay of the last 15 seconds (TV cameras)
const RP = { buf: [], t: 0, on: false, i: 0, cam: null, camT: 0 };
function recordReplay(dt) {
  if (RP.on) return; RP.t += dt; if (RP.t < 0.05) return; RP.t = 0;
  const su = pv.sus || { z: 0, p: 0, r: 0 };
  RP.buf.push([pv.x, pv.z, pv.h, pv.steer, pv.spin, su.z, su.p, su.r, pv.speed]); if (RP.buf.length > 300) RP.buf.shift();
}
function startReplay() {
  if (RP.buf.length < 40 || foot) { toast('Nothing to replay yet', 1); return; }
  closeCard(); RP.on = true; RP.i = 0; RP.cam = null; paused = true; RP.save = [pv.x, pv.z, pv.h]; toast('▶ Replay · tap or press Y to stop', 1.6);
}
function stopReplay() { if (!RP.on) return; RP.on = false; paused = false; [pv.x, pv.z, pv.h] = RP.save; camSnap = true; }
function stepReplay(dt) {
  RP.i += dt * 20; const k = Math.floor(RP.i); if (k >= RP.buf.length - 1) { stopReplay(); return; }
  const f = RP.buf[k], ud = player.userData; pv.x = f[0]; pv.z = f[1]; pv.h = f[2];
  player.position.set(f[0], player.position.y, f[1]); player.rotation.y = f[2]; ud.body.position.y = f[5]; ud.body.rotation.z = f[6]; ud.body.rotation.x = f[7];
  const Z = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion();
  for (const [kk, p] of Object.entries(ud.pivots)) { if (kk[0] === 'F') p.rotation.y = f[3] * pv.spec.lock * 0.8; if (p.wheel) { q.setFromAxisAngle(Z, -f[4]); p.wheel.quaternion.copy(q).multiply(p.base); } }
  RP.camT -= dt;
  if (!RP.cam || RP.camT <= 0 || Math.hypot(RP.cam.x - f[0], RP.cam.z - f[1]) > 60) {   // new trackside camera ahead of the car
    const ahead = RP.buf[Math.min(RP.buf.length - 1, k + 50)], side = (k / 50 | 0) % 2 ? 1 : -1, dx = ahead[0] - f[0], dz = ahead[1] - f[1], L = Math.hypot(dx, dz) || 1;
    RP.cam = { x: ahead[0] + -dz / L * 7 * side, z: ahead[1] + dx / L * 7 * side, y: 1.4 + rnd() * 2.5 }; RP.camT = 3.5;
  }
  camera.position.set(RP.cam.x, RP.cam.y, RP.cam.z); camera.lookAt(f[0], 0.8, f[1]);
  camera.fov = clamp(18 + Math.hypot(RP.cam.x - f[0], RP.cam.z - f[1]) * 0.5, 18, 60); camera.updateProjectionMatrix();
}

// ---------------- performance: fps meter and automatic resolution scaling
const fpsEl = document.createElement('div'); fpsEl.id = 'fps'; document.body.appendChild(fpsEl);
const PERF = { n: 0, acc: 0, low: 0, scale: 1 };
function updatePerf(dt) {
  PERF.n++; PERF.acc += dt; if (PERF.acc < 1) return;
  const fps = PERF.n / PERF.acc; PERF.n = 0; PERF.acc = 0;
  fpsEl.style.display = S.fps ? 'block' : 'none'; if (S.fps) fpsEl.textContent = Math.round(fps) + ' fps · ' + Math.round(PERF.scale * 100) + '%';
  if (S.autoRes === false) return;
  PERF.low = fps < 27 ? PERF.low + 1 : fps > 50 ? PERF.low - 1 : PERF.low;
  if (PERF.low >= 5 && PERF.scale > 0.6) { PERF.scale = Math.max(0.6, PERF.scale - 0.1); PERF.low = 0; applyRes(); toast('Lowered resolution to keep it smooth', 1.2); }
  else if (PERF.low <= -12 && PERF.scale < 1) { PERF.scale = Math.min(1, PERF.scale + 0.1); PERF.low = 0; applyRes(); }
}
function applyRes() { renderer.setPixelRatio(PERF.base * PERF.scale); renderer.setSize(innerWidth, innerHeight, false); }

// ---------------- night glow: halos on traffic head/tail lights and street lamps
const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
const GLOWN = 4 * 40, glowArr = new Float32Array(GLOWN * 3), glowCol = new Float32Array(GLOWN * 3), glowGeo = new THREE.BufferGeometry();
glowGeo.setAttribute('position', new THREE.BufferAttribute(glowArr, 3)); glowGeo.setAttribute('color', new THREE.BufferAttribute(glowCol, 3));
const glowPts = new THREE.Points(glowGeo, new THREE.PointsMaterial({ size: 1.3, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
glowPts.frustumCulled = false; scene.add(glowPts);
let lampGlow = null;
function buildLampGlow() {
  const pts = [];
  scene.traverse(o => { if (o.isMesh && /M_Lamp_Emissive/.test(o.material.name)) { if (o.isInstancedMesh) { const m = new THREE.Matrix4(), v = new THREE.Vector3(); o.geometry.computeBoundingBox(); const c = o.geometry.boundingBox.getCenter(new THREE.Vector3()); for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); v.copy(c).applyMatrix4(m).applyMatrix4(o.matrixWorld); pts.push(v.x, v.y, v.z); } } else { const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()); pts.push(c.x, c.y, c.z); } } });
  if (!pts.length) return;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  lampGlow = new THREE.Points(g, new THREE.PointsMaterial({ size: 3.2, map: glowTex, color: 0xffd9a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })); lampGlow.frustumCulled = false; scene.add(lampGlow);
}
function updateGlow() {
  const k = clamp((night - 0.25) * 2, 0, 1) * (S.quality === 0 ? 0 : 1);
  glowPts.material.opacity = k * 0.9; if (lampGlow) lampGlow.material.opacity = k * 0.55;
  if (k <= 0) return;
  let n = 0; const add = (x, y, z, r, g, b) => { if (n >= GLOWN) return; glowArr[n * 3] = x; glowArr[n * 3 + 1] = y; glowArr[n * 3 + 2] = z; glowCol[n * 3] = r; glowCol[n * 3 + 1] = g; glowCol[n * 3 + 2] = b; n++; };
  for (const a of traffic.cars) {
    if (a.asleep || !a.v.root.visible || Math.abs(a.x - pv.x) > 180 || Math.abs(a.z - pv.z) > 180) continue;
    const g = a.v.geo, c = Math.cos(a.h), s = -Math.sin(a.h), rx = -s, rz = c, hw = g.halfW * 0.72, br = a.braking ? 1 : 0.45;
    for (const sd of [-1, 1]) { add(a.x + c * (g.halfL - 0.1) + rx * hw * sd, 0.72, a.z + s * (g.halfL - 0.1) + rz * hw * sd, 1, 0.95, 0.8); add(a.x - c * (g.halfL - 0.05) + rx * hw * sd, 0.85, a.z - s * (g.halfL - 0.05) + rz * hw * sd, br, 0.04 * br, 0.02 * br); }
  }
  glowGeo.setDrawRange(0, n); glowGeo.attributes.position.needsUpdate = true; glowGeo.attributes.color.needsUpdate = true;
}

// ================================================================== v7: junction jams, bus routes, driving school, walking joystick
// ---------------- junction jams: the signals fail at a busy crossroads and traffic police run it by hand
const JDIR = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const jKey = d => d[0] + ',' + d[1];
function junctionApproaches(i, j) { return JDIR.filter(d => { const a = i - d[0], b = j - d[1]; return a >= 0 && b >= 0 && a <= N && b <= N; }); }
function spawnJunctionJam() {
  if (!city.grid || !traffic.queueAt || traffic.junc) return false;
  const want = rnd() < 0.2 ? 2 : rnd() < 0.45 ? 3 : 4;          // corner, edge or full crossroads
  let pickN = null;
  for (let k = 0; k < 80 && !pickN; k++) {
    const i = Math.floor(rnd() * (N + 1)), j = Math.floor(rnd() * (N + 1)), c = nodePos(i, j), d = Math.hypot(c.x - pv.x, c.z - pv.z);
    if (d > 150 && d < 720 && junctionApproaches(i, j).length === want) pickN = [i, j, c];
  }
  if (!pickN) return false;
  const [i, j, c] = pickN, ap = junctionApproaches(i, j), d0 = ap[0];
  const J = { i, j, go: new Set(), passed: {}, mode: 'out', t: 0, ap };
  traffic.junc = J;
  const K = KINDS.find(k => k.k === 'junction');
  const I = { junc: J, x: c.x, z: c.z, h: Math.atan2(-d0[1], d0[0]), K, kind: K.name, steps: K.steps.slice(), step: 0, stepT: 0, hold: 0, prog: 0, req: {}, units: [], objs: [], debris: [], t: 0, pen: 0, street: pick(STREETS) + ' & ' + pick(STREETS), injured: false, player: duty === 'police', autoT: 50 + rnd() * 40, sides: ap.length };
  // flashing amber heads over the junction so the failure is visible from a distance
  const am = new THREE.MeshBasicMaterial({ color: 0xffa000, toneMapped: false });
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), am); m.position.set(c.x + sx * 8.5, 5.4, c.z + sz * 8.5); scene.add(m); I.objs.push(m); }
  I.amber = am; buildTower(I);
  incident = I; feedJunction(I, 5);
  if (duty === 'police') {
    gpsTarget = new THREE.Vector3(c.x, 0, c.z);
    rsay('Dispatch', `${num(ME())}, traffic signals are out at ${I.street}. It's gridlocked on ${ap.length} sides, take it by hand.`, { always: 1 });
    later(2.5, ME(), `${ME()} copies, en route to the junction.`, { me: 1, always: 1 });
    toast(`🚦 Dispatch: signals out, ${ap.length}-way gridlock at ${I.street}. Follow the GPS.`, 3); audio.chime();
  } else toast(`⚠ Traffic alert: signals out at ${I.street}, heavy jam. Call it in on your phone (P).`, 2.6);
  return true;
}
// pull cars from far away into the queues on each approach
function feedJunction(I, per) {
  const J = I.junc; if (!J) return;
  const pool = traffic.cars.filter(a => !a.asleep && !a.stalled && !a.rogue && !a.pulled && !a.towedBy && !(work && work.a === a) && a.phase === 'road' && Math.hypot(a.x - pv.x, a.z - pv.z) > 190 && Math.hypot(a.x - I.x, a.z - I.z) > 190);
  for (const d of J.ap) {
    const onSeg = traffic.cars.filter(a => a.phase === 'road' && a.i === J.i - d[0] && a.j === J.j - d[1] && a.d[0] === d[0] && a.d[1] === d[1]).length;
    for (let k = 0; k < per && pool.length; k++) { const a = pool.pop(); if (!traffic.queueAt(a, J.i, J.j, d, onSeg + k)) { pool.push(a); break; } }
  }
}
function junctionQueues(J) {
  const q = {}; J.ap.forEach(d => q[jKey(d)] = 0);
  for (const a of traffic.cars) if (!a.asleep && a.phase === 'road' && a.i + a.d[0] === J.i && a.j + a.d[1] === J.j && a.len - a.s < 70 && a.speed < 1) q[jKey(a.d)] = (q[jKey(a.d)] || 0) + 1;
  return q;
}
const jNeed = I => 4 + I.sides * 3;
const jPassed = J => Object.values(J.passed).reduce((a, b) => a + b, 0);
function junctionDone(I) { const J = I.junc, q = junctionQueues(J); return jPassed(J) >= jNeed(I) && J.ap.every(d => (J.passed[jKey(d)] || 0) >= 2 || q[jKey(d)] === 0); }
function updateJunction(I, dt) {
  const J = I.junc; J.t += dt;
  if (I.amber) I.amber.color.set(Math.floor(J.t * 2) % 2 ? 0x2a1a00 : 0xffa000);
  if (J.mode === 'out') {   // nobody in charge: a slow all-way-stop crawl that builds a real jam
    J.go.clear(); const slot = Math.floor(J.t / 7) % J.ap.length; if (J.t % 7 < 1.6) J.go.add(jKey(J.ap[slot]));
  }
  // two cars from different sides meeting in the box = near miss
  const box = traffic.cars.filter(a => a.phase === 'turn' && a.plan && a.plan.bi === J.i && a.plan.bj === J.j && a.jFrom);
  J.busy = new Set(box.filter(a => a.speed > 0.3).map(a => a.jFrom));
  for (let x = 0; x < box.length; x++) for (let y = x + 1; y < box.length; y++) {
    const A = box[x], B = box[y]; if (A.jFrom === B.jFrom || A.squeeze > 0 || B.squeeze > 0) continue;
    if (Math.hypot(A.x - B.x, A.z - B.z) < 2.8 && (J.nearT || 0) <= 0) {
      J.nearT = 5; if (J.mode === 'manual' && I.player) { I.pen += 1; toast('⚠ Near miss in the junction! Stop one side before you let the other go.', 2.2); }
      audio.distantHorn(); setTimeout(() => audio.distantHorn(), 280);
    }
  }
  J.nearT = (J.nearT || 0) - dt;
  const q = junctionQueues(J); I.jq = q;
  if (J.mode === 'manual' && I.player) for (const d of J.ap) { const k = jKey(d); if (q[k] > 4 && !J.go.has(k) && ((J.honk ||= {})[k] = (J.honk[k] || 0) - dt) <= 0) { J.honk[k] = 10 + rnd() * 6; audio.distantHorn(); } }
}
function endJunction(I) { if (I && I.junc && traffic.junc === I.junc) traffic.junc = null; }
// ---------------- patrol drone: rides in the Vigil's roof carrier, launch when stopped, fly it from the car
let drone = null, droneSnd = null;
const DRONE = { vmax: 24, boost: 38, vz: 10, range: 650, bat: 300 };
const droneIn = { up: 0, down: 0 };
const droneHudEl = document.createElement('div'); droneHudEl.id = 'droneHud'; document.body.appendChild(droneHudEl);
for (const [k, key] of [['dup', 'up'], ['ddn', 'down']]) {
  const el = document.getElementById('ctl-' + k);
  el.addEventListener('pointerdown', e => { if (editMode) return; e.preventDefault(); el.setPointerCapture(e.pointerId); droneIn[key] = 1; el.classList.add('on'); });
  const off = () => { droneIn[key] = 0; el.classList.remove('on'); };
  el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off);
}
bindHold('drone', () => drone ? recallDrone() : launchDrone());
addEventListener('keydown', e => { if (e.code === 'KeyX' && !e.repeat && player) drone ? recallDrone() : launchDrone(); });
const droneNear = (I, r) => !!(drone && drone.phase !== 'lift' && Math.hypot(drone.x - I.x, drone.z - I.z) < r);
function droneDock() { let d = null; player && player.traverse(o => { if (!d && o.name && o.name.endsWith('_DroneDock')) d = o; }); return d; }
function prepDrone(m) {
  const u = { rot: [], blur: [] };
  m.traverse(o => {
    const n = o.name || '';
    if (/Drone_Rotor_\d/.test(n)) u.rot.push(o);
    else if (/Drone_Blur_\d/.test(n)) { u.blur.push(o); o.traverse(c => { if (c.material) { c.material = c.material.clone(); c.material.transparent = true; c.material.depthWrite = false; c.material.opacity = 0; } }); }
    else if (n === 'Drone_LED_R') u.R = o; else if (n === 'Drone_LED_B') u.B = o; else if (n === 'Drone_LED_W') u.W = o; else if (n === 'Drone_Cam') u.cam = o;
    if (o.isMesh) { o.castShadow = S.quality > 0; }
  });
  m.userData.d = u; m.scale.setScalar(1.3); return m;
}
function mountDrone() {
  const dk = droneDock(); player.userData.dock = dk; player.userData.droneMesh = null;
  if (!dk) return;
  dk.visible = false;
  ensureModel('drone').then(g => {
    if (player.userData.dock !== dk || drone) return;
    const m = prepDrone(g.scene.clone(true)); m.position.copy(dk.position); dk.parent.add(m); player.userData.droneMesh = m;
    const u = m.userData.d; u.blur.forEach(b => b.visible = false); updateFootControls();
  }).catch(() => {});
}
const dockWorld = () => { const v = new THREE.Vector3(); (player.userData.dock || player).getWorldPosition(v); return v; };
function launchDrone() {
  if (drone) return;
  const m = player.userData.droneMesh;
  if (!m) { toast('No drone on this car. The Brannock Vigil (traffic police) carries one.', 2.4); return; }
  if (foot) { toast('Get back in the car to fly the drone', 1.6); return; }
  if (pv.speed > 1) { toast('Stop the car to launch the drone', 1.4); return; }
  const wp = new THREE.Vector3(); m.getWorldPosition(wp);
  m.parent.remove(m); scene.add(m); m.position.copy(wp);
  drone = { m, x: wp.x, y: wp.y, z: wp.z, vx: 0, vy: 0, vz: 0, h: pv.h, cy: pv.h, rpm: 0, t: 0, phase: 'lift', bat: Math.min(1, (save.droneBat ?? 1)), p: 0, r: 0, boostT: 0, warn: 0 };
  pv.vx = pv.vz = 0; cruise = 0; look.yaw = 0; look.pitch = 0;
  droneSound(true); audio.click();
  toast('🛸 Drone up! Joystick flies, ▲ ▼ height, drag to look, push the stick all the way for boost.', 3.4);
  camSnap = true; updateFootControls();
}
function recallDrone() { if (!drone || drone.phase === 'home') return; drone.phase = 'home'; toast('Drone returning to the car…', 1.6); }
function dockDrone() {
  const d = drone, dk = player.userData.dock; if (!d) return;
  scene.remove(d.m); d.m.position.copy(dk.position); d.m.rotation.set(0, 0, 0); dk.parent.add(d.m);
  const u = d.m.userData.d; u.blur.forEach(b => b.visible = false); [u.R, u.B, u.W].forEach(o => o && (o.visible = true));
  save.droneBat = d.bat; drone = null; droneSound(false); audio.click(); toast('Drone docked and clamped', 1.4);
  camSnap = true; updateFootControls();
}
function droneHold() { pv.throttle = 0; pv.brake = 1; pv.hand = 1; pv.steer *= 0.9; }
function droneSound(on) {
  const A = audio; if (!A.ctx || !A.master) return;
  if (on && !droneSnd) {
    const c = A.ctx, o1 = c.createOscillator(), o2 = c.createOscillator(), o3 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o1.type = 'sawtooth'; o2.type = 'sawtooth'; o3.type = 'triangle'; o1.frequency.value = 160; o2.frequency.value = 164; o3.frequency.value = 80;
    f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 0.6; g.gain.value = 0;
    [o1, o2, o3].forEach(o => { o.connect(f); o.start(); }); f.connect(g); g.connect(A.master);
    droneSnd = { o1, o2, o3, f, g };
  }
  if (!on && droneSnd) { const s = droneSnd, t = A.ctx.currentTime; s.g.gain.setTargetAtTime(0, t, 0.25); setTimeout(() => { try { s.o1.stop(); s.o2.stop(); s.o3.stop(); } catch (e) { /* stopped */ } }, 1500); droneSnd = null; }
}
function droneBlocked(x, z, y) {   // inside a building footprint, below its roof
  for (const b of city.boxes) if (x > b.minX - 0.5 && x < b.maxX + 0.5 && z > b.minZ - 0.5 && z < b.maxZ + 0.5 && y < (b.h ?? 14) + 0.5) return b;
  return null;
}
function updateDrone(dt) {
  const d = drone, k = input.keys, dw = dockWorld(); d.t += dt;
  let tvx = 0, tvy = 0, tvz = 0;
  if (d.phase === 'lift') { tvy = 3.2; if (d.y > dw.y + 2.6) d.phase = 'fly'; }
  else if (d.phase === 'home') {
    const hx = dw.x - d.x, hz = dw.z - d.z, hd = Math.hypot(hx, hz), above = dw.y + (hd > 1 ? 4 : 0) - d.y;
    const sp = Math.min(DRONE.vmax, hd * 1.6 + 0.3);
    tvx = hd > 0.05 ? hx / hd * sp : 0; tvz = hd > 0.05 ? hz / hd * sp : 0;
    tvy = clamp(above * 1.8, -4, DRONE.vz);
    if (hd < 1 && d.y > dw.y + 2.5) tvy = -3.5;
    if (hd < 0.12 && Math.abs(d.y - dw.y) < 0.1) { dockDrone(); return; }
    if (hd < 1.2) { d.x += hx * Math.min(1, dt * 4); d.z += hz * Math.min(1, dt * 4); }
  } else {
    let jx = joy.x, jy = joy.y;
    jy += (k.ArrowUp || k.KeyW ? 1 : 0) - (k.ArrowDown || k.KeyS ? 1 : 0); jx += (k.ArrowRight || k.KeyD ? 1 : 0) - (k.ArrowLeft || k.KeyA ? 1 : 0);
    const mag = Math.min(1, Math.hypot(jx, jy)); if (mag > 1e-3 && Math.hypot(jx, jy) > 1) { const n = Math.hypot(jx, jy); jx /= n; jy /= n; }
    d.boostT = mag > 0.92 ? d.boostT + dt : 0;
    const vmax = d.boostT > 0.6 ? DRONE.boost : DRONE.vmax, cy = d.cy;
    const mx = Math.cos(cy) * jy + Math.sin(cy) * jx, mz = -Math.sin(cy) * jy + Math.cos(cy) * jx;
    tvx = mx * vmax; tvz = mz * vmax;
    tvy = ((droneIn.up || k.KeyR || k.Space ? 1 : 0) - (droneIn.down || k.KeyF || k.KeyC ? 1 : 0)) * DRONE.vz;
    const far = Math.hypot(d.x - dw.x, d.z - dw.z);
    if (far > DRONE.range) { const ux = (dw.x - d.x) / far, uz = (dw.z - d.z) / far, out = tvx * -ux + tvz * -uz; if (out > 0) { tvx += ux * out; tvz += uz * out; } if ((d.warn -= dt) <= 0) { d.warn = 3; toast('📡 Signal edge: the drone can\'t go further from the car', 1.6); } }
    if (d.bat < 0.1) { d.phase = 'home'; toast('🔋 Drone battery low, coming home', 2); }
  }
  const ka = Math.min(1, dt * (d.phase === 'fly' ? 2.4 : 3.5));
  d.vx += (tvx - d.vx) * ka; d.vz += (tvz - d.vz) * ka; d.vy += (tvy - d.vy) * Math.min(1, dt * 3);
  d.bat = Math.max(0, d.bat - dt / DRONE.bat * (1 + Math.hypot(d.vx, d.vz) / 60));
  // move with collisions: ground and buildings
  let nx = d.x + d.vx * dt, nz = d.z + d.vz * dt, ny = d.y + d.vy * dt;
  if (d.phase !== 'home') {
    if (droneBlocked(nx, d.z, ny)) { nx = d.x; d.vx *= -0.2; }
    if (droneBlocked(nx, nz, ny)) { nz = d.z; d.vz *= -0.2; }
    if (droneBlocked(nx, nz, ny)) { ny = d.y; d.vy = Math.max(0, d.vy); }
  }
  const gy = city.groundY(nx, nz) + 0.3; if (ny < gy && d.phase !== 'home') { ny = gy; d.vy = Math.max(0, d.vy); }
  ny = Math.min(ny, 140);
  d.x = nx; d.z = nz; d.y = ny;
  // heading follows travel when moving, else the camera
  const sp = Math.hypot(d.vx, d.vz), th = sp > 2.5 ? Math.atan2(-d.vz, d.vx) : d.cy;
  d.h += wrapA(th - d.h) * Math.min(1, dt * 3);
  const fx = Math.cos(d.h), fz = -Math.sin(d.h), along = d.vx * fx + d.vz * fz, lat = d.vx * -fz + d.vz * fx;
  d.p += (-clamp(along / DRONE.boost, -1, 1) * 0.42 - d.p) * Math.min(1, dt * 5);
  d.r += (clamp(lat / DRONE.boost, -1, 1) * 0.38 - d.r) * Math.min(1, dt * 5);
  // look: rotor spin, blur discs, strobes, hover bob
  const u = d.m.userData.d, thrust = 0.55 + Math.min(1, sp / DRONE.boost) * 0.35 + Math.max(0, d.vy) / DRONE.vz * 0.25;
  d.rpm += ((d.phase === 'lift' && d.t < 0.6 ? d.t / 0.6 : 1) * thrust * 160 - d.rpm) * Math.min(1, dt * 4);
  u.rot.forEach((r, i) => { r.rotation.y += (i % 2 ? -1 : 1) * d.rpm * dt; });
  u.blur.forEach(b => { b.visible = d.rpm > 30; b.traverse(c => { if (c.material) c.material.opacity = clamp((d.rpm - 30) / 200, 0, 0.35); }); });
  const st = (d.t * 3) % 1; if (u.R) u.R.visible = st < 0.25 || (st > 0.5 && st < 0.6); if (u.B) u.B.visible = (st > 0.25 && st < 0.5) || st > 0.75;
  d.m.position.set(d.x, d.y + Math.sin(d.t * 2.3) * 0.03, d.z);
  d.m.rotation.order = 'YZX'; d.m.rotation.set(d.r, d.h, d.p);
  if (droneSnd) { const t = audio.ctx.currentTime, f = 140 + d.rpm * 0.9 + sp * 1.5; droneSnd.o1.frequency.setTargetAtTime(f, t, 0.08); droneSnd.o2.frequency.setTargetAtTime(f * 1.025, t, 0.08); droneSnd.o3.frequency.setTargetAtTime(f / 2, t, 0.08); droneSnd.g.gain.setTargetAtTime(0.05 + Math.min(0.08, d.rpm / 2000), t, 0.1); }
  const dist = Math.hypot(d.x - dw.x, d.z - dw.z), alt = d.y - city.groundY(d.x, d.z), kmh = Math.hypot(sp, d.vy) * 3.6;
  droneHudEl.innerHTML = `🛸 <b>DRONE</b> · ${Math.round(kmh)} km/h${d.boostT > 0.6 ? ' <b>BOOST</b>' : ''} · alt ${Math.round(alt)} m · ${Math.round(dist)} m from car · <span class="${d.bat < 0.2 ? 'lo' : ''}">🔋 ${Math.round(d.bat * 100)}%</span>`;
}
function droneCamera(dt) {
  const d = drone;
  if (look.id === null && look.yaw) { d.cy += look.yaw; look.yaw = 0; }
  const yaw = d.cy + look.yaw; let pos, tgt;
  if (camMode === 2) {   // gimbal camera
    pos = new THREE.Vector3(d.x + Math.cos(d.h) * 0.2, d.y + 0.05, d.z - Math.sin(d.h) * 0.2);
    tgt = pos.clone().add(new THREE.Vector3(Math.cos(yaw), -0.3 - look.pitch, -Math.sin(yaw)));
  } else {
    const D = camMode === 1 ? 9 : 3.6, H = camMode === 1 ? 3.5 : 1.0;
    pos = new THREE.Vector3(d.x - Math.cos(yaw) * D, d.y + H + look.pitch * 5, d.z + Math.sin(yaw) * D);
    pos.y = Math.max(pos.y, city.groundY(pos.x, pos.z) + 0.6);
    tgt = new THREE.Vector3(d.x + Math.cos(yaw) * 2, d.y + 0.3, d.z - Math.sin(yaw) * 2);
  }
  const k = camSnap ? 1 : 1 - Math.exp(-dt * 12); camSnap = false;
  camPos.lerp(pos, k); camLook.lerp(tgt, 1 - Math.exp(-dt * 18)); camera.position.copy(camPos); camera.lookAt(camLook);
  camera.fov += (60 + Math.min(14, Math.hypot(d.vx, d.vz) * 0.35) - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix();
}

// ---------------- control tower on the corner signal pole of a junction you run by hand
const TOWER_H = 6.2;
function buildTower(I) {
  const c = new THREE.Vector3(I.x, 0, I.z), t = { x: c.x + 10.2, z: c.z + 10.2, c }, g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x5c636c, metalness: 0.7, roughness: 0.4 }), yel = new THREE.MeshStandardMaterial({ color: 0xf2b51a, roughness: 0.6 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, TOWER_H, 10), metal); pole.position.y = TOWER_H / 2; g.add(pole);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.18, 2.6), metal); deck.position.y = TOWER_H; g.add(deck);
  for (const [w, d, x, z] of [[2.6, 0.06, 0, 1.27], [2.6, 0.06, 0, -1.27], [0.06, 2.6, 1.27, 0], [0.06, 2.6, -1.27, 0]]) { const rl = new THREE.Mesh(new THREE.BoxGeometry(w, 0.07, d), yel); rl.position.set(x, TOWER_H + 1.0, z); g.add(rl); }
  for (const [x, z] of [[1.27, 1.27], [1.27, -1.27], [-1.27, 1.27], [-1.27, -1.27]]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.0, 0.07), yel); p.position.set(x, TOWER_H + 0.5, z); g.add(p); }
  for (let y = 0.4; y < TOWER_H; y += 0.42) { const rung = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.04), yel); rung.position.set(0, y, 0.24); g.add(rung); }
  const desk = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.5), new THREE.MeshStandardMaterial({ color: 0x23303f, roughness: 0.5 })); desk.position.set(-0.6, TOWER_H + 0.55, -0.6); g.add(desk);
  g.position.set(t.x, 0, t.z); scene.add(g); I.objs.push(g); I.tower = t;
}
function towerLabel() {
  const I = incident; if (!foot || !I || !I.tower || !I.junc || duty !== 'police') return null;
  if (foot.tower) return 'CLIMB DOWN ▼';
  return Math.hypot(foot.x - I.tower.x, foot.z - I.tower.z) < 4 && (curStep() === 'junction') ? 'CLIMB TOWER ▲' : null;
}
function toggleTower() {
  const I = incident;
  if (foot.tower) { foot.x = foot.tower.x - 1.2; foot.z = foot.tower.z - 1.2; foot.h = foot.cy; foot.tower = null; foot.tcy = undefined; toast('Back on the street', 1); }
  else { const t = I.tower; foot.tower = t; foot.x = t.x; foot.z = t.z; foot.cy = Math.round((Math.atan2(-(t.c.z - t.z), t.c.x - t.x) + Math.PI / 4) / (Math.PI / 2)) * (Math.PI / 2); foot.tcy = foot.cy; look.yaw = 0; toast('🗼 On the control tower: the whole junction below you. Drag or use the joystick to turn the view.', 3); }
  camSnap = true; audio.click();
}
function towerOff() { if (foot && foot.tower) { foot.x = foot.tower.x - 1.2; foot.z = foot.tower.z - 1.2; foot.tower = null; foot.tcy = undefined; camSnap = true; } }

// ---------------- Traffic police 2: an endless rush-hour post at the busiest crossroads
let flowPost = false;
function spawnFlowPost() {
  if (!city.grid || !traffic.queueAt || traffic.junc) return false;
  const m = N / 2, opts = [];
  for (let i = 1; i < N; i++) for (let j = 1; j < N; j++) if (junctionApproaches(i, j).length === 4) opts.push([Math.abs(i - m) + Math.abs(j - m) + rnd() * 1.5, i, j]);
  if (!opts.length) return false;
  opts.sort((a, b) => a[0] - b[0]); const [, i, j] = opts[0], c = nodePos(i, j), ap = junctionApproaches(i, j);
  const J = { i, j, go: new Set(), passed: {}, mode: 'out', t: 0, ap }; traffic.junc = J;
  const K = KINDS.find(k => k.k === 'junction');
  const I = { junc: J, x: c.x, z: c.z, h: Math.atan2(-ap[0][1], ap[0][0]), K, kind: 'Rush-hour control', steps: ['junction'], step: 0, stepT: 0, hold: 0, prog: 0, req: {}, units: [], objs: [], debris: [], t: 0, pen: 0, street: pick(STREETS) + ' & ' + pick(STREETS), injured: false, player: true, autoT: 1e9, sides: 4, endless: true, earned: 0, paidN: 0, waitT: {} };
  const am = new THREE.MeshBasicMaterial({ color: 0xffa000, toneMapped: false });
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const mm = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), am); mm.position.set(c.x + sx * 8.5, 5.4, c.z + sz * 8.5); scene.add(mm); I.objs.push(mm); }
  I.amber = am; buildTower(I); incident = I; flowPost = true;
  traffic.add(S.quality > 1 ? 44 : S.quality > 0 ? 34 : 24);   // rush hour: extra cars in town, fed to your junction
  feedJunction(I, 8);
  gpsTarget = new THREE.Vector3(c.x, 0, c.z);
  rsay('Dispatch', `${num(ME())}, signals are down at ${I.street}, the busiest crossroads in the city. Take the post and keep it moving.`, { always: 1 });
  toast(`🚦 Traffic police 2: drive to ${I.street} (GPS), get out and run the junction. Every car through pays. It never ends.`, 3.6); audio.chime();
  return true;
}
function flowPostTick(I, dt) {
  const J = I.junc, p = jPassed(J), n = p - I.paidN;
  if (n > 0) { I.paidN = p; const e = Math.round(n * 9 * careerPay('police')); if (!S.sandbox) save.money += e; I.earned += e; if (p % 10 === 0) { persist(); careerAdd('police'); } }
  const q = I.jq || {};
  for (const d of J.ap) {           // a side left waiting too long gets angry
    const k = jKey(d); I.waitT[k] = J.go.has(k) || !q[k] ? 0 : (I.waitT[k] || 0) + dt;
    if (I.waitT[k] > 45 && q[k] > 6) { I.waitT[k] = 20; I.pen += 1; audio.distantHorn(); toast(`😡 ${povWord(povAngle(I.x - d[0] * 16, I.z - d[1] * 16, I.x, I.z)).slice(2)} side has waited too long!`, 1.8); }
  }
  I.prog = 0;
}
function endFlowPost() {
  const I = incident; flowPost = false;
  if (I && I.endless) { toast(`🚦 Post closed · ${jPassed(I.junc)} cars through · earned ${fmt(I.earned)}`, 3); resolveIncident(false); persist(); }
  traffic.trimTo(traffic.base);
}
// layout of the panel follows where you are looking: the side in front of you is the top button
function junctionPanelHTML(I) {
  const J = I.junc, C = nodePos(J.i, J.j);
  const cells = Array(9).fill('<div></div>'), q = I.jq || {};
  let busy = null, bq = 0; for (const d of J.ap) { const n = q[jKey(d)] || 0; if (n > bq) { bq = n; busy = jKey(d); } }
  const where = { 1: ['Ahead', '⬇'], 5: ['Right', '⬅'], 7: ['Behind', '⬆'], 3: ['Left', '➡'] };
  const SLOTS = [[1, 0], [5, Math.PI / 2], [7, Math.PI], [3, -Math.PI / 2]], angs = J.ap.map(d => povAngle(C.x - d[0] * 16, C.z - d[1] * 16, C.x, C.z));
  let bestP = null, bestE = 1e9;
  const perm = (left, used, acc) => { if (!left.length) { const e = acc.reduce((s, [ai, si]) => s + wrapA(angs[ai] - SLOTS[si][1]) ** 2, 0); if (e < bestE) { bestE = e; bestP = acc.slice(); } return; } const [h, ...t] = left; for (let si = 0; si < 4; si++) if (!used.has(si)) { used.add(si); acc.push([h, si]); perm(t, used, acc); acc.pop(); used.delete(si); } };
  perm(J.ap.map((_, i) => i), new Set(), []);
  const slotOf = new Map(bestP.map(([ai, si]) => [ai, SLOTS[si][0]]));
  for (const [di, d] of J.ap.entries()) {
    const cell = slotOf.get(di), k = jKey(d), go = J.go.has(k);
    cells[cell] = `<button data-side="j:${k}" class="${go ? 'go' : 'stop'}${!go && k === busy ? ' busy' : ''}"><small>${where[cell][1]} ${where[cell][0]}</small><b>${go ? '🟢 GO' : '✋ STOP'}</b><small>${q[k] || 0} waiting</small></button>`;
  }
  cells[4] = `<button data-side="j:next" class="mid nx"><small>${I.endless ? jPassed(J) + ' through · ' + fmt(I.earned || 0) : jPassed(J) + '/' + jNeed(I) + ' through'}</small><b>NEXT ▶</b><small>busiest side</small></button>`;
  cells[8] = `<button data-side="j:stop" class="mid as"><b>✋</b><small>ALL STOP</small></button>`;
  return cells.join('');
}

// ---------------- bus routes
let busLine = 0;
function busStopMesh(s) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.8, 8), new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.6, roughness: 0.4 })); pole.position.y = 1.4; g.add(pole);
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128; const x = cv.getContext('2d');
  x.fillStyle = '#1452a0'; x.fillRect(0, 0, 128, 128); x.fillStyle = '#fff'; x.font = 'bold 46px sans-serif'; x.textAlign = 'center'; x.fillText('BUS', 64, 62); x.font = 'bold 22px sans-serif'; x.fillText('STOP', 64, 100);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.6, 0.6), new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25 })); sign.position.y = 2.6; g.add(sign);
  const bench = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.08, 1.8), new THREE.MeshStandardMaterial({ color: 0x5a4a3a, roughness: 0.8 })); bench.position.set(-0.9, 0.45, 1.4); g.add(bench);
  g.position.set(s.walk.x, 0.12, s.walk.z); g.rotation.y = s.face + Math.PI / 2; scene.add(g); return g;
}
function newBusRoute() {
  const stops = []; let prev = { x: pv.x, z: pv.z };
  for (let k = 0; k < 5; k++) {
    let s, n = 0;
    do { s = city.curbSpot(rnd); n++; } while (n < 80 && (Math.hypot(s.road.x - prev.x, s.road.z - prev.z) < 150 || Math.hypot(s.road.x - prev.x, s.road.z - prev.z) > 400 || stops.some(o => Math.hypot(o.s.road.x - s.road.x, o.s.road.z - s.road.z) < 120)));
    const st = { s, name: pick(STREETS), board: 1 + Math.floor(rnd() * 6), off: k ? Math.floor(rnd() * 4) : 0, pole: busStopMesh(s), figs: [] };
    for (let p = 0; p < st.board; p++) { const f = makeFigure(pick([0x2f5f9e, 0x9e2f2f, 0x2f8a5a, 0xd0a020, 0x444444, 0x7a3e9e, 0xc9c1ad])); const t = (p - st.board / 2) * 0.75; f.position.set(s.walk.x + Math.cos(s.face + Math.PI / 2) * t, 0.12, s.walk.z - Math.sin(s.face + Math.PI / 2) * t); f.rotation.y = s.face + Math.PI; scene.add(f); st.figs.push(f); }
    stops.push(st); prev = s.road;
  }
  let acc = 0, p0 = { x: pv.x, z: pv.z }; for (const st of stops) { acc += Math.hypot(st.s.road.x - p0.x, st.s.road.z - p0.z) / 7.5 + 28; st.due = acc; p0 = st.s.road; }
  busLine = 1 + Math.floor(rnd() * 40);
  work = { kind: 'bus', stops, stage: 0, t: 0, pax: 0, comfort: 100, late: 0, earned: 0, missed: 0, title: `🚌 Route ${busLine}`, steps: stops.map((st, i) => `Stop ${i + 1}: ${st.name}`), street: 'Meridian Transit' };
  rsay('Depot', `Route ${busLine}, you're cleared out. Five stops, keep it smooth for the standing passengers.`, { always: 1 });
}
function busCleanup(w) { for (const st of w.stops) { scene.remove(st.pole); st.figs.forEach(f => scene.remove(f)); } }
function updateBus(w, dt) {
  const st = w.stops[w.stage]; if (!st) return;
  const g = Math.hypot(pv.ax, pv.ay) / 9.81;
  if (w.pax > 0 && g > 0.32) w.comfort = Math.max(0, w.comfort - dt * 22 * (g - 0.3));
  if (pv.damage > (w.dmg ??= pv.damage) + 0.01) { w.comfort = Math.max(0, w.comfort - 15); w.dmg = pv.damage; toast('Passengers were thrown around!', 1.2); }
  const d = Math.hypot(st.s.road.x - pv.x, st.s.road.z - pv.z);
  if (d < 14 && pv.speed > 5) w.passing = true;
  if (w.passing && d > 32) { w.passing = false; if (!w.served) { w.missed++; w.comfort = Math.max(0, w.comfort - 8); toast(`✖ You drove past ${st.name}! The passengers missed the bus.`, 2.2); st.figs.forEach(f => scene.remove(f)); nextBusStop(w); } }
  if (d > 40) w.passing = false;
  st.figs.forEach((f, i) => animFigure(f, performance.now() / 400 + i, 0, d < 40 && i === 0));
}
function nextBusStop(w) {
  w.served = false; w.stage++;
  if (w.stage >= w.stops.length) { const bonus = w.comfort * 1.5 + (w.late < 30 ? 120 : 0) - w.missed * 60; w.payNow = Math.max(60, w.earned + bonus); busCleanup(w); endWork(true, `Route ${busLine} complete · comfort ${Math.round(w.comfort)}% · ${w.late < 30 ? 'on time' : Math.round(w.late) + ' s late'}`); return; }
  const n = w.stops[w.stage]; setMarker(n.s.road, 0x4ea8ff); toast(`Next stop: ${n.name}`, 1.6);
}
function busServe(w) {
  const st = w.stops[w.stage]; w.served = true;
  const off = Math.min(st.off, w.pax); w.pax = w.pax - off + st.board;
  const lateBy = Math.max(0, w.t - st.due); w.late = Math.max(w.late, lateBy);
  w.earned += st.board * 9 + off * 4 + (lateBy < 20 ? 25 : 0);
  st.figs.forEach(f => scene.remove(f)); st.figs = [];
  toast(`🚌 ${off} off · ${st.board} on · ${w.pax} aboard${lateBy > 20 ? ` · ${Math.round(lateBy)} s late` : ' · on time'}`, 2.2);
  audio.burst(400, 0.3, 0.2, 'lowpass');
  nextBusStop(w);
}

// ---------------- driving school: lessons with an instructor and a score
const LESSONS = ['Lesson 1: junctions and indicators', 'Lesson 2: traffic lights and speed', 'Lesson 3: busy city driving', 'Driving test'];
const rightOf = d => [-d[1], d[0]];
function schoolPath(nodes, d, n) {   // random walk over the grid without U-turns, turning often
  let [i, j] = nodes[nodes.length - 1];
  for (let k = 0; k < n; k++) {
    const opts = JDIR.filter(e => { const a = i + e[0], b = j + e[1]; return a >= 0 && b >= 0 && a <= N && b <= N && !(e[0] === -d[0] && e[1] === -d[1]); });
    const st = opts.find(e => e[0] === d[0] && e[1] === d[1]), turns = opts.filter(e => e !== st);
    const e = turns.length && (rnd() < 0.6 || !st) ? pick(turns) : st || opts[0];
    i += e[0]; j += e[1]; nodes.push([i, j]); d = e;
  }
  return nodes;
}
function turnAt(nodes, k) {   // what to do at node k: 0 straight, 1 right, -1 left
  if (k <= 0 || k >= nodes.length - 1) return 0;
  const d = [nodes[k][0] - nodes[k - 1][0], nodes[k][1] - nodes[k - 1][1]], e = [nodes[k + 1][0] - nodes[k][0], nodes[k + 1][1] - nodes[k][1]], r = rightOf(d);
  return e[0] === d[0] && e[1] === d[1] ? 0 : e[0] === r[0] && e[1] === r[1] ? 1 : -1;
}
function newLesson() {
  if (!city.grid) { toast('The driving school is in Meridian City', 1.6); duty = null; return; }
  const h = pv.h, fx = Math.cos(h), fz = -Math.sin(h), d = Math.abs(fx) > Math.abs(fz) ? [Math.sign(fx), 0] : [0, Math.sign(fz)];
  let i = d[0] > 0 ? Math.ceil(pv.x / P + 0.1) : d[0] < 0 ? Math.floor(pv.x / P - 0.1) : Math.round(pv.x / P), j = d[1] > 0 ? Math.ceil(pv.z / P + 0.1) : d[1] < 0 ? Math.floor(pv.z / P - 0.1) : Math.round(pv.z / P);
  i = Math.max(0, Math.min(N, i)); j = Math.max(0, Math.min(N, j));
  const nodes = schoolPath([[i - d[0], j - d[1]], [i, j]], d, 6);
  const L = (save.school || 0) % LESSONS.length, test = L === LESSONS.length - 1;
  work = { kind: 'school', nodes, k: 1, stage: 0, t: 0, score: 100, faults: [], test, title: (test ? '📝 ' : '🎓 ') + LESSONS[L], steps: ['Follow the instructor through 6 junctions', 'Pull over and stop (stay under the limit)', 'Lesson report'], street: 'Meridian Driving School', said: -1, sig: 0, overT: 0, cool: {} };
  rsay('Instructor', test ? 'Right, this is your test. Follow my directions, mirrors and signals, and no mistakes please.' : 'Okay, let\'s go. Follow my directions and remember to signal before every turn.', { always: 1 });
}
function schoolFault(w, pts, msg, key) {
  if (!w || w.kind !== 'school') return;
  if (key) { if ((w.cool[key] || 0) > w.t) return; w.cool[key] = w.t + 6; }
  w.score = Math.max(0, w.score - pts); w.faults.push(msg); toast(`✖ ${msg} (−${pts})`, 1.8); buzz(60);
  if (rnd() < 0.6) rsay('Instructor', pick(['Careful!', 'Hmm. I\'ll have to mark that.', 'Watch it, please.', 'That\'s a fault.']), { always: 1 });
}
function updateSchool(w, dt) {
  if (w.stage === 0) {
    const n = w.nodes[w.k], c = nodePos(n[0], n[1]), d = Math.hypot(c.x - pv.x, c.z - pv.z), turn = turnAt(w.nodes, w.k);
    if (w.said !== w.k && d < 95) { w.said = w.k; w.sig = 0; rsay('Instructor', turn === 0 ? pick(['Straight on at the next junction.', 'Keep going straight at the lights.']) : `At the next junction, turn ${turn > 0 ? 'right' : 'left'}.`, { always: 1 }); toast(turn === 0 ? '⬆ Straight on' : turn > 0 ? '➡ Turn right · signal first' : '⬅ Turn left · signal first', 2); }
    if (w.stale) { if (blink === 0) w.stale = false; } else if (d < 70 && (blink === 1 || blink === -1)) w.sig = blink;
    if (d < 9) w.inNode = true;
    if (w.inNode && d > 14) {
      w.inNode = false;
      const mv = Math.abs(pv.vx) > Math.abs(pv.vz) ? [Math.sign(pv.vx), 0] : [0, Math.sign(pv.vz)], next = w.nodes[w.k + 1], want = [next[0] - n[0], next[1] - n[1]];
      if (turn !== 0 && w.sig !== turn) schoolFault(w, 8, 'Turned without signalling');
      if (turn === 0 && w.sig !== 0) schoolFault(w, 3, 'Signalled but went straight');
      if (mv[0] !== want[0] || mv[1] !== want[1]) {
        schoolFault(w, 10, 'Wrong turn');
        const ni = n[0] + mv[0], nj = n[1] + mv[1];   // re-plan from where you actually went
        w.nodes = schoolPath([[n[0], n[1]], [ni, nj]], mv, Math.max(1, w.nodes.length - w.k - 2)); w.k = 1;
      } else w.k++;
      w.said = -1; w.sig = 0; w.stale = blink !== 0;
      if (w.k >= w.nodes.length - 1) { w.stage = 1; rsay('Instructor', 'Good. Now pull over on the right when it\'s safe and stop.', { always: 1 }); toast('Pull over and stop', 1.6); }
    }
  } else if (w.stage === 1) {
    if (pv.speed < 0.3) { w.stopT = (w.stopT || 0) + dt; if (w.stopT > 2) finishLesson(w); } else w.stopT = 0;
  }
  // faults that can happen anywhere
  if (limitNow && pv.speed * 3.6 > limitNow + 4) { w.overT += dt; if (w.overT > 1.5) { w.overT = 0; schoolFault(w, 5, `Speeding (limit ${limitNow})`, 'spd'); } } else w.overT = 0;
  if (pv.ax < -6.5) schoolFault(w, 3, 'Harsh braking', 'brk');
  if (pv.damage > (w.dmg ??= pv.damage) + 0.01) { w.dmg = pv.damage; schoolFault(w, w.test ? 30 : 15, 'Collision'); }
}
function finishLesson(w) {
  const passMark = w.test ? 80 : 70, ok = w.score >= passMark;
  if (ok) save.school = (save.school || 0) + 1;
  const worst = [...new Set(w.faults)].slice(0, 3).join(', ');
  rsay('Instructor', ok ? (w.test ? 'Congratulations, that\'s a pass! You\'re a qualified driver.' : 'Nice drive. See you next lesson.') : 'Not quite there. Let\'s try that again.', { always: 1 });
  w.payNow = ok ? (w.test ? 600 : 180) + w.score * 2 : 40;
  if (ok) endWork(true, `${w.test ? 'Test passed' : 'Lesson passed'} · score ${Math.round(w.score)}${worst ? ' · ' + worst : ''}`);
  else { endWork(false, `Failed with ${Math.round(w.score)} (need ${passMark})${worst ? ' · ' + worst : ''}`); }
}

const nearManagedJunction = (x, z) => { const J = traffic.junc; if (!J || J.mode !== 'manual') return false; const c = nodePos(J.i, J.j); return Math.hypot(x - c.x, z - c.z) < 16; };
const footInJunction = () => { const J = traffic.junc; if (!J || !foot) return false; if (foot.tower) return true; const c = nodePos(J.i, J.j); return Math.hypot(foot.x - c.x, foot.z - c.z) < 16; };
// ---------------- street sweeper: litter along a few blocks of kerb; brushes clean it below 25 km/h
function newSweep() {
  const A = farSpot(60, 260), B = farSpot(200, 520), pts = city.route(A.road, B.road), litter = [];
  const mats = [new THREE.MeshStandardMaterial({ color: 0x4a3a22, roughness: 1 }), new THREE.MeshStandardMaterial({ color: 0xe8e4da, roughness: 0.9 }), new THREE.MeshStandardMaterial({ color: 0x6a7a3a, roughness: 1 })];
  for (let k = 1; k < pts.length; k++) {
    const [x0, z0] = pts[k - 1], [x1, z1] = pts[k], L = Math.hypot(x1 - x0, z1 - z0); if (L < 20) continue;
    const ux = (x1 - x0) / L, uz = (z1 - z0) / L, rx = -uz, rz = ux, off = city.grid ? 5.6 : 3.2;
    for (let t = 21; t < L - 21 && litter.length < 34; t += 8 + rnd() * 5) {
      const x = x0 + ux * t + rx * off, z = z0 + uz * t + rz * off, g = new THREE.Group();
      const blot = new THREE.Mesh(new THREE.CircleGeometry(0.95, 10).rotateX(-Math.PI / 2), mats[0]); blot.scale.set(1, 1, 0.6 + rnd() * 0.5); blot.position.y = 0.025; g.add(blot);
      for (let p = 0; p < 7; p++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.15), mats[1 + (p % 2)]); m.position.set((rnd() - 0.5) * 1.1, 0.04, (rnd() - 0.5) * 0.8); m.rotation.y = rnd() * 3; g.add(m); }
      g.position.set(x, 0, z); scene.add(g); litter.push({ x, z, m: g, done: false });
    }
  }
  if (litter.length < 6) { litter.forEach(l => scene.remove(l.m)); return; }
  work = { kind: 'sweep', litter, stage: 0, t: 0, title: '🧹 Sweep ' + pick(STREETS), street: 'City cleansing', steps: ['Drive to the littered street', 'Sweep along the kerb (below 25 km/h)', 'All clean'], pay: 90 + litter.length * 14 };
}
function updateSweep(w, dt) {
  const left = w.litter.filter(l => !l.done);
  const fx = Math.cos(pv.h), fz = -Math.sin(pv.h), rx = Math.sin(pv.h), rz = Math.cos(pv.h), g = pv.geo;
  const front = g.halfL * 0.75;
  const near = left.length ? Math.min(...left.map(l => Math.hypot(l.x - pv.x, l.z - pv.z))) : 99;
  if (w.stage === 0 && near < 30) w.stage = 1;
  if (save.current !== 'sweep') { if ((w.nag = (w.nag || 0) - dt) <= 0) { w.nag = 8; toast('You need the sweeper truck for this', 1.4); } return; }
  for (const l of left) for (const s of [1, -1]) {
    const bx = pv.x + fx * front + rx * s * 1.0, bz = pv.z + fz * front + rz * s * 1.0;
    if (Math.hypot(l.x - bx, l.z - bz) < 1.5) {
      if (pv.speed > 7) { if ((w.fastT = (w.fastT || 0) - dt) <= 0) { w.fastT = 3; toast('Too fast! The brushes miss it above 25 km/h', 1.4); } continue; }
      l.done = true; scene.remove(l.m); audio.burst(900, 0.25, 0.14, 'bandpass'); w.swept = (w.swept || 0) + 1; break;
    }
  }
  if (!w.litter.some(l => !l.done)) { w.stage = 2; endWork(true, `Street swept · ${w.litter.length} piles of litter`); }
  if (emerg === 0 && near < 40 && (w.beaconNag = (w.beaconNag || 0) - dt) <= 0) { w.beaconNag = 12; toast('Beacons on (LIGHTS) while you sweep', 1.4); }
}
// ---------------- walking joystick (replaces the wheel and pedals while you are on foot)
const joyEl = document.createElement('div'); joyEl.id = 'joy'; joyEl.innerHTML = '<div class="knob"></div><small>MOVE</small>'; document.getElementById('ctls').appendChild(joyEl);
const joy = { x: 0, y: 0, id: null };
{
  const knob = joyEl.querySelector('.knob');
  const set = e => { const r = joyEl.getBoundingClientRect(), R = r.width / 2; let x = (e.clientX - r.left - R) / R, y = -(e.clientY - r.top - R) / R; const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; } joy.x = x; joy.y = y; knob.style.transform = `translate(${x * R * 0.6}px, ${-y * R * 0.6}px)`; };
  joyEl.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); joy.id = e.pointerId; joyEl.setPointerCapture(joy.id); set(e); });
  joyEl.addEventListener('pointermove', e => { if (e.pointerId === joy.id) set(e); });
  const up = e => { if (e.pointerId === joy.id) { joy.id = null; joy.x = joy.y = 0; knob.style.transform = ''; } };
  joyEl.addEventListener('pointerup', up); joyEl.addEventListener('pointercancel', up);
}
function updateFootControls() {
  const on = !!foot || !!drone;
  const dk = ctl('drone'); if (dk) { dk.style.display = player && player.userData.droneMesh && !foot ? 'grid' : drone ? 'grid' : 'none'; dk.textContent = drone ? '⤓ RETURN' : '🛸 DRONE'; }
  for (const k of ['dup', 'ddn']) { const b = ctl(k); if (b) b.style.display = drone ? 'grid' : 'none'; }
  const hud = document.getElementById('droneHud'); if (hud) hud.style.display = drone ? 'block' : 'none';
  const cl = document.getElementById('cluster'); if (cl) cl.style.visibility = on ? 'hidden' : ''; const db = ctl('door'); if (db) db.style.display = drone ? 'none' : '';
  joyEl.style.display = on ? 'grid' : 'none';
  for (const k of ['steer', 'left', 'right', 'gas', 'brake', 'hand', 'gear', 'up', 'down', 'bl', 'br']) { const b = ctl(k); if (b) b.style.visibility = on ? 'hidden' : ''; }
  const st = ctl('steer'); if (st && on) { const r = st.getBoundingClientRect(); joyEl.style.left = Math.max(10, r.left + r.width / 2 - 85) + 'px'; joyEl.style.top = Math.max(60, r.top + r.height / 2 - 85) + 'px'; }
}

// ---------------- frame hook for all v6 systems
function updateV6(dt) {
  updateSurface(dt);
  if (!paused) { if (drone) updateDrone(dt); if (foot) updateFoot(dt); updateFlow(dt); updateWork(dt); updateLaw(dt); updateRush(dt); updateLife(dt); emergencyRightOfWay(); recordReplay(dt); }
  renderFlow(false); updateGlow(); updatePerf(dt);
  const lim = $('limit'); if (lim) { lim.style.display = limitNow && !city.track ? 'grid' : 'none'; lim.textContent = S.units === 'mph' ? Math.round(limitNow * 0.621 / 5) * 5 : limitNow; lim.classList.toggle('over', pv.speed * 3.6 > limitNow + 5); }
}

// ------------------------------------------------------------------ boot
(async () => {
  try {
    let map = {};
    try { const r = await fetch('assets/map.json', { cache: 'no-cache' }); if (r.ok) map = await r.json(); } catch (e) { /* local build: plain paths */ }
    URLS = map;
    const first = [...new Set([save.owned.includes(save.current) || S.sandbox ? save.current : 'meridian', ...BOOT_TRAFFIC])];
    total = first.length + 2;
    const kit = await load(map.city_kit || 'assets/city_kit.glb', 'kit'); MODELS.kit = kit;
    await Promise.all([...first.map(id => ensureModel(id)), load(map.props || 'assets/props.glb', 'props').then(g => { MODELS.props = g; }).catch(() => { prog.props = 1; })]);
  } catch (e) { $('ptext').textContent = 'Could not load the game files: ' + (e.message || e); return; }
  const mapId = MAPS[save.map] ? save.map : 'city';
  if (mapId === 'city') {
    city = new City(MODELS.kit.scene, scene, S.quality);
    traffic = new Traffic(city, makeAICar, BOOT_TRAFFIC, [20, 34, 48][S.quality], rnd);
    walkers = new Walkers(MODELS.kit.scene, scene, [16, 36, 60][S.quality]);
  } else {
    city = new RoadWorld(MODELS.kit.scene, scene, S.quality, mapId);
    traffic = new RoadTraffic(city, makeAICar, city.track ? ['lyra', 'vanta', 'solenne', 'wren'].filter(id => MODELS[id]).concat(BOOT_TRAFFIC).slice(0, 4) : BOOT_TRAFFIC, city.track ? (mapId === 'straight' ? 0 : 6) : [22, 36, 50][S.quality] * (mapId === 'coast' ? 1.3 : 1) | 0, rnd);
    walkers = new RoadWalkers(city, MODELS.kit.scene, scene, [16, 36, 60][S.quality]);
  }
  if (!city.track) setupHospital();
  buildMinimap(); placeBumpProps(); setupCameras(); PERF.base = PR0;
  if (!city.track) for (let k = 0; k < 2; k++) { const s = city.curbSpot(rnd); addRoadworks(s.road, s.face + Math.PI / 2, 4); }
  scene.add(splash);
  scene.traverse(o => { if (o.isMesh && /M_Lamp_Emissive/.test(o.material.name) && !lampMats.includes(o.material)) lampMats.push(o.material); });
  spawnPlayer(save.owned.includes(save.current) || S.sandbox ? save.current : 'meridian');
  applySettings();
  city.updateLights(0);
  buildLampGlow(); renderer.compile(scene, camera);
  $('ptext').textContent = 'Ready. Best in landscape on a tablet.';
  const go = $('go'); go.style.display = 'block';
  go.onclick = () => {
    audio.start(); audio.setVolume(S.volume); radio.init();
    $('splash').style.display = 'none';
    try { document.documentElement.requestFullscreen?.().catch(() => {}); } catch (e) { /* not allowed */ }
    toast(city.g && city.g.straight ? 'Endless Straight: 8 km, no traffic. Floor it! Top speed and 0–100 times are recorded.' : city.track ? 'Track day: cross the start line to start the lap timer' : 'Taxi depot, police duty and emergency calls are on your phone (📱 / P)', 3.5);
  };
  requestAnimationFrame(frame);
  for (const id of CAR_ORDER) await ensureModel(id).catch(() => {});   // rest of the line-up in the background
})();
window.__game = { audio, setTime: h => { S.timeMode = 'auto'; tod = h; }, get player() { return player; }, camera, toggleHood: () => toggleHood(), setBlink: b => setBlink(b), get pv() { return pv; }, get traffic() { return traffic; }, get city() { return city; }, input, save, openMenu, openGarage, openDealer, startShift: () => { taxiOn = true; }, get offer() { return offer; }, get job() { return job; }, S, dent, radio, get wet() { return wet; }, callService, setDuty, spawnIncident: k => spawnIncident(k), get incident() { return incident; }, togglePhone, toggleCruise, cycleWiper, toggleSiren, radioRequest, toggleRadioPanel, doAction, sim: (n, d = 0.05) => { for (let i = 0; i < n; i++) { city.updateLights(d); traffic.update(d, pv, foot && !footInJunction() ? [{ x: pv.x, z: pv.z, ref: null }, { x: foot.x, z: foot.z, ref: null }] : [{ x: pv.x, z: pv.z, ref: null }], wet); updatePlaces(); updateIncidents(d); updateFlow(d); updateWork(d); } return true; }, get med() { return med; }, get responders() { return responders; }, get hospital() { return hospital; }, get cruise() { return cruise; }, get lap() { return lap; }, ensureModel, get camMode() { return camMode; }, setCam: m => { camMode = m; }, toggleFoot, get foot() { return foot; }, get work() { return work; }, newWork, endWork, get trail() { return trail; }, startReplay, stopReplay, get surf() { return surfName; }, get limit() { return limitNow; }, pullOver, get po() { return po; }, updateFlow, setTod: h => { tod = h; }, renderTask: () => renderTask(1), spawn: async id => { await ensureModel(id); spawnPlayer(id); }, joy, junctionQueues, jpanel: () => junctionPanelHTML(incident), povAngle, get drone() { return drone; }, droneSim: (n, dt = 0.05) => { for (let i = 0; i < n && drone; i++) updateDrone(dt); return drone ? [drone.phase, +drone.y.toFixed(1)] : 'docked'; }, get blink() { return blink; }, setBlinkRaw: b => { blink = b; }, life: { peds, stopsAmb, MISTAKES, get chase() { return chase; }, startChase: () => { chaseT = 0; }, step: (n, d = 0.05) => { for (let i = 0; i < n; i++) { city.updateLights(d); traffic.update(d, pv, [{ x: pv.x, z: pv.z, ref: null }].concat(pedObstacles()), wet); updateLife(d); } return true; }, get fc() { return fc; }, get mist() { return mist; }, get rainTarget() { return rainTarget; }, dayWeather } };
