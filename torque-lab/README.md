# Torque Lab

A 3D engineering workshop game that runs in the browser. `torque-lab.html` is the whole game in one file.
It downloads three.js 0.180.0 from a CDN (jsDelivr, falling back to unpkg). Everything else, including geometry
and textures, is generated in code.

## Build

`torque-lab.html` is generated. Edit `src/`, then run from the repository root:

    npm ci
    node torque-lab/build.mjs

three.js is pinned because later releases removed the WebGL ambient-occlusion pass the game uses.

## Test

    node torque-lab/test/physics.mjs
    node torque-lab/test/circuit.mjs
    node torque-lab/test/generator.mjs
    node torque-lab/test/car.mjs
    node torque-lab/test/diesel.mjs
    node torque-lab/test/wiring.mjs
    node torque-lab/test/sound.mjs

These run the engine, circuit, generator, car engine and wiring simulations without a browser and check them against geometry, energy,
Kirchhoff's laws and fault behaviour. `sound.mjs` checks the generated sound samples. Three take one part to run, so they can go side by side:
`generator.mjs` (`run`, `load`, `fault`, `heat`), `car.mjs` (`i4`, `v6`, `v8`) and `diesel.mjs` (`run`, `load`, `switch`, `fault`).

## Stages

1. **Done:** workshop, camera, touch controls, graphics
2. **Done:** single-cylinder engine with full physics and disassembly
3. **Done:** portable generator and electrical simulation
4. **Done:** wiring system and multimeter
5. **Done:** car engines and diesel generator
6. Tech bench and logic blocks
7. Sandbox
8. Lessons, career and challenges
9. **Sound done early;** polish and optimisation still to come

## Source map

| Path | Purpose |
|---|---|
| `src/main.js` | Boot, main loop, selection, saving |
| `src/core/sim.js` | Fixed 120 Hz simulation: geared drives, hoist pendulum, soldering iron |
| `src/core/renderer.js`, `outline.js` | Quality levels, post-processing, reflections, selection outline |
| `src/core/camera.js`, `input.js` | Orbit rig, touch and mouse gestures |
| `src/core/geo.js`, `materials.js`, `textures.js` | Geometry kit, PBR materials, generated textures |
| `src/world/` | Room, furniture, tools, engine parts, and the items you can select |
| `src/engine/physics.js` | Engine simulation: gas, crank, friction, oil, cooling, wear and damage. No three.js |
| `src/engine/singleParts.js`, `shapes.js`, `skin.js` | Geometry and order rules of the 47 parts; cutaway and X-ray materials |
| `src/engine/machine.js` | What every machine shares: taking apart, bolts and tools, condition, views, saving |
| `src/engine/single.js` | The single-cylinder test engine |
| `src/engine/effects.js`, `singleEffects.js` | Flame, spark, spray, smoke, steam and drips, all read from the simulation |
| `src/electric/circuit.js` | Circuit solver and components (Ohm's and Kirchhoff's laws). No three.js |
| `src/electric/trainer.js` | The circuit trainer board on the wall |
| `src/electric/harness.js` | The wiring board as a circuit: parts, wires that heat and melt, multimeter, example circuits, hidden faults. No three.js |
| `src/electric/wiring.js`, `rope.js` | The wiring board in 3D: dragging wires and probes, flexible cables, current flow, smoke and sparks |
| `src/electric/schematic.js` | Routes the live circuit diagram |
| `src/sound/waves.js` | Every sound sample, worked out in code. No audio API |
| `src/sound/sound.js` | Web Audio player: volumes, room echo, and the looping engine, motor and hum voices |
| `src/sound/ears.js` | Reads the simulations each frame and decides what is heard |
| `src/generator/genset.js` | Generator simulation: engine, governor, alternator, regulator, breaker, loads. No three.js |
| `src/generator/portable.js`, `portableParts.js`, `portableEffects.js`, `loadBoard.js` | The generator as a machine, its 60 parts, its effects, and what it powers |
| `src/engine/multi.js` | Simulation of engines with several cylinders on one crankshaft: inline-4, V6, V8 and the diesel. No three.js |
| `src/engine/multi3d.js`, `multiParts.js`, `multiEffects.js` | Those engines as machines you can take apart, their parts and their effects |
| `src/generator/dieselGen.js` | Diesel generator simulation: governor, three-phase alternator, controller, transfer switch, breakers. No three.js |
| `src/generator/diesel3d.js`, `src/engine/dieselParts.js` | The diesel generator as a machine, its 101 parts and its load bank |
| `src/ui/` | Interface and styles; `deck.js` is the machine panel, `genPanel.js` its generator tabs, `dieselPanel.js` its diesel tabs, `wirePanel.js` the wiring board's tabs and diagram |
