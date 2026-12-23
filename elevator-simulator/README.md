# Elevator engineering simulator

A 12-floor building with two traction elevators, a machine room and a diesel generator. The simulation runs first and the 3D view only shows its results.

## Run it

```
npm install
npm run dev      # development server
npm test         # physics, building and save tests
npm run build    # one offline file: dist/index.html
```

`dist/index.html` opens by double-clicking. It needs WebGL 2 and no network.

## Controls

| Action | Keyboard and mouse | Touch | Gamepad |
| --- | --- | --- | --- |
| Look | Drag, or L to capture the mouse | Drag | Right stick |
| Walk | W A S D, Shift to run | Left stick on screen | Left stick |
| Use a control | Click or E | Tap | A |
| Inspect a part | Click the part, or I | Tap the part | X |
| Cameras | 1 to 8 | Camera menu | Y |
| Drive lever | Arrow up and down, X to stop | Drive panel | D-pad up, down, left to stop |
| Time | Space, [ and ] | Top bar | Start, shoulder buttons |

The Guide panel lists every key and lets you change them. **Go to** jumps between floors, the machine room, the generator room, the car roof and the pit.

## On a phone

Works upright and sideways. Walk with the round pad, drag to look, tap machines and controls, pinch to zoom. Large buttons appear for what you can do where you stand, such as Call elevator, Step in and Choose floor. Swipe a panel title up for more room or down to close it. The first four panels are tabs and the rest are under More.

## Modes

Tutorial (10 steps), Sandbox (free play and twelve games), 13 engineer missions, Career and Safety lab (6 experiments).

The sandbox games are in the **Games** panel and keep a best score each:

- **Last-second brake**: the ropes snap, brake as late as you dare
- **Beat car 2**: race the other elevator with the lever, it gets faster every round
- **Perfect landing**: 90 seconds of stopping on the line
- **Dispatcher**: send both cars by hand before five people give up
- **Parcel run**: carry parcels between floors, each delivery adds time
- **Fix it fast**: match the symptom to the broken part
- **Coin shaft**: collect coins with the car, dodge the beams
- **Do not spill**: carry coffee smoothly to the right floor
- **Floating car**: keep a car balanced with weights alone
- **Full load**: fill cars close to 1000 kg without going over
- **Floor memory**: repeat a growing pattern of floor buttons
- **Hide and seek**: find the person hiding in the building

Dragging turns the view the way you drag. Settings has **Reverse camera drag** for the opposite.

## Code layout

- `src/config.ts`: every tunable, with units
- `src/sim`: physics and control logic, fixed 1/240 s step, no three.js
- `src/world`: 3D models and rendering
- `src/game`: modes, missions, controls, saves
- `src/ui`, `src/audio`: panels, graphs, sound

## Physics simplifications

- The car and counterweight move only vertically. Rails guide them perfectly, with no sway or tilt.
- Ropes are a spring and damper on each side of the sheave, with length-dependent stiffness and weight. Waves along a rope are not modelled, and all intact ropes share the load equally.
- Rope grip follows e^(μα) with one friction value. Groove shape and creep below the limit are left out.
- The motor is a torque source with current, efficiency and one thermal mass. There is no magnetic field or switching model.
- Electricity is a power balance with per-unit voltage and frequency. Three phases, reactive power and fault currents are not calculated.
- The engine uses mean torque, not individual cylinder firing.
- Safety gear, brakes and buffers use force laws, not contact mechanics.
- Doors are one moving mass with a force limit. People are simple walkers with no collision between them.
- Voltages, prices and part data are plausible values, not those of a real product.

## Known limits

- Frame rate was checked only in a software renderer, so 60 fps on a mid-range laptop is a design target, not a measured result. Resolution drops automatically when frames are slow, and Settings has Low, Medium and High.
- Gamepad support is written but was not tested with a physical controller.
- Sound was not checked by ear.
- The planned plain debug view was replaced by the engineering view.
