import * as THREE from 'three';
import { setLite } from './materials';
import { applyModeToMaterials } from '../models/kit';
import { Settings, QUALITY, QualityProfile, defaultSettings, Quality, store, relaunch } from './settings';
import { Events } from './events';
import { City } from '../world/city';
import { BIOMES, CityId } from '../world/biomes';
import { SkySystem } from '../world/sky';
import { Infrastructure } from '../world/infrastructure';
import { cityUniforms } from '../world/buildings';
import { setAnisotropy } from '../world/textures';
import { Effects } from '../fx/effects';
import { ThreatSystem, Threat, THREATS, ThreatKind } from '../combat/threats';
import { Defense } from '../combat/defense';
import { WaveDirector } from '../combat/waves';
import { Pilot } from '../combat/pilot';
import { AirOps } from '../sim/air';
import { GroundForces } from '../sim/ground';
import { Traffic } from '../sim/traffic';
import { Pedestrians } from '../sim/pedestrians';
import { Emergency } from '../sim/emergency';
import { Sirens } from '../sim/sirens';
import { AudioEngine } from '../audio/audio';
import { CameraRig } from './cameras';
import { Director } from './director';
import { Post } from './post';
import { UI } from '../ui/ui';
import type { RoadGraph } from '../sim/roads';

export type Tool = 'none' | 'target' | 'road' | 'dispatch';
const SAVE_KEY = 'skyshield.save.v1';
const SETTINGS_KEY = 'skyshield.settings.v1';

export class Game {
  renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera: THREE.PerspectiveCamera;
  settings: Settings; profile: QualityProfile; events = new Events(); cityUniforms = cityUniforms;
  city!: City; roads!: RoadGraph; sky!: SkySystem; infra!: Infrastructure; fx!: Effects; threats!: ThreatSystem; defense!: Defense; waves!: WaveDirector;
  traffic!: Traffic; peds!: Pedestrians; emergency!: Emergency; sirens!: Sirens; audio!: AudioEngine; cams!: CameraRig; director!: Director; post!: Post; ui!: UI; pilot!: Pilot; air!: AirOps; ground!: GroundForces;
  waterMaterial?: THREE.Material; roadMaterials: THREE.Material[] = []; waterTime = { value: 0 };
  time = 0; timeScale = 1; paused = false; tool: Tool = 'none'; dispatchKind: import('../models/models').ServiceKind | 'convoy' | import('../sim/air').AirKind | 'army' = 'fire'; selected?: Threat; fps = 60; pixelRatio = 1;
  private timers: { at: number; fn: () => void }[] = []; private updaters: ((dt: number) => boolean)[] = [];
  private clock = new THREE.Timer(); private frameAcc = 0; private frames = 0; private resT = 0; private infraT = 0; private lightT = 0;
  cityId: CityId; seed: number;
  waveLog: { start: number; impacts0: number; inter0: number; launched0: number; cas0: number; dmg0: number; collapsed0: number } | null = null;
  lastReport?: Record<string, string | number>;

