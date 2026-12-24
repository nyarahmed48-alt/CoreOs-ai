# Operation SkyShield

An air defence, destructible-city and emergency-management simulation that runs in the browser and on phones and tablets (Android and iOS), held upright or sideways.

**Engine:** Three.js r187 (WebGL2) + TypeScript + Vite. No Unreal, no Godot.
**Assets:** built procedurally at runtime (the code equivalent of a Blender kit). `blender/build_assets.py` builds Blender versions of the same models and exports them as Draco GLB files. Those override the runtime models automatically when present in `public/assets/`.

```bash
npm install
npm run dev          # http://localhost:5180
npm run build        # static build in dist/
npm run test:smoke   # headless end-to-end test (Playwright)
node tests/pilot.mjs  # pilot mode on an emulated Android tablet (touch)
node tests/cities.mjs # boots all six cities
node tests/missile.mjs # player-steered missiles
node tests/glare.mjs   # daytime exposure check
node tests/modes.mjs   # the two graphics modes and the light mode's weight limit
node tests/phone.mjs   # nine phone/tablet screens: nothing off screen, tiny or covered; multi-touch
npm run test:all      # every suite, three at a time
```

URL parameters: `?city=metro|desert|port|industrial|european|suburb&q=LOW|HIGH|ULTRA&seed=N&autostart`.

| | |
|---|---|
| ![Metro](docs/screens/metro-overview.png) | ![Collapse](docs/screens/ballistic-collapse.png) |
| ![Night blackout](docs/screens/night-blackout.png) | ![Pilot mode](docs/screens/pilot-mode.png) |
| ![Desert](docs/screens/desert.png) | ![European](docs/screens/european.png) |

## Pilot Mode (fly a drone yourself)
Open **ATTACK → Pilot a Drone**, choose a micro quadcopter, loitering munition, jet drone, heavy UAV or stealth UCAV, or select a drone already in flight and tap **Take control**.
- **Tablet:** left virtual stick = climb/dive and turn · right slider = throttle · **FIRE** = strike (kamikaze types) or drop a guided glide bomb on the crosshair (UAV/UCAV) · **BOOST** · **CAM** switches chase/FPV · **EXIT**.
- **Keyboard:** WASD/arrows · R/F throttle · Shift boost · Space fire · X detonate · C camera · Esc exit.
- The HUD shows altitude, height above ground, speed, heading, airframe health, the aim point and warnings (radar tracking, missile inbound, pull up). The air defences engage you like any other threat; switch **Defences target me** off to fly freely. That also aborts interceptors already in flight.

## Two graphics modes
Pick on the start screen or in **☰ → SYSTEM**. Phones start on the first, everything else on the second.
- **📱 Normal phone** (`q=LOW`): diffuse materials instead of PBR, half-size textures, simpler buildings/trees, 2-octave terrain noise, plain depth buffer, merged vehicle bodies, no shadows or post-processing. `tests/modes.mjs` holds it to a draw-call, triangle and texture limit.
- **🚀 High performance** (`q=HIGH`): everything below. `q=ULTRA` adds more detail for strong computers.

In both, detailed buildings are generated only when the camera gets close or something hits them. Measure loading with `node tests/load.mjs LOW,HIGH 4`.

## Graphics
- **Lighting & materials:** physically based sky (Rayleigh/Mie) with a PMREM environment for reflections. Procedural PBR facades include sky-reflecting glass, blinds and lit windows tied to district power. Buildings have vertex ambient occlusion with darker storefront levels, plus rooftop parapets and plant.
- **Terrain:** a world-space shader with macro variation, farmland patchwork with crop rows and hedgerows, dirt tracks and desert dunes, so there are no visible tiles.
- **Sky:** a procedural, wind-driven cloud deck. It's lit by the sun and self-shadowed, and its coverage follows the weather.
- **Water:** animated wave normals with fresnel reflections.
- **Post-processing:** multisampled HDR, bloom on emissives only, ACES tone mapping, shockwave chromatic aberration, heat haze, lens raindrops, grain, and a CCTV look.
- **Night:** each district's power drives its window glow and streetlights, hospitals switch to amber generators, and pooled flickering point lights sit on the largest fires.

## Architecture

