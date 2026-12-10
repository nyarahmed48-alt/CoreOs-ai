import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CARS, CAR_ORDER, TRAFFIC_TYPES, PAINTS, RIMS, LEATHERS, UPGRADES, DASH, SERVICE, BOOT_TRAFFIC } from './cars.js';
import { makeSplashes } from './water.js';
import { Vehicle, roadHeight } from './physics.js';
import { City, Walkers, P, N, nodePos } from './city.js';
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
const DEF_SET = { steer: 'wheel', steerSens: 1, camSens: 1, camDist: 6.5, auto: true, units: 'kmh', quality: -1, volume: 0.8,
  opacity: 0.85, scale: 1, sandbox: false, weather: 'auto', radioVol: 0.5, aidTC: 1, aidABS: 1, aidESC: 1, timeMode: 'auto' };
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
renderer.setPixelRatio(Math.min(devicePixelRatio, [1, 1.3, 1.75][S.quality]));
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
  car.userData = { wipers, hood, engine, blinkMat, hoodA: 0, lampSets, heads, dash, id, off, body, pivots, mats, sw, swBase: sw && sw.quaternion.clone(), sock, geo };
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
  const up = {}; for (const k in c.up) up[k] = UPGRADES[k].steps[c.up[k]];
  if (pv) pv.setTune(up);
}
function spawnPlayer(id, at) {
  const prev = player ? { x: pv.x, z: pv.z, h: pv.h } : null;
  if (player) scene.remove(player);
  player = makePlayerCar(id);
  const c = custom(id);
  const up = {}; for (const k in c.up) up[k] = UPGRADES[k].steps[c.up[k]];
  pv = new Vehicle(CARS[id], player.userData.geo, up);
  pv.fuel = save.fuel[id] ?? 1; pv.damage = c.damage || 0;
  const p = at || prev || city.spawn;
  Object.assign(pv, { x: p.x, z: p.z, h: p.h });
  applyCustom(player);
  pv.manual = S.auto === false || S.auto === 'false';
  pv.aids = { tc: +S.aidTC, abs: +S.aidABS, esc: +S.aidESC };
  audio.setProfile(CARS[id].sound);
  save.current = id; persist();
  camSnap = true;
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
      if (Math.hypot(nx - orig[k], ny - orig[k + 1], nz - orig[k + 2]) > 0.2) continue;
      a[k] = nx; a[k + 1] = ny; a[k + 2] = nz; moved = true;
    }
    if (moved) { pos.needsUpdate = true; o.geometry.computeVertexNormals(); }
  }
  if (pv.damage > 0.3) { crackTex ||= makeCrack(); (player.userData.mats['M_Glass_Tinted'] || []).forEach(m => { m.map = crackTex; m.color.set(0x8a9096); m.needsUpdate = true; }); }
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
}
// ------------------------------------------------------------------ weather
let wet = 0, rainTarget = 0, weatherT = 40;
const rainN = [1500, 3000, 5000][S.quality], rainArr = new Float32Array(rainN * 6), rainGeo = new THREE.BufferGeometry();
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainArr, 3));
const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xaab4c0, transparent: true, opacity: 0.45 }));
rain.frustumCulled = false; scene.add(rain);
for (let k = 0; k < rainN; k++) { rainArr[k * 6] = (Math.random() - 0.5) * 60; rainArr[k * 6 + 1] = Math.random() * 30; rainArr[k * 6 + 2] = (Math.random() - 0.5) * 60; }
function updateWeather(dt) {
  if (S.weather === 'auto') { weatherT -= dt; if (weatherT <= 0) { weatherT = 120 + Math.random() * 200; rainTarget = Math.random() < 0.45 ? (Math.random() < 0.35 ? 1 : 0.55) : 0; if (rainTarget) toast(rainTarget > 0.8 ? 'Storm rolling in' : 'Rain starting', 1.5); } }
  else rainTarget = { clear: 0, rain: 0.6, storm: 1 }[S.weather] ?? 0;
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
  if (e.code === 'KeyC') cycleCam(); if (e.code === 'KeyH') audio.hornOn(true);
  if (e.code === 'KeyE' || e.code === 'Enter') doAction(); if (e.code === 'Escape' || e.code === 'KeyM') toggleMenu();
  if (e.code === 'KeyR') toggleGear(); if (e.code === 'Digit1' || e.code === 'BracketLeft') setBlink(-1); if (e.code === 'Digit2' || e.code === 'BracketRight') setBlink(1); if (e.code === 'Digit3') setBlink(2); if (e.code === 'KeyO') toggleHood(); if (e.code === 'KeyN') radioNext(); if (e.code === 'KeyQ') shift(-1); if (e.code === 'KeyZ') shift(1);
  if (e.code === 'KeyK') toggleCruise(); if (e.code === 'KeyV') cycleWiper(); if (e.code === 'KeyP') togglePhone(); if (e.code === 'KeyL') toggleSiren(); if (e.code === 'KeyG') setBlink(2);
});
addEventListener('keyup', e => { input.keys[e.code] = false; if (e.code === 'KeyH') audio.hornOn(false); });

const ctl = id => $('ctl-' + id);
function bindHold(id, on, off) {
  const el = ctl(id);
  el.addEventListener('pointerdown', e => { if (editMode) return; e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('on'); on(e); });
  const end = e => { if (editMode) return; el.classList.remove('on'); off && off(e); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}
bindHold('gas', () => input.gasT = 1, () => input.gasT = 0);
bindHold('brake', () => input.brakeT = 1, () => input.brakeT = 0);
bindHold('hand', () => input.hand = 1, () => input.hand = 0);
bindHold('left', () => input.btnSteer = 1, () => input.btnSteer = 0);
bindHold('right', () => input.btnSteer = -1, () => input.btnSteer = 0);
bindHold('horn', () => audio.hornOn(true), () => audio.hornOn(false));
bindHold('cam', () => cycleCam());
bindHold('gear', () => toggleGear());
bindHold('up', () => shift(1)); bindHold('down', () => shift(-1));
bindHold('menu', () => toggleMenu());
bindHold('act', () => doAction());
bindHold('radio', () => radioNext()); bindHold('haz', () => setBlink(2)); bindHold('cruise', () => toggleCruise()); bindHold('wipe', () => cycleWiper()); bindHold('phone', () => togglePhone()); bindHold('siren', () => toggleSiren()); bindHold('bl', () => setBlink(-1)); bindHold('br', () => setBlink(1)); bindHold('hood', () => toggleHood());
// steering wheel / slider
{
  const el = ctl('steer'); let id = null, a0 = 0, x0 = 0, base = 0;
  const ang = e => { const r = el.getBoundingClientRect(); return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)); };
  el.addEventListener('pointerdown', e => { if (editMode) return; e.preventDefault(); id = e.pointerId; el.setPointerCapture(id); a0 = ang(e); x0 = e.clientX; base = -input.touchSteer || 0; });
  el.addEventListener('pointermove', e => {
    if (e.pointerId !== id) return;
    if (S.steer === 'slider') { const w = el.getBoundingClientRect().width / 2; input.touchSteer = clamp(-(e.clientX - x0) / w * 1.2 * S.steerSens, -1, 1); }
    else { let d = ang(e) - a0; d = Math.atan2(Math.sin(d), Math.cos(d)); input.touchSteer = clamp(-(base + d / (Math.PI * 0.75) * S.steerSens), -1, 1); }
  });
  const up = e => { if (e.pointerId === id) { id = null; input.touchSteer = 0; } };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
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
  let target = input.touchSteer ?? 0;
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
let camMode = S.cam ?? 2; const CAMS = ['Chase', 'Far chase', 'Cockpit', 'Bonnet'];
let camSnap = true; const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
function cycleCam() { camMode = (camMode + 1) % CAMS.length; S.cam = camMode; persist(); camT = 0; toast(CAMS[camMode] + ' camera', 0.8); }
let camT = 1;
// soft cabin fill so the interior reads in first person (dark headliner otherwise)
const cabinLight = new THREE.PointLight(0xfff1e0, 0, 2.6, 1.2);
function updateCabinLight() {
  const ud = player && player.userData; if (!ud || !ud.body) return;
  if (cabinLight.parent !== ud.body) { ud.body.add(cabinLight); if (ud.sock) cabinLight.position.copy(ud.sock.position).add(new THREE.Vector3(0.25, 0.12, -0.3)); }
  cabinLight.intensity = camMode === 2 ? 1.6 + night * 0.6 : 0;
}
function updateCamera(dt) {
  if (window.__freeCam) { const c = window.__freeCam; camera.position.set(...c.p); camera.lookAt(...c.t); camera.fov = c.fov || 60; camera.updateProjectionMatrix(); return; }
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
    const d = (camMode === 0 ? S.camDist : S.camDist * 1.6) * (0.85 + g.halfL / 5);
    const h = (camMode === 0 ? 1.9 : 3.2) + g.roof * 0.5 + look.pitch * 3;
    pos = base.clone().addScaledVector(fy, -d); pos.y += h;
    tgt = base.clone().addScaledVector(fy, 2.5); tgt.y += 1.1;
    fov = 58 + Math.min(14, pv.speed * 0.25);
  } else {
    player.updateMatrixWorld(true);
    const local = camMode === 2 ? (ud.sock ? ud.sock.position.clone().add(new THREE.Vector3(-0.05, 0.02, 0)) : new THREE.Vector3(0, 1.2, 0.38)) : new THREE.Vector3(g.a + g.cgx - 0.6, g.roof + 0.05, 0);
    pos = local.applyMatrix4(camMode === 2 ? ud.body.matrixWorld : ud.off.matrixWorld);
    if (camMode === 2) { const rt = new THREE.Vector3(Math.sin(pv.h), 0, Math.cos(pv.h)); pos.addScaledVector(f, clamp(-pv.ax * 0.006, -0.05, 0.05)).addScaledVector(rt, clamp(pv.ay * 0.004, -0.04, 0.04)); }
    const fwd = fy.clone(); fwd.y = -0.06 - look.pitch * 0.5;
    if (camMode === 2) fwd.applyAxisAngle(new THREE.Vector3(0, 1, 0), pv.steer * 0.12);
    tgt = pos.clone().addScaledVector(fwd, 10);
    fov = camMode === 2 ? 72 : 68;
  }
  const k = camSnap ? 1 : camMode >= 2 ? (camT < 1 ? 0.25 : 1) : 1 - Math.exp(-dt * 7);
  camT = Math.min(1, camT + dt * 3);
  camPos.lerp(pos, k); camLook.lerp(tgt, camSnap ? 1 : camMode >= 2 ? (camT < 1 ? 0.25 : 1) : 1 - Math.exp(-dt * 12));
  if (camSnap) { camPos.copy(pos); camLook.copy(tgt); camSnap = false; }
  camera.position.copy(camPos); camera.lookAt(camLook);
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 4); camera.updateProjectionMatrix();
  ud.body.visible = true;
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
      if (Math.abs(ai.x - cx) > 8 || Math.abs(ai.z - cz) > 8) continue;
      for (const [ax, az] of circlesOf(ai.x, ai.z, ai.h, ai.v.geo)) {
        const dx = cx - ax, dz = cz - az, d = Math.hypot(dx, dz), m = rr + ai.v.geo.halfW * 0.95;
        if (d < m && d > 1e-4) {
          // relative velocity with the moving AI car
          const avx = Math.cos(ai.h) * ai.speed, avz = -Math.sin(ai.h) * ai.speed;
          pv.vx -= avx; pv.vz -= avz; push(dx / d, dz / d, m - d, cx, cz); pv.vx += avx * 0.6; pv.vz += avz * 0.6;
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
    const dmg = (impact - 2.5) * 0.02; if (hitAt && impact > 3.5) dent(hitAt, Math.min(0.13, (impact - 3.5) * 0.012)); pv.damage = Math.min(1, pv.damage + dmg); custom(save.current).damage = pv.damage;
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
  save.money += pay; save.earned += pay; save.trips++;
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
    if (pv.speed > 4 && city.axisState(dx) === 'Red') { toast('Red light!', 1); if (job && job.onboard) job.reds++; }
  } else if (!inside && Math.hypot(pv.x - c.x, pv.z - c.z) > 12) lastNode = null;
}

// ------------------------------------------------------------------ places, GPS, minimap
let gpsTarget = null, gpsName = '';
let near = null;
function updatePlaces() {
  near = null;
  for (const [k, z] of Object.entries(city.zones)) if (Math.hypot(pv.x - z.x, pv.z - z.z) < z.r) near = k;
  const act = ctl('act');
  const label = near && pv.speed < 2 ? (near === 'garage' ? 'GARAGE' : near === 'dealer' ? 'DEALER' : near.startsWith('gas') ? 'REFUEL' : near === 'taxi' ? 'MY CARS' : null) : null;
  act.style.display = label ? 'grid' : 'none'; if (label) act.textContent = label;
  if (gpsTarget && !job && !offer && Math.hypot(gpsTarget.x - pv.x, gpsTarget.z - pv.z) < 20) { gpsTarget = null; toast('You have arrived', 1); }
}
function doAction() {
  if (overlay) return;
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
  for (const z of Object.values(city.zones)) { x.fillStyle = z.kit === 'LOT_Park' ? '#3f6b35' : '#7a5a1a'; x.fillRect(z.x - 18, z.z - 18, 36, 36); }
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
    reset: () => { localStorage.removeItem('mcd_save_v1'); location.reload(); },
  }[a] || (() => {}))();
});
$('ov').addEventListener('input', e => {
  const k = e.target.dataset.s; if (!k) return;
  const val = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' ? +e.target.value : e.target.value;
  S[k] = val; applySettings(); persist();
  if (k === 'quality') toast('Graphics quality applies after reload', 1.5);
});
function toggleMenu() { if (overlay) { closeCard(); } else openMenu(); }
function openMenu() {
  paused = true;
  const gps = Object.entries(city.zones).filter(([k]) => !k.startsWith('park2') && k !== 'gas2').map(([k, z]) => `<button class="b" data-a="gps" data-v="${k}">${z.label}</button>`).join('');
  showCard(`<h2>Paused</h2><p>${CARS[save.current].name} · ${save.trips} trips · ${fmt(save.earned)} earned · rating ${save.rep.toFixed(2)}</p>
    <div class="row"><button class="b pri" data-a="resume">Resume</button><button class="b" data-a="taxi">${taxiOn ? 'End taxi shift' : 'Start taxi shift'}</button>
    <button class="b" data-a="mycars">My cars</button><button class="b" data-a="settings">Settings</button><button class="b ${S.sandbox ? 'pri' : ''}" data-a="sandbox">Sandbox ${S.sandbox ? 'ON' : 'OFF'}</button>${pv.fuel < 0.02 ? '<button class="b" data-a="tow">Call a tow ($150)</button>' : ''}</div>
    <h3>Set GPS</h3><div class="row">${gps}</div>
    <h3>Maps</h3><div class="row">${Object.entries(MAPS).map(([k, m]) => `<button class="b ${(save.map || 'city') === k ? 'pri' : ''}" data-a="map" data-v="${k}">${m.name} · ${m.size}</button>`).join('')}</div>
    <h3>Controls</h3><p>Touch: steer with the wheel (or slider), right thumb on GAS/BRAKE. Hold BRAKE when stopped to reverse. Drag the view to look around.<br>
    Keyboard: arrows/WASD drive · Space handbrake · C camera · H horn · 1/2 blinkers · 3 hazards · O hood · E enter garage/dealer · R reverse · M menu.</p>`);
}
function openSettings() {
  const sel = (k, opts) => `<select data-s="${k}">${opts.map(([v, l]) => `<option value="${v}" ${S[k] == v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const rng = (k, a, b, st) => `<input type="range" data-s="${k}" min="${a}" max="${b}" step="${st}" value="${S[k]}">`;
  showCard(`<h2>Settings</h2><div class="set">
    <label>Steering</label>${sel('steer', [['wheel', 'Virtual wheel'], ['slider', 'Sliding control'], ['buttons', 'Left / right buttons']])}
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
    <h3>Performance</h3><div class="set">${perf}<label>Repair (${Math.round(pv.damage * 100)}% damage)</label><div><button class="b" data-a="repair" ${pv.damage > 0 ? '' : 'disabled'}>Repair ${fmt(pv.damage * 1500)}</button></div></div>
    <div class="row" style="margin-top:16px"><button class="b pri" data-a="close">Done</button><button class="b" data-a="mycars">My cars</button></div>`);
}
function openFuel() {
  paused = true; const need = 1 - pv.fuel, ev = CARS[save.current].sound === 'ev';
  showCard(`<h2>Petrona</h2><p>${ev ? 'Battery' : 'Tank'} at ${Math.round(pv.fuel * 100)}%.</p><div class="row"><button class="b pri" data-a="fuel" ${need > 0.01 ? '' : 'disabled'}>${ev ? 'Charge' : 'Fill up'} ${fmt(need * 90)}</button><button class="b" data-a="close">Leave</button></div>`);
}

// ------------------------------------------------------------------ controls layout
const DEF_LAYOUT = {steer: [2, 52], left: [3, 74], right: [16, 74], gas: [89, 56], brake: [78, 64], hand: [79, 40], gear: [90, 38], up: [69, 44], down: [69, 58], act: [44, 70], bl: [29, 87], br: [66, 87], cam: [27.5, 2.2], horn: [33.1, 2.2], hood: [38.7, 2.2], radio: [44.3, 2.2], cruise: [49.9, 2.2], wipe: [55.5, 2.2], siren: [61.1, 2.2], haz: [66.7, 2.2], phone: [72.3, 2.2], menu: [77.9, 2.2]};
const LAYOUT_V = 2;   // bump to reset saved positions when the default layout changes
if (save.layoutV !== LAYOUT_V) { save.layout = {}; save.layoutV = LAYOUT_V; }
let editMode = false;
function applySettings() {
  const isSlider = S.steer === 'slider', isBtn = S.steer === 'buttons';
  ctl('steer').className = 'ctl' + (isSlider ? ' slider' : isBtn ? ' buttons' : '');
  ctl('left').classList.toggle('show', isBtn); ctl('right').classList.toggle('show', isBtn);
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
  $('dmgT').innerHTML = (w ? w + ' · ' : '') + `Damage ${Math.round(pv.damage * 100)}%`;
  $('money').textContent = money();
  $('rep').textContent = '★ ' + save.rep.toFixed(1);
  const m = $('mode'); m.textContent = duty ? 'Police on duty' : city.track ? (MAPS[save.map] || {}).name : taxiOn ? 'Taxi on duty' : 'Free roam'; m.className = taxiOn || duty ? 'taxi' : '';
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
    if (pv.hand > 0) tt.push(['#ff3b30', '(P)']); if (pv.damage > 0.3) tt.push(['#ffb21a', 'CHECK ENG']); if (sirenOn) tt.push([blinkClock ? '#ff3b30' : '#2a5aff', 'EMERG']);
    tt.forEach(([c, t], i) => { x.fillStyle = c; x.fillText(t, W * 0.5 + (i - (tt.length - 1) / 2) * 92, H - 22); });
    x.fillStyle = '#6b7685'; x.font = '18px sans-serif'; x.fillText(`${String(Math.floor(tod)).padStart(2, '0')}:${String(Math.floor((tod % 1) * 60)).padStart(2, '0')}   ${(save.odo || 0).toFixed(1)} km   ${wet > 0.15 ? '🌧 ' : ''}${Math.round(14 + 8 * (1 - night) - wet * 4)}°C`, W * 0.5, 70);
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
    const t = duty ? (incident ? '🚨 ' + incident.kind : 'Patrol · awaiting dispatch') : city.track ? 'Track day' : taxiOn ? (job ? 'Drop off ' + job.name : offer ? 'Pick up ' + offer.name : 'Taxi') : incident ? '⚠ Jam ahead' : 'Free roam';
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
  city.updateLights(dt); updateTime(dt); updateWeather(dt); radio.update(); blinkClock = (performance.now() % 760) < 380;
  if (!paused) {
    readInput(dt);
    pv.step(dt); updateSuspension(dt);
    collide(dt);
    traffic.update(dt, pv, [{ x: pv.x, z: pv.z, ref: null }], wet);
    walkers && walkers.update(dt, pv);
    updateSmoke(dt);
    updateTaxi(dt); checkRed(); updatePlaces(); updateIncidents(dt); updateLaps(dt);
  } else { pv.throttle = 0; }
  // visuals
  const gy = city.groundY(pv.x, pv.z);
  player.position.set(pv.x, player.position.y + (gy - player.position.y) * Math.min(1, dt * 10), pv.z);
  player.rotation.y = pv.h;
  const ud = player.userData, cg = pv.spec.cg;
  const su = pv.sus || { z: 0, p: 0, r: 0, w: [0, 0, 0, 0] }; void cg;
  const vib = pv.spec.sound === 'ev' || pv.fuel <= 0 ? 0 : 0.0009 * (1.25 - pv.rpm / pv.spec.redline) * (0.6 + pv.throttle) * Math.sin(now * 0.06 * (1 + pv.rpm / 900));
  ud.body.position.y = su.z + vib; ud.body.rotation.z = su.p; ud.body.rotation.x = su.r + vib * 0.4;
  ['FL', 'FR', 'RL', 'RR'].forEach((k, i) => { const p = ud.pivots[k]; if (p) { p.baseY ??= p.position.y; p.position.y = p.baseY + su.w[i]; } });
  const lock = pv.spec.lock / (1 + pv.speed * pv.speed / 900);
  const Z = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion();
  for (const [k, p] of Object.entries(ud.pivots)) {
    if (k[0] === 'F') p.rotation.y = pv.steer * lock;
    if (p.wheel) { q.setFromAxisAngle(Z, -pv.spin); p.wheel.quaternion.copy(q).multiply(p.base); }
  }
  if (ud.sw) { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), pv.steer * lock * 14); ud.sw.quaternion.copy(ud.swBase).multiply(q); }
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
  if (steerSvg) steerSvg.style.transform = `rotate(${-pv.steer * 160}deg)`;
  updateCamera(dt); updateWipers(dt); splash.userData.update(camera.position.x, camera.position.z, wet); city.sea && city.sea.userData.update(now / 1000);
  updateCabinLight();
  if (cabinOn !== (camMode === 2)) { cabinOn = camMode === 2; audio.setCabin(cabinOn); }
  if (sirenOn || blink === 2) updateBeacons();
  if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; shake *= Math.pow(0.02, dt); }
  sun.position.set(pv.x, 0, pv.z).addScaledVector(sunDir, 200); sun.target.position.set(pv.x, 0, pv.z);
  audio.update(pv, dt, !paused);
  hornT -= dt; if (hornT < 0) { hornT = 6 + Math.random() * 14; audio.distantHorn(); }
  save.odo = (save.odo || 0) + pv.speed * dt / 1000;
  saveT += dt; if (saveT > 10) { saveT = 0; save.fuel[save.current] = pv.fuel; persist(); }
  $('cluster').style.display = camMode === 2 ? 'none' : '';
  updateHUD(dt); drawMinimap(); drawDash(dt);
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
function sirenKind() { const svc = CARS[save.current].service; return svc === 'medic' ? 'medic' : svc === 'dot' ? null : 'police'; }
function setEmerg(m) {
  emerg = m; sirenOn = m > 0; audio.siren(m === 2 ? sirenKind() : null);
  const b = ctl('siren'); if (b) { b.textContent = ['LIGHTS', '🔵 ON', '🔊 SIREN'][m]; b.classList.toggle('on', m > 0); }
}
function toggleSiren() {
  if (!CARS[save.current].service) { toast('No emergency lights on this vehicle', 1); return; }
  const svc = CARS[save.current].service, next = (emerg + 1) % 3;
  setEmerg(svc === 'dot' && next === 2 ? 0 : next);   // DOT trucks have amber beacons but no siren
  toast(['Emergency lights off', 'Lights only: traffic pulls over', 'Lights and siren: traffic pulls over'][emerg], 1.1);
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
    for (let k = 0; k < n; k++) { const o = (k - (n - 1) / 2); bm.push(new THREE.Matrix4().compose(new THREE.Vector3(b.x + lx * o, 0.02, b.z + lz * o), new THREE.Quaternion().setFromAxisAngle(Yv, rot), new THREE.Vector3(1, 1, 1))); }
    for (const sd of [-1, 1]) sg.push(new THREE.Matrix4().compose(new THREE.Vector3(b.x + lx * sd * (b.hw + 1.4) - b.fx * sd * 14, 0, b.z + lz * sd * (b.hw + 1.4) - b.fz * sd * 14), new THREE.Quaternion().setFromAxisAngle(Yv, rot + (sd > 0 ? 0 : Math.PI)), new THREE.Vector3(1, 1, 1)));
  }
  propInstances('PROP_SpeedBump', bm); propInstances('PROP_SignBump', sg);
}
const roadAt = (x, z) => roadHeight(nearBumps, x, z);
function updateSuspension(dt) {
  bumpT -= dt; if (bumpT <= 0) { bumpT = 0.4; nearBumps = (city.bumps || []).filter(b => Math.hypot(b.x - pv.x, b.z - pv.z) < 60); }
  const vz0 = pv.sus ? pv.sus.vz : 0;
  const su = pv.suspend(dt, roadAt);
  thudCD -= dt; if (Math.abs(su.vz - vz0) > 0.12 && thudCD <= 0 && pv.speed > 1.5) { thudCD = 0.25; audio.burst(110, 0.22, Math.min(0.5, Math.abs(su.vz - vz0) * 1.5), 'lowpass'); }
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
let phoneApp = 'home';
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
      + (responders.length ? `<div class="ph-card">${responders.map(r => `${r.label}: ${r.eta > 0 ? 'ETA ' + Math.ceil(r.eta) + ' s' : r.state === 'scene' ? 'on scene' : 'returning'}`).join('<br>')}</div>` : '');
  } else if (phoneApp === 'weather') {
    body = back + `<h4>Weather</h4><div class="ph-card">Now: ${wet > 0.75 ? 'Storm' : wet > 0.15 ? 'Rain' : 'Clear'} · road grip ${Math.round(pv.grip * 100)}%</div>` +
      [['auto', 'Automatic'], ['clear', '☀ Clear'], ['rain', '🌧 Rain'], ['storm', '⛈ Storm']].map(([k, n]) => `<button class="ph-row ${S.weather === k ? 'sel' : ''}" data-w="${k}"><b>${n}</b></button>`).join('');
  } else if (phoneApp === 'mode') {
    body = back + `<h4>Jobs</h4>` + [['free', '🚗 Free roam', 'Drive anywhere'], ['taxi', '🚕 Taxi driver', 'Pick up fares around town'], ['police', '👮 Traffic police officer', 'Get deployed to jams and accidents in a patrol car']]
      .map(([k, n, d]) => `<button class="ph-row ${(k === 'police' && duty) || (k === 'taxi' && taxiOn) || (k === 'free' && !duty && !taxiOn) ? 'sel' : ''}" data-m="${k}"><b>${n}</b><small>${d}</small></button>`).join('');
  } else if (phoneApp === 'radio') {
    body = back + `<h4>Radio</h4><div class="ph-card">♪ ${radio.name}</div><button class="ph-row" data-r="1"><b>Next station ▶</b></button>`;
  } else if (phoneApp === 'time') {
    body = back + `<h4>Time of day</h4>` + [['auto', 'Real cycle'], ['day', 'Always day'], ['night', 'Always night']].map(([k, n]) => `<button class="ph-row ${S.timeMode === k ? 'sel' : ''}" data-t="${k}"><b>${n}</b></button>`).join('');
  } else if (phoneApp === 'maps') {
    body = back + `<h4>Travel to</h4>` + Object.entries(MAPS).map(([k, m]) => `<button class="ph-row ${(save.map || 'city') === k ? 'sel' : ''}" data-map="${k}"><b>${m.name}</b><small>${m.size}</small></button>`).join('');
  }
  phone.innerHTML = head + `<div class="ph-body">${body}</div><button class="ph-home" data-close="1"></button>`;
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
  if (d.m) setDuty(d.m);
  if (d.map) { if ((save.map || 'city') !== d.map) { save.map = d.map; save.fuel[save.current] = pv.fuel; persist(); location.reload(); return; } }
  renderPhone();
});
// ------------------------------------------------------------------ incidents, jams and emergency services
let incident = null, incT = 75; const responders = [];
const CALL = { police: ['police', 'Police unit'], traffic: ['police', 'Traffic police'], dot: ['dot', 'Highway service'], tow: ['tow', 'Tow truck'], medic: ['medic', 'Ambulance'], fire: ['fire', 'Fire unit'] };
function jamCount() { if (!incident) return 0; return traffic.cars.filter(a => a !== incident.ai && a.speed < 1 && Math.hypot(a.x - incident.x, a.z - incident.z) < 110).length; }
function addCones(x, z, h) {
  const out = [], src = MODELS.props && MODELS.props.scene.getObjectByName('PROP_Cone'); if (!src) return out;
  const fx = Math.cos(h), fz = -Math.sin(h);
  for (const [d, o] of [[5, 0.3], [8, 0.9], [11, 1.5]]) { const c = src.clone(); c.position.set(x - fx * d + fz * o, 0, z - fz * d - fx * o); scene.add(c); out.push(c); }
  return out;
}
function spawnIncident() {
  const list = traffic.cars.filter(a => (a.phase === 'road') && !a.stalled && Math.hypot(a.x - pv.x, a.z - pv.z) > 80 && Math.hypot(a.x - pv.x, a.z - pv.z) < (duty ? 700 : 450));
  if (!list.length) return;
  const ai = list[Math.floor(rnd() * list.length)]; ai.stalled = true;
  incident = { ai, x: ai.x, z: ai.z, h: ai.h, kind: rnd() < 0.55 ? 'Broken-down car' : 'Minor collision', cones: addCones(ai.x, ai.z, ai.h), t: 0, clear: 0 };
  if (duty) { gpsTarget = new THREE.Vector3(ai.x, 0, ai.z); toast('🚨 Dispatch: ' + incident.kind + ' causing a jam. Follow the GPS, lights on (L).', 3.2); audio.chime(); }
  else toast('⚠ Traffic alert: ' + incident.kind.toLowerCase() + ' ahead. Call it in on your phone (P).', 2.6);
}
function resolveIncident(byPlayer) {
  if (!incident) return;
  const ai = incident.ai; ai.stalled = false; traffic.place && traffic.place(ai);
  incident.cones.forEach(c => scene.remove(c));
  responders.forEach(r => { if (r.state === 'scene') { r.state = 'leave'; r.t = 8; } });
  if (byPlayer) {
    const pay = 280 + Math.round(jamCount() * 40 + rnd() * 200);
    if (!S.sandbox) save.money += pay; save.rep = Math.min(5, save.rep + 0.05); persist(); audio.chime();
    toast(`✔ Scene cleared, traffic moving. Paid ${fmt(pay)}`, 2.5);
  } else toast('✔ Road cleared. Traffic is moving again.', 2);
  incident = null; incT = duty ? 35 + rnd() * 35 : 90 + rnd() * 80; gpsTarget = null;
}
function callService(k) {
  const [svc, label] = CALL[k], id = SERVICE[svc];
  audio.click();
  const target = incident && ['police', 'traffic', 'dot', 'tow'].includes(k) ? incident : null;
  const eta = 12 + rnd() * 14;
  responders.push({ svc, id, label, eta, state: 'enroute', target, t: 0, ai: null });
  ensureModel(id).catch(() => {});
  toast(`📞 ${label} dispatched, ETA ${Math.ceil(eta)} s`, 1.8);
}
function spawnResponder(r) {
  if (!MODELS[r.id]) { r.eta = 1; return; }
  const v = makeAICar(r.id); let x, z, h;
  if (r.target) { const fx = Math.cos(r.target.h), fz = -Math.sin(r.target.h); h = r.target.h; x = r.target.x + fx * 11 + fz * 0.8; z = r.target.z + fz * 11 - fx * 0.8; }
  else { const fx = Math.cos(pv.h), fz = -Math.sin(pv.h); h = pv.h + Math.PI; x = pv.x + fx * 22 + fz * 4; z = pv.z + fz * 22 - fx * 4; }
  v.root.position.set(x, 0, z); v.root.rotation.y = h; r.ai = v; r.state = 'scene'; r.t = r.target ? 10 : 25; r.x = x; r.z = z;
  if (Math.hypot(x - pv.x, z - pv.z) < 150) audio.siren(r.svc === 'medic' ? 'medic' : r.svc === 'dot' || r.svc === 'tow' ? null : 'police');
  toast(`${r.label} on scene`, 1.4);
}
function updateIncidents(dt) {
  if (!city.track) { incT -= dt; if (!incident && incT <= 0) spawnIncident(); }
  for (const r of responders) {
    if (r.state === 'enroute') { r.eta -= dt; if (r.eta <= 0) spawnResponder(r); continue; }
    r.t -= dt; r.ai && r.ai.flash && r.ai.flash(blinkClock);
    if (r.state === 'scene' && r.t <= 0) { if (r.target && incident === r.target) resolveIncident(false); else { r.state = 'leave'; r.t = 6; } }
    if (r.state === 'leave' && r.t <= 0) { if (r.ai) scene.remove(r.ai.root); r.done = true; if (emerg !== 2) audio.siren(null); }
  }
  for (let i = responders.length - 1; i >= 0; i--) if (responders[i].done) responders.splice(i, 1);
  if (incident && duty) {
    const d = Math.hypot(incident.x - pv.x, incident.z - pv.z);
    if (d < 35 && pv.speed < 2) {
      if (!sirenOn) { if ((incident.warn = (incident.warn || 0) - dt) <= 0) { incident.warn = 3; toast('Turn on your emergency lights (L) to secure the scene', 1.6); } }
      else { incident.clear += dt / 8; toast(`Directing traffic… ${Math.round(Math.min(1, incident.clear) * 100)}%`, 0.3); if (incident.clear >= 1) resolveIncident(true); }
    }
  }
  // traffic yields to the player's lights/siren
  if (sirenOn) { const fx = Math.cos(pv.h), fz = -Math.sin(pv.h), reach = emerg === 2 ? 90 : 55; for (const a of traffic.cars) { const rx = a.x - pv.x, rz = a.z - pv.z, ah = rx * fx + rz * fz; if (ah > -12 && ah < reach && Math.abs(rx * fz - rz * fx) < 9) a.yieldT = 2.5; } }
  if (phone.classList.contains('open') && (phoneT = (phoneT || 0) - dt) <= 0) { phoneT = 1; renderPhone(); }
}
let phoneT = 0;
async function setDuty(m) {
  if (m === 'police') {
    if (city.track) { toast('No police work on the race track', 1.2); return; }
    taxiOn = false; job = null; offer = null; marker.visible = false;
    if (save.current !== 'sentinel') { dutyPrev = save.current; toast('Collecting your patrol car…', 1); await ensureModel('sentinel'); spawnPlayer('sentinel'); }
    duty = 'police'; incT = Math.min(incT, 6); toast('👮 On duty: traffic police. Wait for dispatch.', 2.4);
  } else {
    if (duty) { duty = null; setEmerg(0); if (dutyPrev && dutyPrev !== 'sentinel') { await ensureModel(dutyPrev); spawnPlayer(dutyPrev); } dutyPrev = null; }
    if (m === 'taxi') { if (city.track) { toast('No taxi work on the race track', 1.2); return; } taxiOn = true; toast('Taxi shift started', 1); }
    else { taxiOn = false; job = null; offer = null; marker.visible = false; toast('Free roam', 1); }
  }
}
// ------------------------------------------------------------------ lap timer (tracks)
const lap = { t0: 0, n: 0, last: 0, prevA: null, started: false };
function updateLaps(dt) {
  const el = $('lapHUD'); if (!city.track || !city.startLine) { el.style.display = 'none'; return; }
  const L = city.startLine, dx = pv.x - L.x, dz = pv.z - L.z, a = dx * L.fx + dz * L.fz, lat = Math.abs(-dx * L.fz + dz * L.fx);
  const now = performance.now() / 1000;
  if (lap.prevA !== null && lap.prevA < 0 && a >= 0 && lat < L.hw) {
    if (lap.started) { lap.last = now - lap.t0; lap.n++; save.best ||= {}; const k = save.map; if (!save.best[k] || lap.last < save.best[k]) { save.best[k] = lap.last; persist(); toast('🏁 New best lap ' + fmtLap(lap.last), 2.4); audio.chime(); } else toast('Lap ' + fmtLap(lap.last), 1.6); }
    lap.started = true; lap.t0 = now;
  }
  lap.prevA = a;
  const best = save.best && save.best[save.map];
  el.style.display = ''; el.innerHTML = `<b>${lap.started ? fmtLap(now - lap.t0) : 'Cross the line'}</b><span>Lap ${lap.n + (lap.started ? 1 : 0)} · Last ${lap.last ? fmtLap(lap.last) : '–'} · Best ${best ? fmtLap(best) : '–'}</span>`;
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
    traffic = new Traffic(city, makeAICar, BOOT_TRAFFIC, [8, 14, 20][S.quality], rnd);
    walkers = new Walkers(MODELS.kit.scene, scene, [16, 36, 60][S.quality]);
  } else {
    city = new RoadWorld(MODELS.kit.scene, scene, S.quality, mapId);
    traffic = new RoadTraffic(city, makeAICar, city.track ? ['lyra', 'vanta', 'solenne', 'wren'].filter(id => MODELS[id]).concat(BOOT_TRAFFIC).slice(0, 4) : BOOT_TRAFFIC, city.track ? 6 : [10, 18, 26][S.quality] * (mapId === 'coast' ? 1.5 : 1) | 0, rnd);
    walkers = new RoadWalkers(city, MODELS.kit.scene, scene, [16, 36, 60][S.quality]);
  }
  buildMinimap(); placeBumpProps();
  scene.add(splash);
  scene.traverse(o => { if (o.isMesh && /M_Lamp_Emissive/.test(o.material.name) && !lampMats.includes(o.material)) lampMats.push(o.material); });
  spawnPlayer(save.owned.includes(save.current) || S.sandbox ? save.current : 'meridian');
  applySettings();
  city.updateLights(0);
  renderer.compile(scene, camera);
  $('ptext').textContent = 'Ready. Best in landscape on a tablet.';
  const go = $('go'); go.style.display = 'block';
  go.onclick = () => {
    audio.start(); audio.setVolume(S.volume); radio.init();
    $('splash').style.display = 'none';
    try { document.documentElement.requestFullscreen?.().catch(() => {}); } catch (e) { /* not allowed */ }
    toast(city.track ? 'Track day: cross the start line to start the lap timer' : 'Taxi depot, police duty and emergency calls are on your phone (📱 / P)', 3.5);
  };
  requestAnimationFrame(frame);
  for (const id of CAR_ORDER) await ensureModel(id).catch(() => {});   // rest of the line-up in the background
})();
window.__game = { setTime: h => { S.timeMode = 'auto'; tod = h; }, get player() { return player; }, camera, toggleHood: () => toggleHood(), setBlink: b => setBlink(b), get pv() { return pv; }, get traffic() { return traffic; }, get city() { return city; }, input, save, openMenu, openGarage, openDealer, startShift: () => { taxiOn = true; }, get offer() { return offer; }, get job() { return job; }, S, dent, radio, get wet() { return wet; }, callService, setDuty, spawnIncident, get incident() { return incident; }, togglePhone, toggleCruise, cycleWiper, toggleSiren, get cruise() { return cruise; }, get lap() { return lap; }, ensureModel, get camMode() { return camMode; }, setCam: m => { camMode = m; } };
