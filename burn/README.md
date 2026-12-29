# BURN

A first-person fire sandbox for the browser, with a campfire mode for just sitting by the lake. Three.js (WebGPU, with a WebGL 2 fallback), TypeScript and Rapier.

**Status: Phase 1.** One log, one oil drum and one bush to burn, the campfire, matches and water. Any standing pine can catch fire too: hold or throw a lit match into its lower branches. The fire climbs, burns the needles off, leaves a charred trunk, and may jump to one close neighbour. Reset puts the forest back. Spreading grass, vehicles, explosions, more tools and the full map come in later phases.

## Run it

```
npm install
npm run dev        # play while developing
npm run build      # production files in dist/
npm run preview    # serve dist/
```

Needs a browser with WebGPU for the full fluid simulation (current Chrome, Edge or Safari). Others get the simpler WebGL 2 fire. `?webgl` forces that; `?q=low|medium|high|ultra` picks the graphics level.

## Controls

| | Mouse and keyboard | Phone and tablet |
|---|---|---|
| Move | WASD or arrows, Shift to run, Space to jump | Drag on the left side, Jump button |
| Look | Click once, then move the mouse | Drag on the right side |
| Strike a match | Left click | Match button |
| Throw it | Left click again, or G | Tap the spot, or Throw |
| Hold it to something | Hold left mouse or F | Hold the orange button |
| Water | Right mouse or E | Water button |
| Reset, menu, hide controls | R, M, H | Menu button |

At the campfire, press **Light the fire**, or click or tap anywhere to strike a match and again to throw it. Drag to look around, scroll or pinch to move closer.

## How the fire works

- `src/burn`: each object is a grid of cells with temperature, fuel and moisture. They heat, smoke, ignite, burn, smoulder and turn to char and ash, and the surface shader draws that state.
- `src/fire`: burning cells release gas into a fluid simulation on the GPU. It is raymarched as flame (blackbody colour) and self-shadowed smoke, and it carries the embers.
- `src/player`: hands, matchbox, matches (real rigid bodies once thrown), touch and mouse input.
- `src/audio`: all sound is synthesised.

## Checks

```
npm run shots -- shots medium 1280x720 "camp:g.setMode('camp');g.prelight();await run(2)"
npm run build && node tools/live.mjs shots tablet    # or portrait, phone, desktop
node tools/listen.mjs burn.wav
```