| Module | What it does |
|---|---|
| `world/city.ts` | Seeded city generator: road graph, districts, blocks, lots, landmarks, building shapes (box, tiered, round, house, dome, minaret). Buildings are merged into spatial chunks per material (low draw calls), with a near/far LOD per chunk. The module also holds the height field used for collisions, damage (scorch, blown-in facades, glass), and progressive collapse into rubble. |
| `world/buildings.ts` | Facade/roof geometry with world-scaled UVs. A shader patch ties window glow to each district's power (blackouts) and to vertex-colour scorch. |
| `world/textures.ts` | Procedural PBR facades (albedo, emissive windows, roughness/metalness), roads with lane markings, ground, smoke, craters. |
| `world/infrastructure.ts` | Power plant, substations, gas field/refinery (BLEVE chain reactions), tank farms, water plant, comms towers, hospitals, stations. Grid model: gas feeds the plant, the plant feeds the substations, the substations feed the districts, and power drives water pressure, which sets firefighting speed. Overloads cause cascading trips. |
| `combat/threats.ts` | 5 drone and 5 missile classes plus glide bombs, each with its own flight model: weaving, terminal dives, loitering bombers, terrain-following cruise missiles with a pop-up attack, ballistic arcs with booster separation and re-entry plasma, and hypersonic glide vehicles with a pull-up and evasive weave. |
| `combat/defense.ts` | Radar network (radar equation R ∝ RCS^¼ and radar horizon 4.12 km·(√hr+√ht)), CIWS gunnery with lead and tracers, SHORAD, MR/LR VLS with cold launch, and an upper-tier ABM. Lead-pursuit guidance, proximity fuse, kill-probability tables, and the NPC brain (Enabled / Disabled / Hybrid / Cinematic). Comms damage slows the kill chain. |
| `combat/waves.ts` | Presets (Swarm, Ballistic Barrage, Combined Arms, Infrastructure Strike, Sandbox), difficulty scaling, strategic target weighting, and the manual spawner. |
| `sim/traffic.ts` | Instanced traffic: lane following, signals with a green wave, dark signals acting as all-way stops during blackouts, DOT barriers, U-turn rerouting, wrecks, and gridlock. |
| `sim/pedestrians.ts` | Instanced crowd: sidewalks, shelter seeking on sirens, fleeing from impacts, casualties (no gore). |
| `sim/emergency.ts` | Fire (hose and aerial streams depend on water pressure), Police perimeters, EMS triage and hospital transport (bed capacity), DOT closures with jersey barriers, cones and signs, plus debris clearing and utility repair crews. |
| `sim/sirens.ts` | Siren towers with beacons, highway variable-message signs, PA broadcast (speech synthesis). |
| `fx/*` | Pooled instanced particles (one draw call each for smoke and fire), explosions (flash, fireball, shockwave, mushroom column, crater, debris), BLEVE, airbursts, fires with lights, tracers, electrical arcs, rain, and a rigid-chunk debris solver. |
| `audio/audio.ts` | Fully synthesized spatial audio: distance-delayed explosions (d/343 s) with air absorption, Doppler engines, war sirens, CIWS, sonic booms, thunder, and ambience. |
| `core/cameras.ts` | Orbital, wave chase, street, defence, DOT CCTV, facility, free drone and event cameras, plus picture-in-picture. Touch, mouse and keyboard input. |
| `core/post.ts` | Bloom, ACES tone mapping, chromatic aberration on shockwaves, heat haze, raindrops on the lens, grain, and CCTV static when comms are degraded. |
| `combat/pilot.ts` | Player-flown drones: per-airframe handling, auto-level, hover for quadcopters, boost, glide bombs and terminal strike, chase/FPV cameras. |
| `world/shaders.ts` | Terrain, cloud and water shaders (shared fBm noise). |
| `sim/air.ts` | Emergency and military aviation from the airbase: fire helicopters (refill from river/sea), air-tanker jets, air ambulances (hospital helipads), police helicopter, gunships, fighter patrol. Combat aircraft respect the NPC defence setting. |
| `sim/ground.ts` | Enemy armoured columns (tanks, IFVs, trucks, rocket artillery) that advance along the highways, and the friendly army that intercepts them. |
| `world/collapse.ts` | Fracture-based progressive building collapse. |
| `ui/*` | Master Command Control Panel, tactical radar scope, threat brackets, battle report. |

## Physics note
Debris uses a custom pooled rigid-chunk solver (gravity, spin, bounce, wall contact against the city height field, settling) instead of Rapier. Debris here never needs stacking or joints, and this avoids a 2 MB WASM download and garbage-collection stalls on mobile.
