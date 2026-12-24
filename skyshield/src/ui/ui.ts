import * as THREE from 'three';
import type { Game } from '../core/game';
import { fmtTime } from '../core/game';
import { THREATS, ThreatKind, Target } from '../combat/threats';
import { PRESETS, Preset } from '../combat/waves';
import { BATTERY_SPEC, BatteryKind } from '../combat/defense';
import { CAM_LABELS, CamMode } from '../core/cameras';
import { BIOMES, CityId } from '../world/biomes';
import type { NpcMode, Quality, Weather } from '../core/settings';
import { RadarScope } from './radar';
import { relaunch } from '../core/settings';
import { PILOTABLE, STEERABLE } from '../combat/pilot';
import { isPhone, MODES } from '../core/settings';
import { AIR_LABEL, AirKind } from '../sim/air';

const $ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector(s) as T;
const TABS = ['WAVE', 'ATTACK', 'DEFENCE', 'CITY', 'DOT', 'ENV', 'SYSTEM'] as const;

/** Master Command Control Panel (tablet-first, landscape, large touch targets). */
export class UI {
  root!: HTMLElement; private tab: typeof TABS[number] = 'WAVE'; private radar!: RadarScope; private overlay!: CanvasRenderingContext2D;
  private attackKind: ThreatKind = 'loiter'; private salvo = 6; private colSize = 8; private attackTarget?: Target; private slowT = 0; private v = new THREE.Vector3();
  constructor(private game: Game) {}

  build() {
    const g = this.game;
    this.root = document.createElement('div'); this.root.id = 'hud'; document.body.appendChild(this.root);
    this.root.innerHTML = `
      <canvas id="overlay"></canvas>
      <header id="top">
        <div class="brand"><b>OPERATION SKYSHIELD</b><span>${g.city.biome.name}</span></div>
        <div id="wavechip" class="chip">STANDBY</div>
        <div class="chip" id="threatchip">THREATS 0</div>
        <div class="chip good" id="intchip">INTERCEPTS 0</div>
        <div class="chip" id="sirenchip">SIRENS: STANDBY</div>
        <div class="seg" id="timeseg">${['⏸', '0.25', '0.5', '1', '2'].map(s => `<button data-ts="${s}">${s === '⏸' ? s : s + '×'}</button>`).join('')}</div>
        <div class="chip dim" id="fps">-- FPS</div>
        <button id="flybtn" class="fly">🎮 FLY</button>
        <button class="icon" id="toggleP" title="Command panel">☰</button>
      </header>
      <aside id="panel"><div id="phandle" title="Tap to open/close · drag to resize"><span>❮</span></div><div class="phead"><b>COMMAND</b><button id="dockbtn" title="Move panel to the other side">⇄ Dock</button><button id="pclose" title="Close panel">✕</button></div><nav>${TABS.map(t => `<button data-tab="${t}">${t}</button>`).join('')}</nav><section id="tabbody"></section></aside>
      <button id="rhandle" title="Show / hide radar and telemetry">📡</button>
      <aside id="right"><canvas id="radar" width="260" height="260"></canvas><div id="tele"></div><div id="feed"></div></aside>
      <footer id="cams"><div id="camlabel"></div><div class="row">${(Object.keys(CAM_LABELS) as CamMode[]).filter(m => m !== 'event').map((m, i) => `<button data-cam="${m}">${i + 1} ${CAM_LABELS[m]}</button>`).join('')}<button data-cam="next">▶ Next</button><button id="pipbtn">PiP</button></div></footer>
      <div id="highlight"></div>
      <div id="selbox"></div>
      <div id="tooltip"></div>
      <div id="modal" class="hidden"></div>
      <div id="pilot" class="hidden">
        <div id="xhair"></div><div id="pwarn"></div><div id="ptele"></div>
        <div id="stick"><i></i></div>
        <div id="throttle"><b></b><span>THR</span></div>
        <div id="pbtns"><button id="pfire" class="fire">FIRE</button><button id="pboost">BOOST</button><button id="pcam">CAM</button><button id="pdet" class="warn">DETONATE</button><button id="pexit">EXIT</button></div>
      </div>`;
    this.overlay = ($('#overlay') as HTMLCanvasElement).getContext('2d')!;
    this.radar = new RadarScope(g, $('#radar'));
    this.root.addEventListener('click', e => this.click(e));
    this.root.addEventListener('input', e => this.input(e));
    this.root.addEventListener('change', e => this.input(e));
    this.root.style.setProperty('--ui', String(g.settings.uiScale));
    if (isPhone()) g.settings.panelOpen = false; // start with the city in view, not the panel
    this.applyLayout();
    this.renderTab(); this.resize(); this.refreshTime(); this.onCamera('orbit'); this.bindPilot(); this.bindPanel();
  }
  resize() { const c = $('#overlay') as HTMLCanvasElement | null; if (c) { const k = Math.min(2, devicePixelRatio || 1); c.width = Math.round(innerWidth * k); c.height = Math.round(innerHeight * k); this.overlay?.setTransform(k, 0, 0, k, 0, 0); } if (this.root) this.applyLayout(); }