  constructor(private container: HTMLElement, cityId: CityId, seed: number) {
    this.cityId = cityId; this.seed = seed;
    this.settings = { ...defaultSettings(), ...store.get<Partial<Settings>>(SETTINGS_KEY, {}) }; const D = defaultSettings(); if ((this.settings.fleetV ?? 1) < D.fleetV) { this.settings.fleet = D.fleet; this.settings.fleetV = D.fleetV; } this.settings.fleet = { ...D.fleet, ...(this.settings.fleet ?? {}) }; this.settings.air = { ...D.air, ...(this.settings.air ?? {}) }; this.settings.army = { ...D.army, ...(this.settings.army ?? {}) };
    const qp = new URLSearchParams(location.search).get('q') as Quality | null; if (qp && QUALITY[qp]) this.settings.quality = qp;
    this.profile = QUALITY[this.settings.quality];
    const lite = this.settings.quality === 'LOW'; setLite(lite); applyModeToMaterials();
    this.renderer = new THREE.WebGLRenderer({ antialias: !lite, powerPreference: 'high-performance', logarithmicDepthBuffer: !lite });
    this.pixelRatio = Math.min(devicePixelRatio, lite ? 1 : this.profile.pixelRatioMax); this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(innerWidth, innerHeight); this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = this.profile.shadows; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement); this.renderer.domElement.id = 'view';
    setAnisotropy(Math.min(this.settings.quality === 'LOW' ? 2 : 8, this.renderer.capabilities.getMaxAnisotropy()));
    this.camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 1.5, this.profile.drawDistance * 4);
    addEventListener('resize', () => this.resize());
    addEventListener('orientationchange', () => setTimeout(() => this.resize(), 300)); // iOS reports the old size at first
  }

  async build(progress: (p: number, msg: string) => Promise<void>) {
    const biome = BIOMES[this.cityId];
    await progress(0.05, 'Generating road network & districts');
    this.ui = new UI(this); this.audio = new AudioEngine(this); this.director = new Director(this);
    this.city = new City(this, biome, this.seed);
    this.fx = new Effects(this);
    this.city.build(); this.roads = this.city.roads;
    await progress(0.4, 'Raising skyline, wiring the grid');
    this.infra = new Infrastructure(this); this.infra.build(this.city.sites);
    this.sky = new SkySystem(this); this.sky.setTime(this.settings.timeOfDay >= 0 ? this.settings.timeOfDay : biome.sun); this.sky.setWeather(this.settings.weather);
    this.cams = new CameraRig(this, this.camera, this.renderer.domElement);
    await progress(0.6, 'Deploying air defence network');
    this.defense = new Defense(this); this.defense.build();
    this.threats = new ThreatSystem(this); this.waves = new WaveDirector(this); this.pilot = new Pilot(this);
    await progress(0.75, 'Populating traffic, pedestrians, emergency services');
    this.traffic = new Traffic(this); this.traffic.init(); this.peds = new Pedestrians(this); this.peds.init();
    this.emergency = new Emergency(this); this.emergency.build(); this.sirens = new Sirens(this); this.sirens.build();
    this.air = new AirOps(this); this.air.build(); this.ground = new GroundForces(this); this.ground.build();
    this.post = new Post(this.renderer, this.scene, this.camera); this.post.configure(this.profile.post, this.profile.bloom, innerWidth * this.pixelRatio, innerHeight * this.pixelRatio);
    this.post.setSize(innerWidth, innerHeight);
    await progress(0.9, 'Compiling shaders');
    this.wireEvents(); this.ui.build();
    await this.renderer.compileAsync(this.scene, this.camera); // compiles in the background where the browser can
    await progress(1, 'Ready');
  }

  private wireEvents() {
    const e = this.events, ui = this.ui;
    e.on('detected', (t: Threat) => { if (t.def.value >= 8) { ui.toast(`⚠ ${t.def.name} detected — ${t.label}`, 'alert'); this.audio.ui('alert'); } });
    e.on('intercept', (t: Threat, by: string) => ui.toast(`✔ ${t.label} intercepted by ${by}`, 'good'));
    e.on('miss', (t: Threat) => ui.toast(`✖ Interceptor missed ${t.label}`, 'warn'));
    e.on('impact', (t: Threat, _p: THREE.Vector3) => { ui.toast(`💥 ${t.label} impact — ${t.target.label}`, 'alert'); this.blockRoadAt(_p, t.def.blastR); });
    e.on('facilityDown', (f: { name: string }) => ui.toast(`⚡ ${f.name} OFFLINE`, 'alert'));
    e.on('cascadeTrip', (f: { name: string }) => ui.toast(`⚡ Cascade overload — ${f.name} tripped`, 'warn'));
    e.on('facilityRepaired', (f: { name: string }) => ui.toast(`🔧 ${f.name} restored`, 'good'));
    e.on('bleve', (f: { name: string }) => ui.toast(`🔥 BLEVE at ${f.name} — exclusion zone 1 km`, 'alert'));
    e.on('collapseStart', (b: { def: { id: number; h: number } }) => { ui.toast(`🏢 Structural collapse — Building #${b.def.id} (${Math.round(b.def.h)} m)`, 'alert'); this.director.event(new THREE.Vector3((b as any).def.x, b.def.h * 0.5, (b as any).def.z), 20 + b.def.h * 0.4, 'SKYSCRAPER COLLAPSE'); });
    e.on('roadClosed', (r: { name: string }) => ui.toast(`🚧 DOT closed ${r.name}`, 'info'));
    e.on('roadOpened', (r: { name: string }) => ui.toast(`🚗 ${r.name} reopened`, 'good'));
    e.on('defenseLost', (a: { name: string }) => ui.toast(`☠ ${a.name} destroyed — coverage gap`, 'alert'));
    e.on('waveStart', (w: number, p: string) => { ui.toast(`WAVE ${w} — ${p}`, 'alert'); this.waveLog = { start: this.time, impacts0: this.threats.stats.impacts, inter0: this.threats.stats.intercepted, launched0: this.threats.stats.launched, cas0: this.peds.stats.casualties, dmg0: this.threats.stats.damageCost, collapsed0: this.city.buildings.filter(b => b.state >= 3).length }; });
    e.on('waveEnd', (_w: number, report: boolean) => { this.lastReport = this.report(); if (report) ui.showReport(this.lastReport); this.traffic.clearWrecks(); this.defense.resupply(); this.ground.clearWrecks(); });
  }
  /** Craters on roads close lanes until DOT repairs them. */
  private blockRoadAt(p: THREE.Vector3, r: number) {
    if (p.y > 8) return; const { edge, dist } = this.roads.nearestEdge(p.x, p.z);
    if (dist < edge.width / 2 + r * 0.5 && !this.roads.nodes[edge.a].offmap) { edge.blocked = Math.max(edge.blocked, 1); this.events.emit('roadBlocked', edge, p); }
  }

  report() {
    const L = this.waveLog!; const s = this.threats.stats; const launched = s.launched - L.launched0; const inter = s.intercepted - L.inter0; const imp = s.impacts - L.impacts0;
    const destroyed = this.city.buildings.filter(b => b.state >= 3).length; const damaged = this.city.buildings.filter(b => b.state === 1 || b.state === 2).length;
    const total = this.city.buildings.length; const fac = this.infra.list.filter(f => ['powerplant', 'substation', 'water', 'comms', 'gasfield'].includes(f.kind));
    const uptime = fac.reduce((a, f) => a + (this.infra.online(f) ? 1 : 0), 0) / Math.max(1, fac.length);
    const ex = Math.max(1, this.peds.stats.exposedAtAlert + this.peds.stats.peakSheltered);
    return {
      'Wave': this.waves.wave, 'Preset': this.waves.preset, 'Duration': fmtTime(this.time - L.start),
      'Threats launched': launched, 'Intercepted': inter, 'Leakers (impacts)': imp, 'Intercept efficiency': `${Math.round(inter / Math.max(1, inter + imp) * 100)}%`,
      'Interceptors fired': this.defense.stats.fired, 'CIWS rounds': Math.round(this.defense.stats.rounds), 'Avg. engagement reaction': `${(this.defense.stats.reactionSum / Math.max(1, this.defense.stats.reactionN)).toFixed(1)} s`,
      'Buildings intact': `${total - destroyed - damaged} / ${total}`, 'Buildings damaged': damaged, 'Buildings destroyed': destroyed - L.collapsed0,
      'Infrastructure uptime': `${Math.round(uptime * 100)}%`, 'Grid power': `${Math.round(this.infra.grid * 100)}%`, 'Water pressure': `${Math.round(this.infra.water * 100)}%`, 'Gas pressure': `${Math.round(this.infra.gasPressure * 100)}%`,
      'Avg. emergency response': `${this.emergency.avgResponse.toFixed(1)} s`, 'Patients transported': this.emergency.stats.transported, 'Fires extinguished': this.emergency.stats.firesOut,
      'Civilian shelter rate': `${Math.round(this.peds.stats.peakSheltered / ex * 100)}%`, 'Civilian casualties': this.peds.stats.casualties - L.cas0, 'Vehicles destroyed': this.traffic.stats.destroyed,
      'Enemy vehicles destroyed': this.ground.stats.enemyDestroyed, 'Army vehicles lost': this.ground.stats.friendLost, 'Aerial water/retardant drops': this.air.stats.drops, 'Patients airlifted': this.air.stats.airlifted, 'Fighter kills': this.air.stats.kills,
      'Estimated damage': `$${((s.damageCost - L.dmg0) / 1e6).toFixed(1)} M`,
    };
  }

  after(sec: number, fn: () => void) { this.timers.push({ at: this.time + sec, fn }); }
  addUpdater(fn: (dt: number) => boolean) { this.updaters.push(fn); }
  threatName(k: ThreatKind) { return THREATS[k].name; }
  togglePause() { this.paused = !this.paused; this.ui.refreshTime(); }
  setScale(s: number) { this.timeScale = s; this.paused = false; this.ui.refreshTime(); }
  saveSettings() { store.set(SETTINGS_KEY, this.settings); }

  onTap(x: number, y: number) {
    const ndc = new THREE.Vector2(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, this.camera);
    // ground point: march the ray against the height field so taps land on rooftops too
    let hit: THREE.Vector3 | undefined; const o = ray.ray.origin, d = ray.ray.direction;
    for (let t = 0; t < 30000; t += Math.max(2, t * 0.01)) { const p = o.clone().addScaledVector(d, t); if (p.y <= this.city.heightAt(p.x, p.z) || p.y <= 0) { hit = p; break; } }
    if (this.tool === 'dispatch' && hit) { const k = this.dispatchKind; this.ui.toast(k === 'army' ? this.ground.dispatchTo(hit) : ['firehelo', 'airtanker', 'medevac', 'policeheli', 'gunship', 'fighter'].includes(k) ? this.air.dispatchTo(k as never, hit) : this.emergency.dispatchTo(k as never, hit), 'info'); this.audio.ui('click'); return; }
    if (this.tool === 'target' && hit) { this.ui.setAttackTarget(this.targetAt(hit)); return; }
    if (this.tool === 'road' && hit) { const { edge, dist } = this.roads.nearestEdge(hit.x, hit.z); if (dist < edge.width + 10 && !this.roads.nodes[edge.a].offmap && !this.roads.nodes[edge.b].offmap) { if (this.emergency.closures.has(edge.id) || this.emergency.pendingClose.has(edge.id)) this.emergency.requestReopen(edge); else this.emergency.requestClose(edge, true); this.ui.refreshDot(); this.audio.ui('click'); } return; }
    // threat picking in screen space
    let best: Threat | undefined, bd = 48; const v = new THREE.Vector3();
    for (const t of this.threats.active) { v.copy(t.pos).project(this.camera); if (v.z > 1) continue; const sx = (v.x + 1) / 2 * innerWidth, sy = (1 - v.y) / 2 * innerHeight; const dd = Math.hypot(sx - x, sy - y); if (dd < bd) { bd = dd; best = t; } }
    this.selected = best; this.ui.refreshSelection();
  }
  targetAt(p: THREE.Vector3) {
    for (const f of this.infra.list) if (Math.abs(p.x - f.pos.x) < f.w / 2 && Math.abs(p.z - f.pos.z) < f.d / 2) return { kind: 'facility' as const, pos: (f.tanks.find(t => t.alive)?.pos.clone() ?? f.pos.clone().setY(Math.min(8, f.h))), id: f.id, label: f.name };
    const bs = this.city.buildingsNear(p.x, p.z, 4); if (bs[0]) { const b = bs[0]; return { kind: 'building' as const, pos: new THREE.Vector3(b.def.x, b.def.h * 0.7, b.def.z), id: b.def.id, label: `Building #${b.def.id} (${Math.round(b.def.h)} m)` }; }
    return { kind: 'point' as const, pos: p.clone().setY(1), label: `Grid ${Math.round(p.x)}, ${Math.round(p.z)}` };
  }

  // ------------------------------------------------------------ SAVE / LOAD
  save() { store.set(SAVE_KEY, this.saveData()); this.ui.toast('💾 City state saved', 'good'); }
  saveData() {
    return { v: 1, city: this.cityId, seed: this.seed, time: this.time, hour: this.sky.hour, weather: this.sky.weather, wave: this.waves.wave, buildings: this.city.serialize(), infra: this.infra.serialize(),
      closures: [...this.emergency.closures.keys()], blocked: this.roads.edges.filter(e => e.blocked > 0).map(e => e.id), defense: [...this.defense.radars, ...this.defense.batteries].map(a => [Math.round(a.hp), 'ammo' in a ? Math.round((a as any).ammo) : 0]) };
  }
  load(fromBoot = false) {
    const d = store.get<any>(SAVE_KEY, null); if (!d) { this.ui.toast('No saved city state', 'warn'); return; }
    if (!fromBoot && (d.city !== this.cityId || d.seed !== this.seed)) { relaunch(d.city, { seed: d.seed, load: true }); return; }
    this.applySave(d);
  }
  /** Restore a saved/snapshotted state onto the current (same city & seed) world. */
  applySave(d: any) {
    if (!d || d.city !== this.cityId || d.seed !== this.seed) return;
    this.city.restore(d.buildings); this.infra.restore(d.infra); this.sky.setTime(d.hour); this.sky.setWeather(d.weather); this.waves.wave = d.wave;
    for (const id of d.blocked) this.roads.edges[id].blocked = 1;
    for (const id of d.closures) this.emergency.requestClose(this.roads.edges[id], true);
    const all = [...this.defense.radars, ...this.defense.batteries]; d.defense.forEach(([hp, ammo]: number[], i: number) => { const a = all[i]; if (!a) return; a.hp = hp; if (hp <= 0) this.defense.blast(a.pos, 1, 9999); if ('ammo' in a) (a as any).ammo = ammo; });
    this.ui.toast('📂 City state loaded', 'good');
  }

  private resize() {
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); this.renderer.setSize(innerWidth, innerHeight);
    this.post.setSize(innerWidth, innerHeight); this.ui.resize();
  }

  start() { this.renderer.setAnimationLoop(() => this.frame()); }

  /** Advance the simulation without rendering (used by automated tests and fast-forward). */
  stepSim(seconds: number, step = 0.1) {
    for (let t = 0; t < seconds; t += step) {
      this.time += step;
      if (this.timers.length) { const due = this.timers.filter(x => x.at <= this.time); this.timers = this.timers.filter(x => x.at > this.time); for (const x of due) x.fn(); }
      this.waves.update(step); this.pilot.update(step, step); this.threats.update(step); this.defense.update(step); this.infra.update(step);
      this.traffic.update(step); this.peds.update(step); this.emergency.update(step); this.sirens.update(step); this.air.update(step); this.ground.update(step);
      this.updaters = this.updaters.filter(u => u(step)); this.fx.update(step, step); this.city.update(step, this.camera);
    }
    this.city.updateLights(0.1, this.sky.night, this.infra.districtPower);
  }

  private frame() {
    this.clock.update(); const rdt = Math.min(0.05, this.clock.getDelta());
    const dt = this.paused ? 0 : rdt * this.timeScale;
    this.frames++; this.frameAcc += rdt; if (this.frameAcc > 0.5) { this.fps = this.frames / this.frameAcc; this.frames = 0; this.frameAcc = 0; }
    this.time += dt; this.waterTime.value += rdt;
    // scheduled callbacks (simulation time)
    if (this.timers.length) { const due = this.timers.filter(t => t.at <= this.time); this.timers = this.timers.filter(t => t.at > this.time); for (const t of due) t.fn(); }
    if (dt > 0) {
      this.waves.update(dt); this.pilot.update(dt, rdt); this.threats.update(dt); this.defense.update(dt);
      this.infraT += dt; if (this.infraT > 0.1) { this.infra.update(this.infraT); this.infraT = 0; }
      this.traffic.update(dt); this.peds.update(dt); this.emergency.update(dt); this.sirens.update(dt); this.air.update(dt); this.ground.update(dt);
      this.updaters = this.updaters.filter(u => u(dt));
    }
    if (dt === 0) this.pilot.update(0, rdt);
    this.fx.update(dt, rdt); this.city.update(dt, this.camera);
    this.lightT += rdt; if (this.lightT > 0.1) { this.city.updateLights(this.lightT, this.sky.night, this.infra.districtPower); this.lightT = 0; }
    this.cams.update(rdt); this.sky.update(rdt); this.audio.update(rdt); this.director.update(rdt);
    this.dynamicRes(rdt); // before drawing: resizing the canvas clears it, so doing this after the draw flashes black
    const stat = this.cams.cctv ? (1 - this.infra.comms) * 1.2 : 0;
    this.post.render(rdt, { ca: this.fx.aberration, heat: this.fx.heat, rain: this.sky.raining && this.cams.mode !== 'orbit', stat, cctv: this.cams.cctv, time: performance.now() / 1000 });
    if (this.settings.pip && this.profile.pip && this.threats.active.length && this.cams.mode !== 'chase') this.renderPip();
    this.ui.update(rdt);
  }
  private renderPip() {
    const r = this.renderer; const w = Math.round(innerWidth * 0.24), h = Math.round(w * 9 / 16); const x = innerWidth - w - 12, y = 70;
    r.setScissorTest(true); r.setScissor(x, innerHeight - y - h, w, h); r.setViewport(x, innerHeight - y - h, w, h); this.cams.pip.aspect = w / h; this.cams.pip.updateProjectionMatrix();
    r.render(this.scene, this.cams.pip); r.setScissorTest(false); r.setViewport(0, 0, innerWidth, innerHeight);
  }
  private slow = 0;
  private dynamicRes(rdt: number) {
    if (!this.settings.dynamicRes) return; this.resT += rdt; if (this.resT < 2) return; this.resT = 0;
    const target = this.settings.quality === 'ULTRA' ? 40 : 53; /* a 60 Hz screen must be able to climb back up */ const max = Math.min(devicePixelRatio, this.profile.pixelRatioMax);
    // already at the lowest resolution and still choppy for ~10 s: suggest LOW once
    if (this.settings.quality !== 'LOW' && this.pixelRatio <= 0.56 && this.fps < 24 && this.slow >= 0 && ++this.slow >= 5) { this.slow = -1; this.ui.toast('🐢 Running slowly? Pick “Normal phone” in ☰ → SYSTEM', 'warn'); }
    let pr = this.pixelRatio; if (this.fps < target - 6) pr = Math.max(0.55, pr - 0.1); else if (this.fps > target + 4) pr = Math.min(max, pr + 0.05);
    if (Math.abs(pr - this.pixelRatio) > 0.01) { this.pixelRatio = pr; this.renderer.setPixelRatio(pr); this.post.composer?.setPixelRatio(pr); this.resize(); }
  }
}
export function fmtTime(s: number) { s = Math.max(0, Math.floor(s)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }
