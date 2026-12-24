// Assembles the workshop, registers everything that can be selected, and runs its machinery.
import * as THREE from 'three';
import { Builder, PI, V, rbox, box, cyl, torus, turned, contactPatch } from '../core/geo.js';
import { MAT } from '../core/materials.js';
import { canvasTexture } from '../core/textures.js';
import { Drive, Hoist, Iron } from '../core/sim.js';
import { num } from '../core/store.js';
import { buildRoom, buildFixtures, DOOR, PARTS_MAT } from './room.js';
import * as F from './furniture.js';
import * as T from './tools.js';
import { Single } from '../engine/single.js';
import { Trainer } from '../electric/trainer.js';
import { Wiring } from '../electric/wiring.js';
import { Multi } from '../engine/multi3d.js';
import { CARS } from '../engine/multi.js';
import { Portable } from '../generator/portable.js';
import { DieselSet } from '../generator/diesel3d.js';
import { buildBlock, buildCrank, buildFlywheel, addPistonRod, I4 } from './parts.js';

const deg = (d) => (d * PI) / 180;
const LINK = 0.030, MAX_LINKS = 110;

export class Workshop {
  constructor(scene) {
    this.scene = scene;
    this.items = new Map();
    this.changed = new Set();
    this.onRelight = null;
    this.lightsOn = true; this.benchOn = true;
    this.relight = 0;
  }

  item(id, group, info) {
    group.userData.itemId = id;
    this.items.set(id, Object.defineProperties({ id, group }, Object.getOwnPropertyDescriptors(info))); // keeps live getters live
    return group;
  }
  place(g, x, y, z, ry = 0, parent = this.scene) { g.position.set(x, y, z); g.rotation.y = ry; parent.add(g); return g; }

  // Construction is split into steps so the loading bar reports real progress.
  steps() {
    return [
      ['Pouring the floor and raising the walls', () => this.structure()],
      ['Bolting down the benches', () => this.benches()],
      ['Hanging the tools', () => this.tools()],
      ['Mounting the engine block', () => this.stand()],
      ['Building the test engine', () => this.engineBench()],
      ['Wiring up the generator', () => this.generatorBench()],
      ['Lowering in the car engine', () => this.carBench()],
      ['Craning in the diesel generator', () => this.plantRoom()],
      ['Hanging the circuit trainer', () => { this.trainer = new Trainer(this, -2.45, 1.46, 4.455, PI); }],
      ['Fitting the wiring board', () => { this.wiring = new Wiring(this, 0.35, 1.48, 4.455, PI); }],
      ['Rigging the hoist and door', () => this.lifting()],
      ['Stocking the shelves', () => this.storage()],
    ];
  }

  structure() {
    const s = this.scene;
    s.background = new THREE.Color(0x9fb0bb);
    s.environmentIntensity = 1.15;
    buildRoom(s);
    // Overhead key light with soft shadows
    const key = new THREE.DirectionalLight(0xfbfcff, 1.7);
    key.position.set(0.35, 8, 0.6); key.target.position.set(0, 0, 0);
    key.castShadow = true;
    const c = key.shadow.camera; c.left = -6.4; c.right = 6.4; c.top = 5.2; c.bottom = -5.2; c.near = 2; c.far = 13;
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.012; key.shadow.radius = 4.5;
    s.add(key, key.target);
    // Pools of light under the luminaires
    const pools = [[-3.7, -0.4], [2.9, -2.3]].map(([x, z]) => {
      const p = new THREE.PointLight(0xf6f9ff, 9, 9, 2); p.position.set(x, 3.0, z); s.add(p); return p;
    });
    // Warm task light over the bench
    const bench = [-2.0, 0.4].map((x) => {
      const p = new THREE.SpotLight(0xffe9c8, 6, 4, 1.3, 1, 1.1);
      p.position.set(x, 2.46, -3.18); p.target.position.set(x, 0.9, -3.75); s.add(p, p.target); return p;
    });
    // Sun through the roller door
    const sun = new THREE.SpotLight(0xffe7c4, 0, 22, 0.30, 0.25, 0);
    sun.position.set(13.5, 7.4, 2.6); sun.target.position.set(4.2, 0.2, 0.1);
    sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.camera.near = 5; sun.shadow.camera.far = 20;
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02; sun.shadow.radius = 2; s.add(sun, sun.target);
    this.lights = { key, pools, bench, sun };

    const fx = buildFixtures(s);
    this.item('lights', fx.group, {
      name: 'Overhead lights', kind: 'Lighting',
      text: 'Six linear LED luminaires hung above the bays. Long, wide sources wrap light around parts and soften shadows, so you can see into a bore without a torch.',
      facts: [['Fittings', '6 linear LED'], ['Mounting height', '3.4 m']],
      view: { t: V(0, 3.0, 0), th: 0.55, ph: 1.60, fit: 2.2 },
      controls: [{ type: 'toggle', id: 'on', label: 'Overhead lights', get: () => this.lightsOn, set: (v) => this.setLights(v, this.benchOn) }],
    });
  }

  benches() {
    const top = 0.92, bx = -0.8, bz = -3.605;
    this.bench = { x: bx, z: bz, top };
    this.item('workbench', this.place(F.buildWorkbench(), bx, 0, bz), {
      name: 'Main workbench', kind: 'Bench',
      text: 'Laminated maple on a welded steel frame. Timber is kinder to machined faces than steel: a dropped bearing or a turned journal is less likely to be marked by the bench itself.',
      facts: [['Top', '55 mm maple'], ['Working height', '920 mm']],
      view: { t: V(bx, 1.05, bz + 0.1), th: 0.16, ph: 1.24, fit: 1.0, wide: 2.0 }, big: true,
    });
    const v = F.buildVice();
    this.vice = { ...v, drive: new Drive(0.035, 0.05, 0.25, 0, 0.12) };
    this.item('vice', this.place(v.group, bx + 1.86, top, bz + 0.245), {
      name: 'Bench vice', kind: 'Workholding',
      text: 'One turn of the screw moves the jaw by one thread pitch, 5 mm here. That small movement per turn is what multiplies the pull of your hand into a clamping force of several tonnes.',
      facts: [['Jaw width', '130 mm'], ['Screw pitch', '5 mm']],
      view: { th: 0.62, ph: 1.12, fit: 0.24 }, small: true,
      controls: [{ type: 'slider', id: 'jaw', label: 'Jaw opening', unit: 'mm', min: 0, max: 120, step: 1, get: () => this.vice.drive.target * 1000, set: (x) => this.vice.drive.set(x / 1000) }],
    });

    // Crankshaft in V-blocks on a felt pad
    const cr = new THREE.Group(), pad = new Builder();
    pad.add(rbox(0.62, 0.006, 0.24, 0.002), 'mat', 0.01, 0.003, 0);
    for (const x of [-0.192, 0.192]) {
      const vb = new THREE.Shape([[-0.045, 0], [0.045, 0], [0.045, 0.062], [0.034, 0.062], [0, 0.028], [-0.034, 0.062], [-0.045, 0.062]].map(([a, b]) => new THREE.Vector2(a, b)));
      const g = new THREE.ExtrudeGeometry(vb, { depth: 0.024, bevelEnabled: false }); g.translate(0, 0, -0.012); g.rotateY(PI / 2);
      pad.add(g, 'machined', x, 0.006, 0);
    }
    pad.build(cr);
    const crank = buildCrank(); crank.position.y = 0.006 + 0.028 + 0.0285 * Math.SQRT2; crank.rotation.x = 0.9; cr.add(crank);
    this.crank = { obj: crank, drive: new Drive(0.9, 2.2, 5) };
    this.item('crank', this.place(cr, bx - 0.42, top, bz + 0.14), {
      name: 'Crankshaft', kind: 'Engine part',
      text: 'Turns the push of each piston into rotation. The four crankpins sit in one flat plane, two up and two down, so cylinders 1 and 4 rise together while 2 and 3 fall. The heavy webs opposite each pin balance it.',
      size: '504 × 146 × 146 mm', facts: [['Stroke', `${I4.stroke * 1000} mm (twice the throw)`], ['Main journals', '5 × 57 mm'], ['Crankpins', '4 × 47 mm']],
      view: { th: 0.35, ph: 1.05, fit: 0.33 }, small: true,
      controls: [{ type: 'slider', id: 'turn', label: 'Turn by hand', unit: '°', min: 0, max: 720, step: 1, get: () => ((this.crank.drive.target - 0.9) * 180) / PI, set: (d) => this.crank.drive.set(0.9 + deg(d)) }],
    });

    const pistons = new Builder();
    pistons.add(rbox(0.50, 0.006, 0.17, 0.002), 'mat', 0, 0.003, 0);
    // Laid out in cylinder order, each lying on its side as it came out
    for (let i = 0; i < 4; i++) {
      const w = new Builder(); addPistonRod(w, 0, 0, 0, 0, 0.05 * (i % 2 ? 1 : -1));
      for (const [mat, list] of w.parts) for (const g of list) {
        const m = new THREE.Matrix4().makeTranslation(-0.18 + i * 0.12, 0.006 + 0.0432, -0.045).multiply(new THREE.Matrix4().makeRotationX(-PI / 2));
        pistons.addM(g, mat, m);
      }
    }
    this.item('pistons', this.place(pistons.build(), bx + 0.42, top, bz + 0.16), {
      name: 'Pistons and connecting rods', kind: 'Engine part',
      text: 'Three rings ride in the grooves. The top two seal combustion pressure and carry heat to the cylinder wall; the wider bottom ring scrapes oil back down. They are laid out in cylinder order because each one has worn to match its own bore.',
      size: '85 × 223 × 85 mm each', facts: [['Bore', `${I4.bore * 1000} mm`], ['Rod length', `${I4.rod * 1000} mm centre to centre`], ['Rings', '2 compression, 1 oil control']],
      view: { th: 0.15, ph: 0.80, fit: 0.30 }, small: true,
    });

    const fly = buildFlywheel(), fg = new THREE.Group();
    fly.rotation.x = 0; fly.position.y = 0.0; fg.add(fly);
    this.item('flywheel', this.place(fg, bx + 1.12, top, bz + 0.10), {
      name: 'Flywheel', kind: 'Engine part',
      text: 'Stores energy from each power stroke and gives it back during the strokes that make none, which smooths the crank speed. The teeth round the rim are where the starter motor engages.',
      facts: [['Ring gear', '116 teeth'], ['Outer diameter', '291 mm']],
      view: { th: 0.25, ph: 0.72, fit: 0.22 }, small: true,
    });

    // Electronics bench along the left wall
    const ex = -5.58, ez = -0.5, eg = F.buildElectronicsBench();
    this.item('ebench', this.place(eg, ex, 0, ez, PI / 2), {
      name: 'Electronics bench', kind: 'Bench',
      text: 'The blue mat is slightly conductive and earthed, so static drains away through it instead of jumping through a circuit board. A spark too small to feel is enough to kill a chip.',
      facts: [['Mat', 'Static dissipative'], ['Parts drawers', '70']],
      view: { t: V(ex + 0.05, 1.12, ez), th: PI / 2 - 0.12, ph: 1.22, fit: 1.05 }, big: true,
    });
    const dmmLcd = new THREE.MeshStandardMaterial({ color: 0x8c9a86, roughness: 0.25 });
    const dial = canvasTexture(256, 372, (c, w, h) => {
      c.fillStyle = '#24282b'; c.fillRect(0, 0, w, h); c.translate(w / 2, h / 2); c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = '700 25px Arial';
      ['OFF', 'V~', 'V', 'mV', 'Ω', 'A', 'mA', 'Hz', '°C'].forEach((s, i) => { const a = -PI / 2 + (i / 9) * PI * 2; c.fillStyle = i ? '#f1f1ea' : '#f0a92a'; c.fillText(s, Math.cos(a) * 103, Math.sin(a) * 103); });
      c.font = '600 19px Arial'; c.fillStyle = '#f1f1ea'; c.fillText('10A', -78, 166); c.fillText('COM', 0, 166); c.fillText('VΩ', 78, 166);
    });
    const dmm = T.buildMultimeter(dmmLcd, new THREE.MeshStandardMaterial({ map: dial, roughness: 0.5 }));
    this.item('multimeter', this.place(dmm, ex + 0.10, 0.904, ez + 0.02, PI / 2 - 0.12), {
      name: 'Multimeter', kind: 'Tool',
      text: 'Measures voltage across two points, current through a circuit, and resistance with the power off. Voltage is read in parallel. Current is read in series, with the meter becoming part of the circuit.',
      facts: [['Black lead', 'COM'], ['Red lead', 'VΩ, or 10A for current']],
      view: { th: PI / 2 - 0.2, ph: 0.72, fit: 0.17 }, small: true,
    });
    this.iron = new Iron();
    this.ironLcd = canvasTexture(256, 106, () => {});
    const sol = T.buildSoldering(new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: this.ironLcd, emissiveIntensity: 0.9, roughness: 0.2 }));
    this.item('soldering', this.place(sol, ex - 0.03, 0.904, ez + 0.55, PI / 2 + 0.1), {
      name: 'Soldering station', kind: 'Tool',
      text: 'A 70 W element heats a copper tip and a sensor holds it at the set point. Leaded solder melts at 183 °C, but the tip runs far hotter so the joint heats in a second or two, before heat creeps into the part.',
      facts: [['Element', '70 W'], ['Tip', 'Plated copper']],
      view: { th: PI / 2 + 0.05, ph: 1.05, fit: 0.22 }, small: true,
      controls: [
        { type: 'toggle', id: 'on', label: 'Power', get: () => this.iron.on, set: (v) => { this.iron.on = v; this.drawIron(); } },
        { type: 'slider', id: 'set', label: 'Set point', unit: '°C', min: 200, max: 450, step: 5, get: () => this.iron.set, set: (v) => { this.iron.set = v; this.drawIron(); } },
        { type: 'readout', id: 'temp', label: 'Tip temperature', get: () => `${Math.round(this.iron.T)} °C` },
      ],
    });
    this.drawIron();
    this.item('stool', this.place(F.buildStool(), -4.66, 0, 0.34, 0.4), {
      name: 'Workshop stool', kind: 'Furniture', text: 'Five castors rather than four: with five, the stool stays put when your weight shifts between two of them.',
      facts: [['Seat height', '670 mm']], view: { th: 0.9, ph: 1.2, fit: 0.5 },
    });
  }

  tools() {
    const x = -0.8, y = 1.76, z = -3.985, face = z + 0.030;
    this.item('toolwall', this.place(F.buildToolPanel(), x, y, z), {
      name: 'Tool wall', kind: 'Storage', text: 'Perforated steel on a 25 mm pitch. Each tool has a fixed place, so an empty space shows at a glance what is still inside an engine.',
      facts: [['Hole pitch', '25 mm'], ['Panel', '4.2 × 1.1 m']], view: { t: V(x, y, z), th: 0, ph: 1.5, fit: 0.95, wide: 2.05 }, big: true,
    });
    const on = (id, g, px, py, info) => this.item(id, this.place(g, x + px, y + py, face + 0.012), { kind: 'Tool', small: true, ...info });
    on('spanners', T.buildSpanners(), -1.62, 0.42, {
      name: 'Combination wrenches', text: 'The open end slips on from the side. The ring end grips all six corners, so use it for the first crack and the final pull, when a bolt is most likely to round off.',
      facts: [['Sizes', '8 to 24 mm across flats'], ['Set', '11 pieces']], view: { th: 0.12, ph: 1.45, fit: 0.36 },
    });
    on('sockets', T.buildSockets(), -0.42, 0.30, {
      name: 'Ratchet and sockets', text: 'A socket drops over the bolt head and grips every corner. The ratchet lets the handle swing back without lifting off, which matters when there is only room for a few degrees of movement.',
      facts: [['Drive', '1/2 inch square'], ['Sizes', '8 to 24 mm']], view: { t: V(x - 0.42, y + 0.26, face), th: 0.1, ph: 1.4, fit: 0.30 },
    });
    on('torque', T.buildTorqueWrench(), -0.40, 0.03, {
      name: 'Torque wrench', text: 'Set a torque on the micrometer collar and the head clicks when you reach it. Tightening a bolt stretches it like a stiff spring, and that stretch is the clamping force. Too little and the joint leaks; too much and the bolt yields.',
      facts: [['Range', '20 to 200 Nm'], ['Torque', 'force × handle length']], view: { t: V(x - 0.38, y + 0.03, face), th: -0.12, ph: 1.4, fit: 0.28 },
    });
    on('screwdrivers', T.buildScrewdrivers(), 0.55, 0.24, {
      name: 'Screwdrivers', text: 'Red handles are flat blades, amber are cross-head. Pick the tip that fills the slot: a loose tip climbs out under load and chews the screw.',
      facts: [['Flat', '3 sizes'], ['Cross-head', '3 sizes']], view: { th: 0.15, ph: 1.4, fit: 0.24 },
    });
    on('hammers', T.buildHammers(), 1.52, 0.36, {
      name: 'Hammers', text: 'Steel for driving, copper and rubber for persuading. Copper is softer than a machined face, so the hammer takes the dent and the part does not.',
      facts: [['Ball-pein', '450 g steel'], ['Soft faces', 'Copper, rubber']], view: { th: -0.12, ph: 1.42, fit: 0.28 },
    });
    on('adjustables', T.buildAdjustables(), -0.98, 0.42, {
      name: 'Adjustable wrenches', text: 'The worm moves the lower jaw to fit any size. Pull so the load falls on the fixed jaw, and wind it up tight first: the slack in a loose jaw is what rounds corners.',
      facts: [['Sizes', '150, 200 and 250 mm']], view: { th: 0.1, ph: 1.42, fit: 0.24 },
    });
    on('pliers', T.buildPliers(), 1.04, 0.36, {
      name: 'Pliers', text: 'Combination, long-nose and side cutters. The long handles and short jaws make a lever: squeezing with 100 N at the grips can put close to 500 N on the wire.',
      facts: [['Red', 'Combination'], ['Blue', 'Long-nose'], ['Amber', 'Side cutters']], view: { th: 0.05, ph: 1.4, fit: 0.22 },
    });
    on('hacksaw', T.buildHacksaw(), -1.60, -0.28, {
      name: 'Hacksaw', text: 'Teeth point forward, so it cuts on the push. Keep at least three teeth on the work at once, or thin metal will catch between them and snap one off.',
      facts: [['Blade', '300 mm, 24 teeth per inch']], view: { th: 0.12, ph: 1.42, fit: 0.28 },
    });
    on('caliper', T.buildCaliper(), -0.44, -0.20, {
      name: 'Vernier caliper', text: 'Measures outside, inside and depth. Ten vernier marks span nineteen millimetres on the main scale, so the pair that lines up gives you the extra tenths.',
      facts: [['Range', '150 mm'], ['Resolution', '0.1 mm']], view: { th: 0.05, ph: 1.35, fit: 0.16 },
    });
    on('clamps', T.buildClamps(), 0.60, -0.16, {
      name: 'G-clamps', text: 'Hold work to the bench so both hands are free. The swivel foot stays still while the screw turns, so it grips without twisting the part.',
      facts: [['Capacity', '50, 70 and 90 mm']], view: { th: 0.12, ph: 1.4, fit: 0.27 },
    });
    this.item('benchlight', this.place(F.buildBenchLight(), x, 2.52, -3.62), {
      name: 'Bench light', kind: 'Lighting', text: 'A warm strip placed in front of your hands rather than behind you, so you do not work in your own shadow.',
      facts: [['Length', '3.6 m']], view: { t: V(x, 1.9, -3.7), th: 0.25, ph: 1.62, fit: 1.2 },
      controls: [{ type: 'toggle', id: 'on', label: 'Bench light', get: () => this.benchOn, set: (v) => this.setLights(this.lightsOn, v) }],
    });
    const ck = F.buildClock(); this.clock = ck;
    this.item('clock', this.place(ck.group, 1.95, 2.95, -3.99), {
      name: 'Workshop clock', kind: 'Fixture', text: 'Shows your real local time.', facts: [['Dial', '340 mm']], view: { th: 0, ph: 1.6, fit: 0.24 }, small: true,
    });
  }

  stand() {
    const s = F.buildEngineStand();
    this.standRig = { ...s, drive: new Drive(0, deg(55), deg(160), deg(-180), deg(180)) };
    this.item('stand', this.place(s.group, 0.12, 0, 0), {
      name: 'Engine stand', kind: 'Workholding',
      text: 'Holds the block by its bellhousing face so the other five sides stay clear. A worm gear turns the head: your hand can drive the worm, but the weight of the engine cannot drive it back, so it stays at any angle.',
      facts: [['Rated load', '450 kg'], ['Head rotation', '±180°']],
      view: { t: V(0.05, 0.64, 0), th: 0.62, ph: 1.30, fit: 0.80 },
      controls: [this.turnControl()],
    });
    const block = buildBlock(); block.position.set(s.mount.x, s.mount.y, 0); s.head.add(block);
    this.item('block', block, {
      name: 'Four-cylinder engine block', kind: 'Engine part',
      text: 'The iron casting everything else bolts to. Pistons run in the four bores, the crankshaft lies in the five half-round saddles underneath, and coolant flows through the passages around each bore. The bright top face is machined flat so the head gasket can seal.',
      facts: [['Bore × spacing', `${I4.bore * 1000} × ${I4.pitch * 1000} mm`], ['Main bearings', '5'], ['Material', 'Grey cast iron']],
      view: { th: 0.62, ph: 1.02, fit: 0.36 },
      controls: [this.turnControl()],
    });
  }
  // Steel bench with the running engine on the left and a mat for its parts on the right
  engineBench() {
    const W = 2.62, D = 0.86, H = 0.78, x = -2.62, z = 1.78, g = new THREE.Group(), b = new Builder();
    b.add(rbox(W, 0.045, D, 0.006), 'graphite', 0, H - 0.0225, 0); b.add(rbox(1.72, 0.006, D - 0.03, 0.002), 'mat', W / 2 - 0.875, H + 0.003, 0);
    for (const sx of [-1, 0, 1]) for (const sz of [-1, 1]) { b.add(rbox(0.07, H - 0.075, 0.07, 0.005), 'green', sx * (W / 2 - 0.09), (H - 0.045) / 2 + 0.015, sz * (D / 2 - 0.08)); b.add(cyl(0.035, 0.03, 20), 'rubber', sx * (W / 2 - 0.09), 0.015, sz * (D / 2 - 0.08)); }
    for (const sz of [-1, 1]) b.add(rbox(W - 0.12, 0.07, 0.04, 0.004), 'green', 0, H - 0.082, sz * (D / 2 - 0.08)); for (const sx of [-1, 1]) b.add(rbox(0.04, 0.07, D - 0.2, 0.004), 'green', sx * (W / 2 - 0.09), H - 0.082, 0);
    b.add(rbox(W - 0.16, 0.028, D - 0.16, 0.004), 'galv', 0, 0.22, 0);
    b.add(rbox(0.42, 0.20, 0.34, 0.012), 'plasticGrey', 0.62, 0.334, 0.05); b.add(rbox(0.44, 0.03, 0.36, 0.008), 'plasticBlue', 0.62, 0.445, 0.05);
    for (const [px, m] of [[-0.75, 'plasticAmber'], [-0.55, 'plasticRed']]) { b.add(rbox(0.15, 0.24, 0.10, 0.02), m, px, 0.354, 0.1); b.add(cyl(0.022, 0.03, 20), 'plastic', px + 0.035, 0.489, 0.1); }
    b.build(g); g.add(contactPatch(W + 0.3, D + 0.3));
    this.item('testbench', this.place(g, x, 0, z), { name: 'Engine test bench', kind: 'Bench', text: 'The engine runs on the left. Parts you take off go on the ribbed mat, each to its own place, so nothing gets lost and the order is easy to follow back.', facts: [['Top', 'Steel plate'], ['Working height', '780 mm']], view: { t: V(x, H + 0.08, z), th: 0.12, ph: 1.0, fit: 0.72, wide: 1.32 }, big: true });
    const ex = x - W / 2 + 0.52; // bench space is measured from the crankshaft centre
    this.engine = new Single(this, { x: ex, z, top: H, up: 0.21, mat: { x0: 0.33, x1: x + W / 2 - 0.02 - ex, z0: -D / 2 + 0.02, z1: D / 2 - 0.02 } });
  }
  generatorBench() {
    const W = 2.98, D = 0.90, H = 0.78, x = 2.99, z = 0.15, g = new THREE.Group(), b = new Builder();
    b.add(rbox(W, 0.045, D, 0.006), 'graphite', 0, H - 0.0225, 0); b.add(rbox(1.78, 0.006, D - 0.03, 0.002), 'mat', W / 2 - 0.905, H + 0.003, 0);
    for (const sx of [-1, 0, 1]) for (const sz of [-1, 1]) { b.add(rbox(0.07, H - 0.075, 0.07, 0.005), 'green', sx * (W / 2 - 0.09), (H - 0.045) / 2 + 0.015, sz * (D / 2 - 0.08)); b.add(cyl(0.035, 0.03, 20), 'rubber', sx * (W / 2 - 0.09), 0.015, sz * (D / 2 - 0.08)); }
    for (const sz of [-1, 1]) b.add(rbox(W - 0.12, 0.07, 0.04, 0.004), 'green', 0, H - 0.082, sz * (D / 2 - 0.08)); for (const sx of [-1, 1]) b.add(rbox(0.04, 0.07, D - 0.2, 0.004), 'green', sx * (W / 2 - 0.09), H - 0.082, 0);
    b.add(rbox(W - 0.16, 0.028, D - 0.16, 0.004), 'galv', 0, 0.22, 0); b.add(rbox(0.36, 0.22, 0.30, 0.012), 'plasticBlue', -0.6, 0.344, 0.02); b.add(rbox(0.38, 0.03, 0.32, 0.008), 'plasticGrey', -0.6, 0.465, 0.02); b.add(rbox(0.15, 0.24, 0.10, 0.02), 'plasticRed', 0.7, 0.354, 0.1); b.add(cyl(0.022, 0.03, 20), 'plastic', 0.735, 0.489, 0.1);
    b.build(g); g.add(contactPatch(W + 0.3, D + 0.3));
    this.item('genbench', this.place(g, x, 0, z), { name: 'Generator bench', kind: 'Bench', text: 'The generator stands next to the things it powers. Parts you take off go on the ribbed mat, each to its own place.', facts: [['Top', 'Steel plate'], ['Working height', '780 mm']], view: { t: V(x, H + 0.10, z), th: 0.10, ph: 1.0, fit: 0.76, wide: 1.50 }, big: true });
    const ex = x - W / 2 + 0.80; this.gen = new Portable(this, { x: ex, z, top: H, up: 0.1360, mat: { x0: 0.42, x1: x + W / 2 - 0.02 - ex, z0: -D / 2 + 0.02, z1: D / 2 - 0.02 } });
    this.machines = [this.engine, this.gen]; this.active = this.engine; this.benchOf = { testbench: this.engine, genbench: this.gen };
  }
  // A deep bench for the car engines. One stands on it at a time, and the others wait their turn with everything done to them remembered.
  carBench() {
    const W = 3.44, D = 1.44, H = 0.72, x = 3.84, z = 2.10, g = new THREE.Group(), b = new Builder(), mat = 2.42;
    b.add(rbox(W, 0.050, D, 0.006), 'graphite', 0, H - 0.025, 0); b.add(rbox(mat, 0.006, D - 0.03, 0.002), 'mat', W / 2 - mat / 2 - 0.015, H + 0.003, 0);
    for (const sx of [-1, 0, 1]) for (const sz of [-1, 1]) { b.add(rbox(0.08, H - 0.08, 0.08, 0.005), 'green', sx * (W / 2 - 0.10), (H - 0.05) / 2 + 0.015, sz * (D / 2 - 0.10)); b.add(cyl(0.040, 0.03, 20), 'rubber', sx * (W / 2 - 0.10), 0.015, sz * (D / 2 - 0.10)); }
    for (const sz of [-1, 1]) b.add(rbox(W - 0.12, 0.08, 0.04, 0.004), 'green', 0, H - 0.09, sz * (D / 2 - 0.10)); for (const sx of [-1, 0, 1]) b.add(rbox(0.04, 0.08, D - 0.24, 0.004), 'green', sx * (W / 2 - 0.10), H - 0.09, 0); b.add(rbox(W - 0.20, 0.028, D - 0.22, 0.004), 'galv', 0, 0.20, 0);
    b.build(g); g.add(contactPatch(W + 0.3, D + 0.3)); this.item('carbench', this.place(g, x, 0, z), { name: 'Car engine bench', kind: 'Bench', text: 'Room for one car engine and every piece of it. Swap between an inline-4, a V6 and a V8 in the Run tab. Each one stays exactly as you left it.', facts: [['Top', 'Steel plate'], ['Working height', '720 mm']], view: { t: V(x, H + 0.12, z), th: 0.10, ph: 0.95, fit: 0.92, wide: 1.72 }, big: true });
    const ex = x - W / 2 + 0.50; this.carAt = { x: ex, z: z + 0.10, top: H, up: 0.24, mat: { x0: W - 0.50 - mat - 0.015 + 0.01, x1: W - 0.50 - 0.02, z0: -D / 2 - 0.10 + 0.02, z1: D / 2 - 0.10 - 0.02 } }; this.garage = {}; this.setCar('i4');
  }
  // The big generator stands on the floor, with a ribbed mat beside it for everything that comes off.
  plantRoom() {
    const x = -4.15, z = -0.95, { x: cx, z: cz, w, d } = PARTS_MAT, g = new THREE.Group(), b = new Builder(); b.add(rbox(w, 0.006, d, 0.002), 'mat', 0, 0.003, 0); b.build(g);
    this.item('d-pad', this.place(g, cx, 0, cz), { name: 'Parts mat', kind: 'Workholding', text: 'Ribbed rubber on the floor beside the diesel generator. Each part you take off goes to its own place here.', facts: [['Size', '2.8 × 1.9 m']], view: { t: V(-2.9, 0.25, cz), th: 0.12, ph: 0.85, fit: 1.05, wide: 2.0 }, big: true });
    this.diesel = new DieselSet(this, { x, z, top: 0, up: 0.432, mat: { x0: (cx - w / 2 + 0.02 - x) / 1.2, x1: (cx + w / 2 - 0.02 - x) / 1.2, z0: (cz - d / 2 + 0.02 - z) / 1.2, z1: (cz + d / 2 - 0.02 - z) / 1.2 } }); this.machines.push(this.diesel); this.benchOf['d-pad'] = this.diesel;
  }
  setCar(key, data) {
    const was = this.car; if (was?.key === key && data === undefined) return was; if (was) { if (data === undefined) this.garage[was.key] = was.state(); was.stopNow(); this.onSwap?.(was); was.dispose(); }
    const m = new Multi(this, this.carAt, CARS[key], 'c'); m.key = key; this.car = m; this.benchOf.carbench = m; const i = this.machines.indexOf(was); if (i < 0) this.machines.push(m); else this.machines[i] = m;
    m.restore(data === undefined ? this.garage[key] : data); if (this.active === was) this.active = m; this.onSwapped?.(m, was); return m;
  }
  turnControl() {
    return { type: 'slider', id: 'turn', label: 'Turn on stand', unit: '°', min: -180, max: 180, step: 1, get: () => (this.standRig.drive.target * 180) / PI, set: (d) => this.standRig.drive.set(deg(d)) };
  }

  lifting() {
    const c = F.buildCrane(); this.crane = c; this.hoist = new Hoist();
    const pitchM = new THREE.InstancedMesh(new THREE.TorusGeometry(0.0125, 0.0036, 6, 12), MAT.steel, MAX_LINKS);
    pitchM.geometry.scale(0.82, 1.45, 1); pitchM.castShadow = true; pitchM.frustumCulled = false;
    this.links = pitchM; c.swing.add(pitchM);
    this.hook = F.buildHook(); c.swing.add(this.hook);
    const hold = (label, start, stop) => ({ type: 'hold', label, start, stop });
    const H = this.hoist;
    this.item('hoist', this.place(c.group, 0, 0, 0), {
      name: 'Overhead hoist', kind: 'Lifting',
      text: 'An electric chain hoist on a beam. When the trolley starts or stops, the hook swings like the pendulum it is: a longer chain swings more slowly. Good operators ease off just before the stop to kill the swing.',
      facts: [['Safe working load', '1000 kg']],
      view: { t: V(-0.7, 2.35, 0), th: 0.42, ph: 1.5, fit: 1.55 }, big: true,
      controls: [
        { type: 'group', label: 'Hook', items: [hold('Up', () => H.chain.set(H.chain.min), () => this.stopDrive(H.chain)), hold('Down', () => H.chain.set(this.lowLimit()), () => this.stopDrive(H.chain))] },
        { type: 'group', label: 'Trolley', items: [hold('Left', () => this.travel(-1), () => this.stopDrive(H.trolley)), hold('Right', () => this.travel(1), () => this.stopDrive(H.trolley))] },
        { type: 'readout', id: 'h', label: 'Hook height', get: () => `${(this.hookHeight()).toFixed(2)} m` },
        { type: 'readout', id: 'sw', label: 'Swing', get: () => `${Math.abs((H.th * 180) / PI).toFixed(1)}°, period ${(2 * PI * Math.sqrt((H.chain.x + 0.12) / 9.81)).toFixed(2)} s` },
      ],
    });
    // Sectional overhead door: five panels following one track
    this.door = { drive: new Drive(0, 0.42, 0.5, 0, 1), panels: [] };
    const g = new THREE.Group(); this.scene.add(g);
    const n = 5, ph = DOOR.h / n;
    for (let i = 0; i < n; i++) {
      const b = new Builder(), w = DOOR.w - 0.06;
      b.add(rbox(0.045, ph - 0.006, w, 0.006), 'white', 0, ph / 2, 0);
      for (const y of [0.18, 0.38, 0.5]) b.add(box(0.050, 0.012, w - 0.02), 'plasticGrey', 0, y * ph / 0.6, 0);
      if (i === 3) for (let k = -1; k <= 1; k++) { b.add(rbox(0.054, 0.34, 0.80, 0.02), 'graphite', 0, ph / 2, k * 1.02); b.add(rbox(0.058, 0.28, 0.74, 0.02), 'daylight', 0, ph / 2, k * 1.02); }
      for (const s of [-1, 1]) { b.add(cyl(0.022, 0.05, 16), 'steel', -0.045, 0.02, s * (w / 2 + 0.01), PI / 2); b.add(rbox(0.02, 0.10, 0.07, 0.003), 'galv', -0.03, 0.05, s * (w / 2 - 0.05)); }
      if (i === 0) { b.add(rbox(0.05, 0.035, w, 0.01), 'rubber', 0, 0.012, 0); b.add(rbox(0.03, 0.03, 0.22, 0.006), 'blackOxide', -0.04, 0.32, 0); }
      const p = b.build(); g.add(p); this.door.panels.push(p);
    }
    const tr = new Builder(), tx = 5.955;
    for (const s of [-1, 1]) {
      const z = DOOR.z + s * (DOOR.w / 2 + 0.03);
      tr.add(rbox(0.05, 2.72, 0.035, 0.003), 'galv', tx - 0.045, 1.36, z);
      for (let k = 0; k < 8; k++) { const a0 = (k / 8) * PI / 2, a1 = ((k + 1) / 8) * PI / 2, R = 0.36, p = (a) => [tx - 0.045 - R + R * Math.cos(a), 2.72 + R * Math.sin(a), z]; tr.beam(p(a0), p(a1), 0.05, 0.035, 'galv'); }
      tr.add(rbox(3.1, 0.05, 0.035, 0.003), 'galv', tx - 0.405 - 1.55, 3.08, z);
      for (const x of [3.2, 4.6]) tr.rod([x, 3.1, z], [x, 4.3, z], 0.006, 'galv', 8);
    }
    tr.rod([tx - 0.25, 3.36, DOOR.z - DOOR.w / 2], [tx - 0.25, 3.36, DOOR.z + DOOR.w / 2], 0.016, 'steel');
    for (const s of [-0.5, 0.5]) for (let k = 0; k < 34; k++) tr.add(torus(0.045, 0.005, 18, 6), 'blackOxide', tx - 0.25, 3.36, DOOR.z + s + (k - 17) * 0.0115);
    tr.build(g);
    this.item('door', g, {
      name: 'Sectional door', kind: 'Building',
      text: 'Five hinged panels run in curved tracks. Torsion springs on the shaft above are wound to match the weight of the door, so the motor only has to overcome friction.',
      facts: [['Opening', '3.3 × 3.0 m'], ['Panels', '5']],
      view: { t: V(5.3, 1.65, DOOR.z), th: -1.12, ph: 1.44, fit: 1.75 }, big: true,
      controls: [
        { type: 'button', id: 'go', label: () => (this.door.drive.target > 0.5 ? 'Close door' : 'Open door'), run: () => this.door.drive.set(this.door.drive.target > 0.5 ? 0 : 1) },
        { type: 'readout', id: 'pos', label: 'Position', get: () => `${Math.round(this.door.drive.x * 100)}% open` },
      ],
    });
    this.poseDoor(0); this.poseHoist(1);
  }

  storage() {
    const ch = F.buildToolChest();
    this.chest = { ...ch, drives: ch.drawers.map(() => new Drive(0, 0.9, 3.2, 0, 0.36)) };
    const names = ['Hex keys and picks', 'Deep sockets', 'Pliers', 'Bearings and seals', 'Gaskets', 'Boxed spares'];
    this.item('chest', this.place(ch.group, 2.42, 0, -3.70), {
      name: 'Tool chest', kind: 'Storage', text: 'Six drawers on ball-bearing slides, lightest tools at the top and heavy spares at the bottom. Loading it that way keeps the chest from tipping when a drawer is open.',
      facts: [['Drawers', '6'], ['Slide travel', '360 mm']], view: { t: V(2.42, 0.72, -3.45), th: 0.42, ph: 1.08, fit: 0.86 },
      controls: names.map((label, i) => ({ type: 'toggle', id: 'd' + i, label, get: () => this.chest.drives[i].target > 0.1, set: (v) => this.chest.drives[i].set(v ? 0.36 : 0) })),
    });
    this.item('shelving', this.place(F.buildShelving(), -5.68, 0, 2.35, PI / 2), {
      name: 'Parts shelving', kind: 'Storage', text: 'Small fixings in the bins at eye level, liquids below them, and the heaviest stock at the bottom where it can be lifted safely.',
      facts: [['Bins', '18'], ['Height', '2.0 m']], view: { t: V(-5.6, 1.05, 2.35), th: PI / 2 - 0.2, ph: 1.35, fit: 1.12 }, big: true,
    });
    this.item('compressor', this.place(F.buildCompressor(), -4.55, 0, -3.45), {
      name: 'Air compressor', kind: 'Shop equipment', text: 'Two finned cylinders in a V pump air into the green receiver. Compressing air heats it, which is why the heads are finned and the outlet pipe is copper: both shed heat before the air reaches the tank.',
      facts: [['Receiver', '100 litres'], ['Working pressure', '8 bar'], ['Supply', '400 V, from the transfer switch']],
      controls: [{ type: 'toggle', id: 'on', label: 'Switched on', get: () => this.diesel.gen.motor.want, set: (v) => { this.diesel.gen.motor.want = v; this.diesel.gen.poke(); this.onTouch?.(); } }, { type: 'readout', label: 'Pressure', get: () => `${this.diesel.gen.motor.bar.toFixed(1)} bar` }, { type: 'readout', label: 'Motor', get: () => `${Math.round(this.diesel.gen.motor.w * 9.549)} rpm` }], view: { th: 0.35, ph: 1.22, fit: 0.72 },
    });
    this.item('drums', this.place(F.buildDrums(), 4.35, 0, -3.42, -0.15), {
      name: 'Oil drums', kind: 'Stock', text: 'Fresh engine oil in the blue drum with a lever pump, waste oil in the grey one. The rolled hoops stiffen the thin steel wall and give the drum something to roll on.',
      facts: [['Capacity', '205 litres each']], view: { th: -0.1, ph: 1.22, fit: 0.72 },
    });
    this.item('extinguisher', this.place(F.buildExtinguisher(), 3.42, 0.62, -3.89), {
      name: 'Fire extinguisher', kind: 'Safety', text: 'Dry powder, suitable for burning fuel and live electrical equipment. Never use water on either: it spreads burning fuel and conducts electricity.',
      facts: [['Type', 'Dry powder'], ['Charge', '6 kg']], view: { th: 0.1, ph: 1.4, fit: 0.34 }, small: true,
    });
  }

  // --- machinery -------------------------------------------------------------
  hookHeight() { return 3.55 - 0.36 - 0.215 - this.hoist.chain.x * Math.cos(this.hoist.th); }
  overStand(x) { return x > -0.95 && x < 0.95; }
  lowLimit() { return this.overStand(this.hoist.trolley.x) ? 1.45 : this.hoist.chain.max; }
  travel(d) {
    const t = this.hoist.trolley;
    let to = d < 0 ? t.min : t.max;
    // Interlock: a low hook may not travel through the engine on the stand.
    if (this.hoist.chain.x > 1.46) { if (t.x <= -0.95 && d > 0) to = -0.96; if (t.x >= 0.95 && d < 0) to = 0.96; }
    t.set(to);
    this.blocked = Math.abs(to - t.x) < 0.02 && this.hoist.chain.x > 1.46;
    if (this.blocked) this.onNotice?.('Raise the hook first. It would hit the engine.');
  }
  stopDrive(d) { d.set(d.x + (Math.sign(d.v) * d.v * d.v) / (2 * d.amax * 0.9)); }

  setLights(over, bench) {
    if (over === this.lightsOn && bench === this.benchOn) return;
    this.lightsOn = over; this.benchOn = bench;
    this.applyLights(); this.relight = 1; this.changed.add('lights');
  }
  // The whole workshop runs off the transfer switch: lose both supplies and it goes dark.
  // While its mains contactor is out on the mat, a bypass link keeps the lights on.
  get live() { const g = this.diesel?.gen; return !g || g.powered || (g.mains && !g.hw.kn); }
  applyLights() {
    const L = this.lights, o = this.lightsOn && this.live ? 1 : 0, open = this.door ? this.door.drive.x : 0;
    MAT.tube.emissiveIntensity = 7 * o + 0.02;
    const bn = this.benchOn && this.live; MAT.benchTube.emissiveIntensity = bn ? 7 : 0.02;
    L.key.intensity = 1.7 * o; L.pools.forEach((p) => (p.intensity = 9 * o)); L.bench.forEach((p) => (p.intensity = bn ? 6 : 0));
    L.sun.intensity = 5.5 * Math.min(1, open * 1.6);
  }

  step(dt) {
    this.hoist.step(dt); this.door.drive.step(dt); this.standRig.drive.step(dt); this.vice.drive.step(dt); this.crank.drive.step(dt); this.iron.step(dt);
    for (const d of this.chest.drives) d.step(dt);
    for (const m of this.machines) m.step(dt); this.trainer.step(dt); this.wiring.step(dt);
  }

  // Applies the simulation state to the scene. Returns { move, shadow, read } so the loop only draws when needed.
  frame(alpha, dt = 1 / 60) {
    let move = false, shadow = false; for (const m of this.machines) { const f = m.frame(alpha, dt); move ||= f.move; shadow ||= f.shadow; } if (this.trainer.frame(dt)) move = true; if (this.wiring.frame(dt)) move = true;
    if (this.live !== this.wasLive) { this.wasLive = this.live; this.applyLights(); this.relight = 1; move = shadow = true; }
    const H = this.hoist;
    if (H.moving) { this.poseHoist(alpha); move = shadow = true; }
    const d = this.door.drive;
    if (d.moving) {
      this.poseDoor(d.at(alpha)); this.applyLights(); move = shadow = true; this.doorMoved = true;
    } else if (this.doorMoved) { this.doorMoved = false; this.relight = 1; }
    const s = this.standRig;
    if (s.drive.moving) { this.poseStand(s.drive.at(alpha)); move = shadow = true; }
    if (this.vice.drive.moving) { this.poseVice(this.vice.drive.at(alpha)); move = shadow = true; }
    if (this.crank.drive.moving) { this.crank.obj.rotation.x = this.crank.drive.at(alpha); move = shadow = true; }
    this.chest.drives.forEach((q, i) => { if (q.moving) { this.chest.drawers[i].position.z = q.at(alpha); move = shadow = true; } });
    const deg10 = Math.round(this.iron.T);
    let read = false;
    if (deg10 !== this.shownT) { this.shownT = deg10; this.drawIron(); read = move = true; }
    return { move, shadow, read };
  }
  tickClock() {
    const t = new Date(), s = t.getSeconds(), m = t.getMinutes() + s / 60, h = (t.getHours() % 12) + m / 60, [a, b, c] = this.clock.hands;
    if (s === this.sec) return false;
    this.sec = s;
    a.rotation.z = -(h / 12) * PI * 2; b.rotation.z = -(m / 60) * PI * 2; c.rotation.z = -(s / 60) * PI * 2;
    return true;
  }
  poseStand(a) { this.standRig.head.rotation.x = a; this.standRig.handle.rotation.z = a * 12; }
  poseVice(x) { this.vice.jaw.position.z = x; this.vice.screw.rotation.z = -(x / 0.005) * PI * 2; }
  poseHoist(alpha) {
    const c = this.crane, L = this.hoist.chain.at(alpha);
    c.trolley.position.x = this.hoist.trolley.at(alpha);
    c.swing.rotation.z = this.hoist.angle(alpha);
    this.hook.position.y = -L - 0.045;
    const n = Math.min(MAX_LINKS, Math.ceil(L / LINK)), m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = V(1, 1, 1);
    for (let i = 0; i < n; i++) {
      q.setFromAxisAngle(V(0, 1, 0), i % 2 ? PI / 4 : -PI / 4);
      m.compose(V(0, -L + i * LINK + 0.004, 0), q, one); this.links.setMatrixAt(i, m);
    }
    this.links.count = n; this.links.instanceMatrix.needsUpdate = true;
  }
  poseDoor(k) {
    // Each panel is a rigid bar whose two ends ride the track.
    const travel = DOOR.h * 1.0 + 0.14, H = 2.72, R = 0.36, x0 = 5.955, arc = (R * PI) / 2;
    const at = (s) => {
      if (s <= H) return [x0, s];
      if (s <= H + arc) { const a = (s - H) / R; return [x0 - R + R * Math.cos(a), H + R * Math.sin(a)]; }
      return [x0 - R - (s - H - arc), H + R];
    };
    // Hinge points sit one panel height apart in a straight line, so walk up the track finding each next one.
    const ph = DOOR.h / this.door.panels.length;
    let s = k * travel, a = at(s);
    for (const p of this.door.panels) {
      let lo = s + ph * 0.99, hi = s + ph * 1.6;
      for (let n = 0; n < 22; n++) { const m = (lo + hi) / 2, q = at(m); if (Math.hypot(q[0] - a[0], q[1] - a[1]) < ph) lo = m; else hi = m; }
      s = (lo + hi) / 2;
      const b = at(s);
      p.position.set(a[0], a[1], DOOR.z);
      p.rotation.z = Math.atan2(-(b[0] - a[0]), b[1] - a[1]);
      a = b;
    }
  }
  drawIron() {
    const { on, T: t, set } = this.iron;
    this.ironLcd.redraw((g, w, h) => {
      g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = on ? '#0d2a44' : '#05080b'; g.fillRect(0, 0, w, h);
      if (!on && t < 50) return;
      g.fillStyle = on ? '#d9f0ff' : '#ff9a5c'; g.textBaseline = 'middle'; g.textAlign = 'left';
      g.font = '700 66px Bahnschrift, "DIN Alternate", Arial, sans-serif'; g.fillText(`${Math.round(t)}°C`, 14, 44);
      g.font = '500 24px Arial'; g.fillText(on ? `Set ${set}°C` : 'Off, still hot', 16, 90);
    });
  }

  // --- save data ---------------------------------------------------------------
  state() {
    return {
      engine: this.engine.state(), gen: this.gen.state(), diesel: this.diesel.state(), car: { key: this.car.key, garage: { ...this.garage, [this.car.key]: this.car.state() } }, trainer: this.trainer.state(), wiring: this.wiring.state(), turn: +((this.standRig.drive.target * 180) / PI).toFixed(1), jaw: +(this.vice.drive.target * 1000).toFixed(1), crank: +(((this.crank.drive.target - 0.9) * 180) / PI).toFixed(1),
      hoist: [+this.hoist.trolley.x.toFixed(3), +this.hoist.chain.x.toFixed(3)], door: this.door.drive.target > 0.5 ? 1 : 0,
      drawers: this.chest.drives.map((d) => (d.target > 0.1 ? 1 : 0)), lights: [this.lightsOn, this.benchOn], iron: [this.iron.on, this.iron.set],
      hidden: [...this.items.values()].filter((i) => !i.group.visible).map((i) => i.id),
    };
  }
  restore(s = {}) {
    s = s && typeof s === 'object' ? s : {};
    this.standRig.drive.jump(deg(num(s.turn, -180, 180, 0))); this.poseStand(this.standRig.drive.x);
    this.vice.drive.jump(num(s.jaw, 0, 120, 35) / 1000); this.poseVice(this.vice.drive.x);
    this.crank.drive.jump(0.9 + deg(num(s.crank, 0, 720, 0))); this.crank.obj.rotation.x = this.crank.drive.x;
    const h = Array.isArray(s.hoist) ? s.hoist : [], H = this.hoist;
    H.trolley.jump(num(h[0], H.trolley.min, H.trolley.max, -1.6));
    H.chain.jump(num(h[1], H.chain.min, this.overStand(H.trolley.x) ? 1.45 : H.chain.max, 1.05));
    H.th = H.pth = H.w = 0; this.poseHoist(1);
    this.door.drive.jump(s.door ? 1 : 0); this.poseDoor(this.door.drive.x);
    const dr = Array.isArray(s.drawers) ? s.drawers : [];
    this.chest.drives.forEach((d, i) => { d.jump(dr[i] ? 0.36 : 0); this.chest.drawers[i].position.z = d.x; });
    const l = Array.isArray(s.lights) ? s.lights : [];
    this.lightsOn = l[0] !== false; this.benchOn = l[1] !== false;
    const ir = Array.isArray(s.iron) ? s.iron : [];
    this.iron.on = ir[0] === true; this.iron.set = num(ir[1], 200, 450, 350); this.drawIron();
    const hid = Array.isArray(s.hidden) ? s.hidden : [];
    for (const i of this.items.values()) i.group.visible = !hid.includes(i.id);
    this.engine.restore(s.engine); this.gen.restore(s.gen); this.diesel.restore(s.diesel); { const c = s.car && typeof s.car === 'object' ? s.car : {}, G = c.garage && typeof c.garage === 'object' ? c.garage : {}, key = Object.hasOwn(CARS, c.key) ? c.key : 'i4'; this.garage = {}; for (const k of Object.keys(CARS)) if (G[k] && typeof G[k] === 'object') this.garage[k] = G[k]; this.car = this.setCar(key, this.garage[key] ?? null); } this.trainer.restore(s.trainer); this.wiring.restore(s.wiring);
    this.applyLights();
  }
}