  // ---------------------------------------------------------------- TABS
  private renderTab() {
    const g = this.game; const b = $('#tabbody'); document.querySelectorAll('#panel nav button').forEach(x => x.classList.toggle('on', (x as HTMLElement).dataset.tab === this.tab));
    const st = g.settings;
    switch (this.tab) {
      case 'WAVE': b.innerHTML = `
        <h3>Wave Control</h3>
        <label>Preset</label><div class="grid2">${(Object.keys(PRESETS) as Preset[]).map(p => `<button data-preset="${p}" class="${g.waves.preset === p ? 'on' : ''}">${PRESETS[p]}</button>`).join('')}</div>
        <label>Difficulty <output id="diffv">${g.waves.difficulty.toFixed(1)}×</output></label><input type="range" id="diff" min="0.5" max="3" step="0.1" value="${g.waves.difficulty}">
        <div class="grid3"><button class="big go" data-act="start">▶ START WAVE</button><button class="big warn" data-act="end">■ END WAVE</button><button class="big" data-act="restart">↻ RESTART</button></div>
        <label>Time</label><div class="grid5">${['⏸', '0.25', '0.5', '1', '2'].map(s => `<button data-ts="${s}">${s === '⏸' ? 'PAUSE' : s + '×'}</button>`).join('')}</div>
        <label>War Sirens</label><button data-act="autosiren" class="${st.autoSirens ? 'on' : ''}">${st.autoSirens ? '🔊 Sirens sound automatically when a wave starts' : '🔇 Automatic sirens OFF (civilians not warned)'}</button><div class="grid4">${['STANDBY', 'INCOMING', 'ALLCLEAR', 'TEST'].map(s => `<button data-siren="${s}" class="${g.sirens.state === s ? 'on' : ''}">${s === 'ALLCLEAR' ? 'ALL CLEAR' : s}</button>`).join('')}</div>
        <label>Cinematic Director</label><div class="grid2"><button data-act="autodir" class="${st.autoDirector ? 'on' : ''}">Auto slow-mo cuts: ${st.autoDirector ? 'ON' : 'OFF'}</button><button data-act="best">🎬 Replay best moment</button></div>
        <p class="hint">Waves end automatically when the last threat is gone. Recovery then begins: DOT clears debris, utility crews restore power.</p>`; break;
      case 'ATTACK': b.innerHTML = `
        <h3>Attack Spawner <small>(attacking side)</small></h3>
        <div class="grid2 threats">${(Object.keys(THREATS) as ThreatKind[]).filter(k => k !== 'bomb').map(k => `<button data-kind="${k}" class="${this.attackKind === k ? 'on' : ''}"><i style="background:${THREATS[k].color}"></i>${THREATS[k].name}</button>`).join('')}</div>
        <label>Salvo size <output id="salvov">${this.salvo}</output></label><input type="range" id="salvo" min="1" max="24" step="1" value="${this.salvo}">
        <label>Target</label><div class="grid2"><button data-act="tooltarget" class="${g.tool === 'target' ? 'on' : ''}">🎯 Tap map to set target</button><button data-act="cleartarget">Random targets</button></div>
        <div class="targetlbl">${this.attackTarget ? '🎯 ' + this.attackTarget.label : 'Random strategic targets'}</div>
        <button class="big go" data-act="launch">🚀 LAUNCH SALVO</button>
        <h3>🪖 Ground Assault</h3>
        <label>Armoured column size <output id="colv">${this.colSize}</output></label><input type="range" id="colsize" min="3" max="16" step="1" value="${this.colSize}">
        <div class="grid2"><button class="warn" data-act="column">🪖 Send enemy armoured column</button><button data-act="airsupport">🚁 Enemy air support (2 helis + 1 jet)</button></div>
        <p class="hint">Tanks, IFVs, troop trucks and rocket artillery enter on a highway, smash roadblocks and shell defences, infrastructure and buildings. Your army, gunships and fighters respond.</p>
        <h3>🎮 Pilot a Drone</h3>
        <div class="grid3">${PILOTABLE.map(k => `<button data-pilot="${k}"><i style="background:${THREATS[k].color}"></i> ${THREATS[k].short}</button>`).join('')}</div>
        <h3>🚀 Steer a Missile</h3>
        <div class="grid3">${STEERABLE.map(k => `<button data-pilot="${k}"><i style="background:${THREATS[k].color}"></i> ${THREATS[k].short}</button>`).join('')}</div>
        <div class="grid2"><button data-act="takesel">Take control of selected drone / missile</button><button data-act="hostile" class="${g.pilot.hostile ? 'on' : ''}">Defences target me: ${g.pilot.hostile ? 'ON' : 'OFF'}</button></div>
        <p class="hint">Left stick: climb/dive & turn · right slider: throttle · FIRE: bomb (UAV/UCAV) or strike · keys: WASD/arrows, R/F throttle, Shift boost, Space fire, C camera, Esc exit.</p>
        <p class="hint">${THREATS[this.attackKind].name}: ${Math.round(THREATS[this.attackKind].speed * 3.6)} km/h · RCS ${THREATS[this.attackKind].rcs} m² · warhead radius ${THREATS[this.attackKind].blastR || 'carries glide bombs'}${THREATS[this.attackKind].blastR ? ' m' : ''}</p>`; break;
      case 'DEFENCE': b.innerHTML = `
        <h3>Air Defence <small>(defending side)</small></h3>
        <label>NPC Defence</label><div class="grid4">${(['ENABLED', 'DISABLED', 'HYBRID', 'CINEMATIC'] as NpcMode[]).map(m => `<button data-npc="${m}" class="${st.npc === m ? 'on' : ''}">${m}</button>`).join('')}</div>
        <p class="hint">${{ ENABLED: 'AI detects, prioritises and fires on everything.', DISABLED: 'You fire every interceptor. Tap a threat, then choose a battery.', HYBRID: 'AI handles drones, rockets and cruise missiles — you own ballistic & hypersonic intercepts.', CINEMATIC: 'Fully automatic with auto-director camera cuts.' }[st.npc]}</p>
        <div class="grid2"><button data-act="ciws" class="${g.defense.ciwsAuto ? 'on' : ''}">CIWS autonomous: ${g.defense.ciwsAuto ? 'ON' : 'OFF'}</button><button data-act="resupply" ${g.waves.state === 'ACTIVE' ? 'disabled' : ''}>Resupply & repair batteries</button></div>
        <label>Manual Engagement</label><div id="selinfo" class="sel">No threat selected — tap a threat on screen or in the track list.</div>
        <div class="grid5">${(['auto', 'shorad', 'mrsam', 'abm', 'ciws'] as const).map(k => `<button data-fire="${k}" class="fire">${k === 'auto' ? 'BEST' : k === 'mrsam' ? 'MR-SAM' : k.toUpperCase()}</button>`).join('')}</div>
        <h3>🪖 Army & Air Force</h3>
        ${(['tank', 'ifv'] as const).map(k => `<label>${k === 'tank' ? '🪖 Army tanks' : '🪖 Army IFVs'} <output id="ar-${k}">${st.army[k]}</output></label><input type="range" data-army="${k}" min="0" max="16" step="1" value="${st.army[k]}">`).join('')}
        ${(['gunship', 'fighter'] as AirKind[]).map(k => `<label>${AIR_LABEL[k]} <output id="ai-${k}">${st.air[k]}</output></label><input type="range" data-air="${k}" min="0" max="10" step="1" value="${st.air[k]}">`).join('')}
        <div class="grid3 dispatch">${(['army', 'gunship', 'fighter'] as const).map(k => `<button data-dispatch="${k}" class="${g.tool === 'dispatch' && g.dispatchKind === k ? 'on' : ''}">${{ army: '🪖 Move army', gunship: '🚁 Gunship strike', fighter: '✈ Fighter patrol' }[k]}</button>`).join('')}</div>
        <div id="armyinfo" class="hint"></div>
        <label>Radar Tracks</label><div id="tracks" class="list"></div>
        <label>Batteries</label><div id="batts" class="list"></div>`; break;
      case 'CITY': b.innerHTML = `
        <h3>Infrastructure</h3><div id="facs" class="list"></div>
        <div class="grid2"><button class="warn" data-act="blackout">⚡ Trigger blackout (trip substations)</button><button data-act="restoregrid">🔧 Dispatch utility crews</button></div>
        <h3>Dispatch Units <small>(choose, then tap the map)</small></h3>
        <div class="grid4 dispatch">${(['fire', 'ladder', 'police', 'ems', 'dot', 'utility', 'engineer', 'convoy', 'firehelo', 'airtanker', 'medevac', 'policeheli'] as const).map(k => `<button data-dispatch="${k}" class="${g.tool === 'dispatch' && g.dispatchKind === k ? 'on' : ''}">${{ fire: '🚒 Engine', ladder: '🚒 Ladder', police: '🚓 Police', ems: '🚑 Ambulance', dot: '🚧 DOT', utility: '🔧 Utility', engineer: '🛠 Engineer', convoy: '🛠🚓🚒🚑 Convoy', firehelo: '🚁 Water drop', airtanker: '✈ Air tanker', medevac: '🚁 Air ambulance', policeheli: '🚁 Police heli' }[k]}</button>`).join('')}</div>
        <div class="grid2"><button data-act="dispatchoff" ${g.tool === 'dispatch' ? '' : 'disabled'}>Stop dispatch mode</button><button data-act="recall">↩ Recall all dispatched units</button></div>
        <h3>Reconstruction</h3>
        <div class="grid2"><button data-act="autorebuild" class="${st.autoRebuild ? 'on' : ''}">Auto-rebuild when calm: ${st.autoRebuild ? 'ON' : 'OFF'}</button><button data-act="rebuildnow">🏗 Rebuild now</button></div>
        <p class="hint">Once there is no wave, no threats in the air and fires are mostly out, crews clear rubble, cranes go up and buildings are rebuilt floor by floor.</p>
        <div class="grid2"><button data-act="repairall">Instant city repair (sandbox)</button><button data-act="extinguish">Extinguish all fires (sandbox)</button></div>
        <h3>Emergency Fleet <small>(vehicles per station)</small></h3>
        ${(['fire', 'ladder', 'police', 'ems', 'dot', 'utility', 'engineer'] as const).map(k => `<label>${{ fire: '🚒 Fire engines', ladder: '🚒 Ladder trucks', police: '🚓 Police cars', ems: '🚑 Ambulances', dot: '🚧 DOT trucks', utility: '🔧 Utility crews', engineer: '🛠 Engineering rigs (DOT yard)' }[k]} <output id="fl-${k}">${st.fleet[k]}</output></label><input type="range" data-fleet="${k}" min="0" max="${k === 'dot' ? 24 : 20}" step="1" value="${st.fleet[k]}">`).join('')}
        <h3>Emergency Aviation <small>(airbase + hospital helipads)</small></h3>
        ${(['firehelo', 'airtanker', 'medevac', 'policeheli'] as AirKind[]).map(k => `<label>${AIR_LABEL[k]} <output id="ai-${k}">${st.air[k]}</output></label><input type="range" data-air="${k}" min="0" max="${k === 'policeheli' ? 4 : 10}" step="1" value="${st.air[k]}">`).join('')}
        <button data-act="svchl" class="${st.svcHighlight ? 'on' : ''}">Highlight responding vehicles: ${st.svcHighlight ? 'ON' : 'OFF'}</button>
        <label>Emergency Services</label><div id="svc" class="list"></div>
        <label>Active Incidents</label><div id="incs" class="list"></div>`; break;
      case 'DOT': b.innerHTML = `
        <h3>Department of Transportation</h3>
        <button class="big ${g.tool === 'road' ? 'on' : ''}" data-act="toolroad">🚧 Close / Reopen road mode: ${g.tool === 'road' ? 'ON — tap a road segment' : 'OFF'}</button>
        <div class="grid2"><button data-act="reroute" class="${st.rerouting ? 'on' : ''}">Traffic rerouting: ${st.rerouting ? 'ON' : 'OFF'}</button><button data-act="dotclear">Dispatch repair crews</button></div>
        <div class="grid2"><button data-act="closehwy">Close all highways</button><button data-act="openall">Reopen all roads</button></div>
        <label>Closures & debris</label><div id="closures" class="list"></div>
        <div id="trafficstats" class="hint"></div>`; this.refreshDot(); break;
      case 'ENV': b.innerHTML = `
        <h3>Environment & Graphics</h3>
        <label>Time of day <output id="todv">${hh(g.sky.hour)}</output></label><input type="range" id="tod" min="0" max="24" step="0.05" value="${g.sky.hour}">
        <div class="grid4"><button data-hour="6.3">Sunrise</button><button data-hour="12">Noon</button><button data-hour="18.4">Sunset</button><button data-hour="0.5">Midnight</button></div>
        <label>Brightness <output id="briv">${Math.round(st.brightness * 100)}%</output></label><input type="range" id="bri" min="0.4" max="1.5" step="0.05" value="${st.brightness}">
        <label>Weather</label><div class="grid3">${(['CLEAR', 'OVERCAST', 'RAIN', 'STORM', 'FOG', 'DUST'] as Weather[]).map(w => `<button data-weather="${w}" class="${g.sky.weather === w ? 'on' : ''}">${w === 'STORM' ? 'THUNDERSTORM' : w === 'DUST' ? 'DUST STORM' : w}</button>`).join('')}</div>
        <label>Mode <small>(reloads)</small></label><div class="modes">${MODES.map(m => `<button data-quality="${m.q}" class="${st.quality === m.q ? 'on' : ''}"><b>${m.icon} ${m.name}</b><span>${m.note}</span></button>`).join('')}</div><button data-quality="ULTRA" class="${st.quality === 'ULTRA' ? 'on' : ''}" style="width:100%">Ultra detail (strong computers only)</button>
        <div class="grid2"><button data-act="dynres" class="${st.dynamicRes ? 'on' : ''}">Dynamic resolution: ${st.dynamicRes ? 'ON' : 'OFF'}</button><button data-act="pip" class="${st.pip ? 'on' : ''}">Picture-in-picture: ${st.pip ? 'ON' : 'OFF'}</button></div>
        <label>UI scale <output>${st.uiScale.toFixed(2)}</output></label><input type="range" id="uiscale" min="0.75" max="1.5" step="0.05" value="${st.uiScale}">
        <label>Volume</label><input type="range" id="vol" min="0" max="1" step="0.05" value="${st.volume}">`; break;
      case 'SYSTEM': b.innerHTML = `
        <h3>City Select <small>(rebuilds world)</small></h3>
        <div class="cities">${(Object.keys(BIOMES) as CityId[]).map(c => `<button data-city="${c}" class="${g.cityId === c ? 'on' : ''}"><b>${BIOMES[c].name}</b><span>${BIOMES[c].tagline}</span></button>`).join('')}</div>
        <div class="grid3"><button data-act="save">💾 Save city state</button><button data-act="load">📂 Load</button><button data-act="report">📊 Last report</button></div>
        <h3>Controls</h3><p class="hint">Touch: drag = orbit/look · pinch = zoom · two-finger drag = pan · twist = rotate · tap = select threat / use tool.<br>Mouse: drag = orbit · right-drag = pan · wheel = zoom.<br>Keys: 1-7 cameras · Tab next · WASD/QE move · Shift boost · Space pause.<br>Radar: tap to change range (6 / 30 / 110 km).</p>
        <p class="hint">Renderer: Three.js WebGL2 · ${g.renderer.capabilities.maxTextures} tex units · ${g.city.buildings.length} buildings · ${g.roads.edges.length} road segments · ${g.traffic.cars.length} cars · ${g.peds.peds.length} pedestrians</p>`; break;
    }
    this.refreshSelection();
  }

