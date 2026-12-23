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

Runs the engine simulation without a browser and checks it against geometry, energy and fault behaviour.

## Stages

1. **Done:** workshop, camera, touch controls, graphics
2. **Done:** single-cylinder engine with full physics and disassembly
3. Portable generator and electrical simulation
4. Wiring system and multimeter
5. Car engines and diesel generator
6. Tech bench and logic blocks
7. Sandbox
8. Lessons, career and challenges
9. Sound, polish, optimisation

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
| `src/engine/single.js` | Taking apart, bolts and tools, condition, running, saving |
| `src/engine/effects.js` | Flame, spark, spray, smoke, steam and drips, all read from the simulation |
| `src/ui/` | Interface and styles; `deck.js` is the engine panel |