  // ---------------------------------------------------------------- INPUT
  private click(e: Event) {
    const t = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null; if (!t) return; const g = this.game; const d = t.dataset;
    g.audio.ui('click');
    if (t.id === 'toggleP' || t.id === 'pclose') { this.setPanel(!g.settings.panelOpen); return; }
    if (t.id === 'dockbtn') { g.settings.panelRight = !g.settings.panelRight; g.saveSettings(); this.applyLayout(); return; }
    if (t.id === 'rhandle') { g.settings.radarOpen = !g.settings.radarOpen; g.saveSettings(); this.applyLayout(); return; }
    if (t.id === 'modal') { ($('#modal [data-act="closemodal"]') as HTMLElement | null)?.click(); return; } // tap outside a dialog closes it
    if (t.id === 'flybtn') { this.hangar(); return; }
    if (d.hangar) { $('#modal').classList.add('hidden'); this.setPanel(false); g.pilot.launch(d.hangar as ThreatKind); return; }
    if (t.id === 'pipbtn') { g.settings.pip = !g.settings.pip; g.saveSettings(); this.renderTab(); return; }
    if (d.tab) { this.tab = d.tab as typeof TABS[number]; this.renderTab(); return; }
    if (d.ts) { if (d.ts === '⏸') g.togglePause(); else g.setScale(parseFloat(d.ts)); return; }
    if (d.cam === 'pilot' && !g.pilot.active) { this.hangar(); return; }
    if (d.cam) { if (d.cam === 'next') g.cams.cycle(); else g.cams.set(d.cam as CamMode, g.cams.mode === d.cam ? -1 : 0); return; }
    if (d.preset) { g.waves.preset = d.preset as Preset; this.renderTab(); return; }
    if (d.siren) { g.sirens.set(d.siren as never); this.renderTab(); return; }
    if (d.kind) { this.attackKind = d.kind as ThreatKind; this.renderTab(); return; }
    if (d.npc) { g.settings.npc = d.npc as NpcMode; g.saveSettings(); this.renderTab(); this.toast(`NPC defence: ${d.npc}`, 'info'); return; }
    if (d.fire) { const th = g.selected; if (!th || !th.alive) { this.toast('Select a threat first', 'warn'); return; }
      if (d.fire === 'ciws') { const b = g.defense.batteries.filter(b => b.kind === 'ciws' && b.alive).sort((a, b) => a.pos.distanceTo(th.pos) - b.pos.distanceTo(th.pos))[0]; if (b) { b.target = th; this.toast(`${b.name} slewing to ${th.label}`, 'info'); } return; }
      this.toast(g.defense.manualFire(d.fire as BatteryKind | 'auto', th), 'info'); return; }
    if (d.selthreat) { g.selected = g.threats.active.find(x => x.id === Number(d.selthreat)); this.refreshSelection(); return; }
    if (d.hour) { g.sky.setTime(parseFloat(d.hour)); g.settings.timeOfDay = g.sky.hour; g.saveSettings(); this.renderTab(); return; }
    if (d.weather) { g.sky.setWeather(d.weather as Weather); g.settings.weather = d.weather as Weather; g.saveSettings(); this.renderTab(); return; }
    if (d.quality) { g.settings.quality = d.quality as Quality; g.saveSettings(); relaunch(g.cityId, { seed: g.seed }); return; }
    if (d.city) { relaunch(d.city); return; }
    if (d.pilot) { this.setPanel(false); g.pilot.launch(d.pilot as ThreatKind); return; }
    if (d.closeedge) { const ed = g.roads.edges[Number(d.closeedge)]; g.emergency.requestReopen(ed); this.refreshDot(); return; }
    if (d.camfac !== undefined) { g.cams.set('facility', Number(d.camfac)); return; }
    if (d.engineer !== undefined) { this.toast(g.emergency.sendEngineers(g.infra.list[Number(d.engineer)]), 'info'); return; }
    if (d.dispatch) { g.tool = 'dispatch'; g.dispatchKind = d.dispatch as typeof g.dispatchKind; this.renderTab(); this.toast('Tap the map where the unit should go', 'info'); return; }
    switch (d.act) {
      case 'start': g.waves.start(); this.renderTab(); break;
      case 'end': g.waves.end(); break;
      case 'restart': relaunch(g.cityId, { seed: g.seed }); break;
      case 'autodir': g.settings.autoDirector = !g.settings.autoDirector; g.saveSettings(); this.renderTab(); break;
      case 'best': { const m = g.director.best(); if (m) g.director.focus(m); else this.toast('No dramatic moments yet', 'warn'); break; }
      case 'tooltarget': g.tool = g.tool === 'target' ? 'none' : 'target'; this.renderTab(); this.toast(g.tool === 'target' ? 'Tap a building, facility or ground point' : 'Target tool off', 'info'); break;
      case 'cleartarget': this.attackTarget = undefined; g.tool = 'none'; this.renderTab(); break;
      case 'launch': g.waves.spawnManual(this.attackKind, this.salvo, this.attackTarget); this.toast(`Launched ${this.salvo}× ${THREATS[this.attackKind].name}`, 'alert'); break;
      case 'ciws': g.defense.ciwsAuto = !g.defense.ciwsAuto; this.renderTab(); break;
      case 'resupply': g.defense.resupply(); g.defense.repairAll(); this.toast('Batteries rearmed and repaired', 'good'); break;
      case 'blackout': for (const s of g.infra.byKind('substation')) { s.tripped = 45; g.fx.sparks(s.pos, 50, 25, true); } this.toast('⚡ Substations tripped — citywide blackout', 'alert'); break;
      case 'restoregrid': for (const s of g.infra.byKind('substation')) s.tripped = 0; g.waves.state = g.waves.state === 'ACTIVE' ? 'ACTIVE' : 'RECOVERY'; this.toast('Utility crews dispatched', 'good'); break;
      case 'repairall': for (const f of g.infra.list) f.hp = f.maxHp; for (const tk of g.infra.list.flatMap(f => f.tanks)) { tk.alive = true; tk.hp = 140; } this.toast('Infrastructure restored (sandbox)', 'good'); break;
      case 'extinguish': for (const f of g.fx.fires) f.intensity = 0.01; break;
      case 'toolroad': g.tool = g.tool === 'road' ? 'none' : 'road'; this.renderTab(); break;
      case 'reroute': g.settings.rerouting = !g.settings.rerouting; g.saveSettings(); this.renderTab(); break;
      case 'dotclear': for (const e of g.roads.edges) if (e.blocked > 0 || g.emergency.closures.has(e.id)) g.emergency.requestReopen(e); this.toast('DOT crews dispatched to all closures', 'info'); break;
      case 'closehwy': for (const e of g.roads.edges) if (e.highway && !g.roads.nodes[e.a].offmap && !g.roads.nodes[e.b].offmap) g.emergency.requestClose(e, true); this.toast('DOT dispatched to close all highway segments', 'info'); break;
      case 'openall': for (const e of g.roads.edges) if (g.emergency.closures.has(e.id) || g.emergency.pendingClose.has(e.id)) g.emergency.requestReopen(e); break;
      case 'dynres': g.settings.dynamicRes = !g.settings.dynamicRes; g.saveSettings(); this.renderTab(); break;
      case 'pip': g.settings.pip = !g.settings.pip; g.saveSettings(); this.renderTab(); break;
      case 'save': g.save(); break;
      case 'load': g.load(); break;
      case 'report': if (g.lastReport) this.showReport(g.lastReport); else this.toast('No wave completed yet', 'warn'); break;
      case 'takesel': { const th = g.selected; if (!th || !th.alive || ![...PILOTABLE, ...STEERABLE].includes(th.kind)) { this.toast('Select a flying drone or missile first (tap it)', 'warn'); break; } this.setPanel(false); g.pilot.take(th); break; }
      case 'column': this.toast(g.ground.spawnColumn(this.colSize), 'alert'); break;
      case 'airsupport': g.waves.spawnManual('attackheli', 2); g.waves.spawnManual('strikejet', 1); this.toast('Enemy attack helicopters and a strike jet inbound', 'alert'); break;
      case 'autosiren': g.settings.autoSirens = !g.settings.autoSirens; g.saveSettings(); if (!g.settings.autoSirens && g.sirens.state !== 'STANDBY') g.sirens.set('STANDBY'); this.renderTab(); break;
      case 'dispatchoff': g.tool = 'none'; this.renderTab(); break;
      case 'recall': this.toast(`↩ ${g.emergency.recall()} units recalled to base`, 'info'); break;
      case 'autorebuild': g.settings.autoRebuild = !g.settings.autoRebuild; g.saveSettings(); this.renderTab(); break;
      case 'rebuildnow': if (g.waves.state === 'ACTIVE') { this.toast('Cannot rebuild during an active wave', 'warn'); break; } g.city.forceRebuild = true; this.toast('🏗 Reconstruction crews mobilised', 'good'); break;
      case 'svchl': g.settings.svcHighlight = !g.settings.svcHighlight; g.saveSettings(); this.renderTab(); break;
      case 'hostile': g.pilot.hostile = !g.pilot.hostile; this.renderTab(); if (!$('#modal').classList.contains('hidden') && $('#modal .hangar')) this.hangar(); break;
      case 'closemodal': $('#modal').classList.add('hidden'); break;
    }
  }
  private input(e: Event) {
    const t = e.target as HTMLInputElement; const g = this.game; const v = parseFloat(t.value);
    if (t.id === 'diff') { g.waves.difficulty = v; $('#diffv').textContent = v.toFixed(1) + '×'; }
    if (t.id === 'salvo') { this.salvo = v; $('#salvov').textContent = String(v); }
    if (t.id === 'tod') { g.sky.setTime(v); g.settings.timeOfDay = v; $('#todv').textContent = hh(v); if (e.type === 'change') g.saveSettings(); }
    if (t.id === 'uiscale') { g.settings.uiScale = v; this.root.style.setProperty('--ui', String(v)); g.saveSettings(); }
    if (t.id === 'bri') { g.settings.brightness = v; $('#briv').textContent = `${Math.round(v * 100)}%`; if (e.type === 'change') g.saveSettings(); }
    if (t.id === 'vol') { g.settings.volume = v; g.saveSettings(); }
    const ak = t.dataset.air as AirKind | undefined; if (ak) { $(`#ai-${ak}`).textContent = String(v); if (e.type === 'change') { g.settings.air[ak] = v; g.saveSettings(); g.air.setFleet(ak, v); } }
    const rk = t.dataset.army as 'tank' | 'ifv' | undefined; if (rk) { $(`#ar-${rk}`).textContent = String(v); if (e.type === 'change') { g.settings.army[rk] = v; g.saveSettings(); g.ground.setArmy(rk, v); } }
    if (t.id === 'colsize') { this.colSize = v; $('#colv').textContent = String(v); }
    const fk = t.dataset.fleet as keyof typeof g.settings.fleet | undefined;
    if (fk) { $(`#fl-${fk}`).textContent = String(v); if (e.type === 'change') { g.settings.fleet[fk] = v; g.saveSettings(); g.emergency.setFleet(fk, v); } }
  }

  // ---------------------------------------------------------------- PUBLIC HOOKS
  toast(msg: string, type: 'info' | 'good' | 'warn' | 'alert' = 'info') {
    const f = document.getElementById('feed'); if (!f) return; const d = document.createElement('div'); d.className = 'toast ' + type; d.textContent = `${fmtTime(this.game.time)}  ${msg}`; f.prepend(d);
    while (f.children.length > 7) f.lastChild!.remove(); setTimeout(() => d.classList.add('old'), 9000);
  }
  highlight(label: string, fn: () => void) { const h = $('#highlight'); h.innerHTML = `<button>🎬 ${label} — watch in slow-mo</button>`; h.classList.add('show'); (h.firstChild as HTMLElement).onclick = () => { fn(); h.classList.remove('show'); }; clearTimeout(this.slowT); this.slowT = window.setTimeout(() => h.classList.remove('show'), 6000); }
  onCamera(mode: CamMode) { document.querySelectorAll('#cams button[data-cam]').forEach(b => b.classList.toggle('on', (b as HTMLElement).dataset.cam === mode)); document.body.classList.toggle('cctv', mode === 'dot' || mode === 'facility'); }
  refreshTime() { const g = this.game; document.querySelectorAll('[data-ts]').forEach(b => { const s = (b as HTMLElement).dataset.ts!; b.classList.toggle('on', s === '⏸' ? g.paused : !g.paused && parseFloat(s) === g.timeScale); }); }
  setAttackTarget(t: Target) { this.attackTarget = t; this.game.tool = 'none'; this.toast(`Target set: ${t.label}`, 'info'); if (this.tab === 'ATTACK') this.renderTab(); }
  refreshSelection() {
    const el = document.getElementById('selinfo'); const t = this.game.selected; if (!el) return;
    if (!t || !t.alive) { el.textContent = 'No threat selected — tap a threat on screen or in the track list.'; return; }
    el.innerHTML = `<b style="color:${t.def.color}">${t.label}</b> ${t.def.name}<br>ALT ${Math.round(t.pos.y)} m · ${Math.round(t.vel.length() * 3.6)} km/h · TTI ${Math.round(this.game.threats.timeToImpact(t))} s · ${t.detected ? 'TRACKED' : '<span class="bad">NO TRACK</span>'} · target ${t.target.label}`;
  }
  refreshDot() {
    const g = this.game; const el = document.getElementById('closures'); if (!el) return;
    const rows = g.roads.edges.filter(e => g.emergency.closures.has(e.id) || g.emergency.pendingClose.has(e.id) || e.blocked > 0);
    el.innerHTML = rows.length ? rows.map(e => `<div class="li"><span>${e.name}</span><span class="${e.blocked > 0 ? 'bad' : 'warn'}">${e.blocked > 0 ? `DEBRIS ${Math.round(e.blocked * 100)}%` : g.emergency.closures.has(e.id) ? 'CLOSED' : 'DOT EN ROUTE'}</span><button data-closeedge="${e.id}">Reopen</button></div>`).join('') : '<div class="li dim">All roads open</div>';
    const ts = document.getElementById('trafficstats'); if (ts) ts.textContent = `Cars stopped: ${g.traffic.jammed} · reroutes: ${Math.round(g.traffic.stats.rerouted)} · vehicles destroyed: ${g.traffic.stats.destroyed}`;
  }
  showReport(r: Record<string, string | number>) {
    const m = $('#modal'); m.classList.remove('hidden');
    m.innerHTML = `<div class="card"><h2>Battle Damage & Resilience Report</h2><div class="rep">${Object.entries(r).map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div><p class="hint">Recovery phase active: DOT crews clear debris and utility crews restore the grid.</p><button class="big" data-act="closemodal">Continue</button></div>`;
  }

  // ---------------------------------------------------------------- LAYOUT (panel open/close, dock side, width, radar column)
  setPanel(open: boolean) { this.game.settings.panelOpen = open; this.game.saveSettings(); this.applyLayout(); }
  applyLayout() {
    const s = this.game.settings; const r = this.root; const phone = isPhone(), tall = innerHeight > innerWidth;
    document.body.classList.toggle('phone', phone); document.body.classList.toggle('tall', tall); document.body.classList.toggle('compact', innerWidth < 1000);
    r.classList.toggle('collapsed', !s.panelOpen); r.classList.toggle('dock-right', s.panelRight); r.classList.toggle('hide-right', !s.radarOpen);
    r.style.setProperty('--pw', `${Math.round(Math.min(Math.max(s.panelW, 260), innerWidth * 0.7))}px`);
    const arrow = $('#phandle span'); if (arrow) arrow.textContent = (s.panelOpen !== s.panelRight) ? '❮' : '❯';
  }
  private bindPanel() {
    const h = $('#phandle'); let sx = 0, sw = 0, moved = false;
    h.addEventListener('pointerdown', e => { h.setPointerCapture(e.pointerId); sx = e.clientX; sw = this.game.settings.panelW; moved = false; });
    h.addEventListener('pointermove', e => { if (!h.hasPointerCapture(e.pointerId)) return; const dx = (e.clientX - sx) * (this.game.settings.panelRight ? -1 : 1); if (Math.abs(dx) > 6) moved = true;
      if (moved && this.game.settings.panelOpen) { this.game.settings.panelW = Math.min(Math.max(sw + dx, 260), innerWidth * 0.7); this.applyLayout(); } });
    h.addEventListener('pointerup', () => { if (!moved) this.setPanel(!this.game.settings.panelOpen); else this.game.saveSettings(); });
  }
  /** Drone hangar: pick an airframe to fly yourself. */
  hangar() {
    const g = this.game; const m = $('#modal'); m.classList.remove('hidden');
    const role: Record<string, string> = { fpv: 'Racing kamikaze quad · fastest turns · hovers · tiny radar signature', firedrone: 'Incendiary kamikaze · sets buildings on fire instead of exploding', vtol: 'Quadplane · hovers like a quad, flies like a plane · 2 glide bombs', micro: 'Agile quadcopter · hovers · small warhead · hard to detect', loiter: 'Delta-wing kamikaze · swarm munition · strikes what you aim at', jetdrone: 'Fast turbojet attacker · boost · big warhead', heavy: 'Large armed UAV · slow & stable · 4 guided glide bombs', stealth: 'Stealth flying wing · near-invisible to radar · 2 heavy bombs' };
    m.innerHTML = `<div class="card"><button class="mclose" data-act="closemodal" aria-label="Close">✕</button><h2>🎮 Hangar — choose what to fly</h2><div class="hangar">${PILOTABLE.map(k => `<button data-hangar="${k}"><i style="background:${THREATS[k].color}"></i><b>${THREATS[k].name}</b><span>${role[k]}</span><em>${Math.round(THREATS[k].speed * 3.6)} km/h</em></button>`).join('')}</div>
      <h2>🚀 Steer a missile</h2><div class="hangar">${STEERABLE.map(k => `<button data-hangar="${k}"><i style="background:${THREATS[k].color}"></i><b>${THREATS[k].name}</b><span>${{ firemissile: 'FIRE bursts it in the air and rains burning thermite on your crosshair', cruise: 'Low and nimble · weave between towers · big warhead', cluster: 'FIRE splits it into 14 bomblets over your crosshair', supersonic: 'Very fast · wide turns · heavy hit', ballistic: 'Starts 3 km up · dive it straight down · huge blast', hypersonic: 'Fastest · hard to steer · huge blast' }[k as 'cruise']}</span></button>`).join('')}</div>
      <div class="grid2"><button data-act="hostile" class="${g.pilot.hostile ? 'on' : ''}">Defences shoot at me: ${g.pilot.hostile ? 'ON (harder)' : 'OFF (free flight)'}</button><button data-act="closemodal">Cancel</button></div>
      <p class="hint"><b>Touch:</b> left stick = climb / dive and turn · right slider = speed · FIRE = strike or drop bomb on the crosshair · BOOST · CAM = behind / cockpit view · EXIT.<br><b>Keyboard:</b> W/S climb-dive · A/D turn · R/F speed · Shift boost · Space fire · C camera · Esc exit.<br>Tip: you can also tap any enemy drone in the sky, then ATTACK → “Take control of selected drone”.</p></div>`;
  }

  // ---------------------------------------------------------------- PILOT HUD
  pilotHud(on: boolean) { $('#pilot').classList.toggle('hidden', !on); document.body.classList.toggle('piloting', on); if (on) this.setThrottle(this.game.pilot.throttle); }
  private setThrottle(v: number) { this.game.pilot.throttle = v; ($('#throttle b') as HTMLElement).style.height = `${Math.round(v * 100)}%`; }
  private bindPilot() {
    const p = this.game.pilot; const stick = $('#stick'), knob = $('#stick i'), thr = $('#throttle');
    const stickMove = (e: PointerEvent) => { const r = stick.getBoundingClientRect(); const R = r.width / 2; let x = (e.clientX - r.left - R) / R, y = -(e.clientY - r.top - R) / R; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } p.stick.set(x, y); knob.style.transform = `translate(${x * R * 0.6}px, ${-y * R * 0.6}px)`; };
    stick.addEventListener('pointerdown', e => { stick.setPointerCapture(e.pointerId); stickMove(e); });
    stick.addEventListener('pointermove', e => { if (stick.hasPointerCapture(e.pointerId)) stickMove(e); });
    const release = () => { p.stick.set(0, 0); knob.style.transform = ''; }; stick.addEventListener('pointerup', release); stick.addEventListener('pointercancel', release);
    const thrMove = (e: PointerEvent) => { const r = thr.getBoundingClientRect(); this.setThrottle(clamp01(1 - (e.clientY - r.top) / r.height)); };
    thr.addEventListener('pointerdown', e => { thr.setPointerCapture(e.pointerId); thrMove(e); }); thr.addEventListener('pointermove', e => { if (thr.hasPointerCapture(e.pointerId)) thrMove(e); });
    $('#pfire').addEventListener('pointerdown', () => p.fire()); $('#pdet').addEventListener('pointerdown', () => p.detonate());
    $('#pcam').addEventListener('click', () => { p.fpv = !p.fpv; }); $('#pexit').addEventListener('click', () => p.exit());
    const b = $('#pboost'); b.addEventListener('pointerdown', () => { p.boosting = true; b.classList.add('on'); }); const off = () => { p.boosting = false; b.classList.remove('on'); }; b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off);
  }
  private pilotFrame() {
    const g = this.game; const p = g.pilot; const t = p.th; if (!t || !t.alive) return;
    const bomber = t.kind === 'heavy' || t.kind === 'stealth' || t.kind === 'vtol';
    $('#pfire').textContent = bomber ? `💣 BOMB (${t.bombs})` : t.kind === 'firemissile' ? '🔥 RAIN FIRE' : t.kind === 'cluster' ? '💥 SPLIT' : t.def.effect === 'incendiary' ? '🔥 IGNITE' : p.missile ? '💥 DETONATE' : '💥 STRIKE'; $('#pdet').style.display = bomber ? '' : 'none';
    const hd = ((-p.yaw * 180 / Math.PI) % 360 + 540) % 360;
    $('#ptele').innerHTML = `<b>${t.label}</b> ${t.def.name}<br>ALT ${Math.round(t.pos.y)} m · AGL ${Math.round(t.pos.y - g.city.heightAt(t.pos.x, t.pos.z))} m · ${Math.round(t.vel.length() * 3.6)} km/h · HDG ${Math.round(hd)}° · HP ${Math.max(0, Math.round(t.hp / t.def.hp * 100))}%${p.aim ? `<br>AIM ${Math.round(p.aim.distanceTo(t.pos))} m · ${g.targetAt(p.aim).label}` : ''}`;
    const w: string[] = []; if (p.missileInbound) w.push('⚠ MISSILE INBOUND'); else if (t.detected) w.push('RADAR TRACKING'); if (t.pos.y - g.city.heightAt(t.pos.x, t.pos.z) < 30 && t.vel.y < -2) w.push('PULL UP');
    const pw = $('#pwarn'); pw.textContent = w.join(' · '); pw.className = p.missileInbound ? 'blink' : '';
  }

  // ---------------------------------------------------------------- PER-FRAME
  private slowUpd = 0;
  update(rdt: number) {
    const g = this.game; this.radar.draw(rdt); this.drawOverlay(); this.pilotFrame();
    $('#camlabel').textContent = g.cams.label + (g.cams.cctv ? `  ·  ${new Date().toLocaleTimeString()}${g.infra.comms < 0.7 ? '  ·  SIGNAL DEGRADED' : ''}` : '');
    this.slowUpd -= rdt; if (this.slowUpd > 0) return; this.slowUpd = 0.25;
    const w = g.waves; const act = g.threats.active.length; const small = document.body.classList.contains('compact');
    const wc = $('#wavechip'); wc.textContent = small ? (w.state === 'ACTIVE' ? `WAVE ${w.wave} · ${fmtTime(w.t)}` : w.state === 'RECOVERY' ? 'RECOVERY' : 'STANDBY') : w.state === 'ACTIVE' ? `WAVE ${w.wave} · ${PRESETS[w.preset].toUpperCase()} · ${fmtTime(w.t)}` : w.state === 'RECOVERY' ? `RECOVERY · WAVE ${w.wave} ENDED` : 'STANDBY'; wc.className = 'chip ' + (w.state === 'ACTIVE' ? 'alert' : w.state === 'RECOVERY' ? 'warn' : '');
    $('#threatchip').textContent = small ? `⚠ ${act}` : `THREATS ${act}`; $('#threatchip').className = 'chip ' + (act ? 'alert' : '');
    $('#intchip').textContent = small ? `✔ ${g.threats.stats.intercepted} · 💥 ${g.threats.stats.impacts}` : `INTERCEPTS ${g.threats.stats.intercepted} · IMPACTS ${g.threats.stats.impacts}`;
    $('#sirenchip').textContent = `SIRENS: ${g.sirens.state}`; $('#sirenchip').className = 'chip ' + (g.sirens.state === 'INCOMING' ? 'alert blink' : g.sirens.state === 'ALLCLEAR' ? 'good' : '');
    $('#fps').textContent = `${Math.round(g.fps)} FPS · ${g.settings.quality} · ${g.pixelRatio.toFixed(2)}x`;
    // telemetry
    const hs = g.infra.byKind('hospital'); const beds = hs.reduce((a, h) => a + (h.beds ?? 0), 0), occ = hs.reduce((a, h) => a + (h.occupied ?? 0), 0);
    const bar = (n: string, v: number, txt?: string) => `<div class="bar"><span>${n}</span><i><b style="width:${Math.round(v * 100)}%;background:${v > 0.66 ? '#3cff8c' : v > 0.33 ? '#ffc040' : '#ff4a3a'}"></b></i><em>${txt ?? Math.round(v * 100) + '%'}</em></div>`;
    $('#tele').innerHTML = bar('GRID', g.infra.grid) + bar('GAS', g.infra.gasPressure) + bar('WATER', g.infra.water) + bar('COMMS', g.infra.comms) + bar('HOSPITAL', 1 - occ / Math.max(1, beds), `${occ}/${beds}`) +
      `<div class="bar"><span>FIRES</span><em class="${g.fx.fires.length ? 'bad' : ''}">${g.fx.fires.length} active</em></div><div class="bar"><span>SHELTERED</span><em>${g.peds.stats.sheltered}</em></div>`;
    // tab-specific live data
    if (this.tab === 'DEFENCE') {
      const tr = g.threats.active.filter(t => t.detected && t.t >= 0).sort((a, b) => g.threats.timeToImpact(a) - g.threats.timeToImpact(b)).slice(0, 14);
      $('#tracks').innerHTML = tr.length ? tr.map(t => `<button class="li ${g.selected === t ? 'on' : ''}" data-selthreat="${t.id}"><span style="color:${t.def.color}">${t.label}</span><span>${Math.round(t.pos.y)} m</span><span>${Math.round(g.threats.timeToImpact(t))} s</span><span>${t.engaged ? '⇢' + t.engaged : ''}</span></button>`).join('') : '<div class="li dim">No radar tracks</div>';
      $('#batts').innerHTML = g.defense.batteries.map(b => `<div class="li"><span>${b.name}</span><i class="mini"><b style="width:${Math.max(0, b.ammo) / b.maxAmmo * 100}%"></b></i><span class="${b.alive ? (b.reloadT > 0 ? 'warn' : '') : 'bad'}">${b.alive ? (b.reloadT > 0 ? 'RELOAD' : `${Math.max(0, Math.floor(b.ammo))}/${b.maxAmmo}`) : 'LOST'}</span></div>`).join('') +
        g.defense.radars.map(r => `<div class="li"><span>📡 ${r.name}</span><span class="${r.alive ? 'good' : 'bad'}">${r.alive ? 'ONLINE' : 'DESTROYED'}</span></div>`).join('');
      this.refreshSelection();
      const ai = document.getElementById('armyinfo'); if (ai) { const en = g.ground.units.filter(u => u.side === 'enemy' && u.alive).length, fr = g.ground.units.filter(u => u.side === 'friend' && u.alive).length; ai.textContent = `Enemy vehicles: ${en} · Army vehicles: ${fr} · destroyed ${g.ground.stats.enemyDestroyed} / lost ${g.ground.stats.friendLost} · gunships airborne ${g.air.count('gunship')[0]} · fighters airborne ${g.air.count('fighter')[0]} (kills ${g.air.stats.kills})`; }
    }
    if (this.tab === 'CITY') {
      $('#facs').innerHTML = g.infra.list.map((f, i) => `<div class="li"><button data-camfac="${i}">📷</button>${['powerplant', 'substation', 'gasfield', 'tankfarm', 'water', 'comms'].includes(f.kind) ? `<button data-engineer="${i}" title="Send engineering convoy">🛠</button>` : ''}<span>${f.name}</span><i class="mini"><b style="width:${f.hp / f.maxHp * 100}%"></b></i><span class="${g.infra.online(f) ? 'good' : 'bad'}">${f.tripped > 0 ? 'TRIPPED' : g.infra.online(f) ? (f.repairing ? 'REPAIR' : 'ONLINE') : 'OFFLINE'}</span></div>`).join('');
      $('#svc').innerHTML = (['fire', 'ladder', 'police', 'ems', 'dot', 'utility', 'engineer'] as const).map(k => { const [b, t] = g.emergency.unitsBusy(k); return `<div class="li"><span>${{ fire: '🚒 Engines', ladder: '🚒 Ladders', police: '🚓 Police', ems: '🚑 EMS', dot: '🚧 DOT', utility: '🔧 Utility', engineer: '🛠 Engineers' }[k]}</span><span>${b}/${t} deployed</span></div>`; }).join('') + (['firehelo', 'airtanker', 'medevac', 'policeheli', 'gunship', 'fighter'] as AirKind[]).map(k => { const [b, t] = g.air.count(k); return `<div class="li"><span>${AIR_LABEL[k]}</span><span>${b}/${t} airborne</span></div>`; }).join('') + `<div class="li"><span>Avg response</span><span>${g.emergency.avgResponse.toFixed(1)} s</span></div>`;
      const inc = g.emergency.activeIncidents.slice(-10).reverse(); $('#incs').innerHTML = inc.length ? inc.map(i => `<div class="li"><span>${i.label}</span><span>${i.units.length ? i.units.map(u => u.kind).join(', ') : 'awaiting units'}</span></div>`).join('') : '<div class="li dim">No active incidents</div>';
    }
    if (this.tab === 'DOT') this.refreshDot();
  }

  private drawOverlay() {
    const g = this.game; const c = this.overlay; c.clearRect(0, 0, innerWidth, innerHeight); const v = this.v;
    c.font = '11px ui-monospace, monospace'; c.lineWidth = 1.5;
    const edge: { x: number; y: number; n: number; label: string; col: string; ang: number }[] = [];
    for (const t of g.threats.active) {
      if (t.t < 0 || t.piloted) continue; v.copy(t.pos).project(g.camera);
      const col = t.detected ? t.def.color : '#9aa4a8';
      if (v.z > 1 || Math.abs(v.x) > 0.98 || Math.abs(v.y) > 0.92) { // off-screen: arrow on the screen edge pointing at it
        let ax = v.x, ay = v.y; if (v.z > 1) { ax = -ax; ay = -ay; } const k = 0.9 / Math.max(Math.abs(ax), Math.abs(ay) / 0.85, 0.0001); ax *= k; ay *= k;
        const x = (ax + 1) / 2 * innerWidth, y = (1 - ay) / 2 * innerHeight; const ang = Math.atan2(-ay, ax);
        const near = edge.find(e => Math.hypot(e.x - x, e.y - y) < 70); const label = `${t.def.short} ${(t.pos.distanceTo(g.camera.position) / 1000).toFixed(1)}km`;
        if (near) near.n++; else edge.push({ x, y, n: 1, label, col, ang }); continue; }
      const x = (v.x + 1) / 2 * innerWidth, y = (1 - v.y) / 2 * innerHeight; const sel = g.selected === t; const s = sel ? 16 : 10;
      c.strokeStyle = sel ? '#ffffff' : col; c.globalAlpha = sel ? 1 : 0.85;
      c.beginPath(); for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { c.moveTo(x + dx * s, y + dy * s * 0.4); c.lineTo(x + dx * s, y + dy * s); c.lineTo(x + dx * s * 0.4, y + dy * s); } c.stroke();
      c.fillStyle = c.strokeStyle; c.fillText((t.detected ? t.label : `${t.def.short}? (no radar track)`) + (sel ? `  ${Math.round(t.pos.y)}m  TTI ${Math.round(g.threats.timeToImpact(t))}s` : ''), x + s + 4, y - 4);
      if (t.engaged) c.fillText('⇢ ENGAGED', x + s + 4, y + 9);
    }
    if (g.settings.svcHighlight) { c.font = '15px system-ui, sans-serif'; const ic = { fire: '🚒', ladder: '🚒', police: '🚓', ems: '🚑', dot: '🚧', utility: '🔧', engineer: '🛠' } as const;
      for (const u of g.emergency.units) { if (u.state === 'idle' || u.state === 'returning') continue; v.copy(u.pos).setY(12).project(g.camera); if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) continue;
        if (u.pos.distanceTo(g.camera.position) < 90) continue; c.fillText(ic[u.kind], (v.x + 1) / 2 * innerWidth - 9, (1 - v.y) / 2 * innerHeight - 10); }
      c.font = '11px ui-monospace, monospace'; }
    for (const e of edge) { c.save(); c.translate(e.x, e.y); c.rotate(e.ang); c.fillStyle = e.col; c.globalAlpha = 0.95; c.beginPath(); c.moveTo(14, 0); c.lineTo(-7, -9); c.lineTo(-7, 9); c.fill(); c.restore();
      c.fillStyle = e.col; c.globalAlpha = 1; c.fillText(e.n > 1 ? `${e.label} +${e.n - 1}` : e.label, Math.min(innerWidth - 130, Math.max(6, e.x - 40)), Math.min(innerHeight - 8, Math.max(14, e.y + 24))); }
    c.globalAlpha = 1;
    if (g.pilot.active && g.pilot.aim) { v.copy(g.pilot.aim).project(g.camera); if (v.z < 1) { const x = (v.x + 1) / 2 * innerWidth, y = (1 - v.y) / 2 * innerHeight; c.strokeStyle = '#ff5a3a'; c.beginPath(); c.arc(x, y, 9, 0, 7); c.moveTo(x - 15, y); c.lineTo(x - 5, y); c.moveTo(x + 5, y); c.lineTo(x + 15, y); c.stroke(); } }
    if (g.tool !== 'none') { c.fillStyle = 'rgba(255,190,40,0.9)'; c.font = 'bold 14px ui-monospace, monospace'; c.fillText(g.tool === 'road' ? '🚧 DOT MODE — tap a road segment to close / reopen' : g.tool === 'dispatch' ? `📍 DISPATCH MODE (${g.dispatchKind}) — tap where to send the unit` : '🎯 TARGET MODE — tap the map', innerWidth / 2 - 190, 92); }
  }
}
function hh(h: number) { const m = Math.round((h % 1) * 60); return `${String(Math.floor(h)).padStart(2, '0')}:${String(m === 60 ? 0 : m).padStart(2, '0')}`; }

function clamp01(v: number) { return Math.max(0, Math.min(1, v)); }
