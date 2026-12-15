# Development log

## 2026-12-09 — Session 1: foundation + first vehicle

**Environment findings**
- Blender MCP is **not reachable**: this session runs in a cloud container and no computer of Nyar's
  is attached through Remote Control. Workaround: real Blender 5.3.1 installed here as a Python module
  (`bpy`), which builds, saves `.blend` files, exports GLB/FBX and renders with Cycles (CPU).
- Unreal Engine is not available here (stage 6 needs the Windows laptop).

**Created**
- Project folder structure, naming convention, mobile budgets (`README.md`).
- `Blender/Scripts/build_veyra_solenne.py`: procedural generator for the **Veyra Solenne S**, a
  luxury sports sedan from the fictional brand Veyra Motors (5.00 m long, 1.90 m wide, 1.44 m tall,
  2.95 m wheelbase, 255/40 R20 tyres).
  - Body: lofted shell + subdivision, wheel arches, a separate hood hinged at the cowl, a greenhouse
    with a gloss-black B-pillar and panoramic roof, glass as its own object, door and trunk shut lines,
    flush door handles, side skirts, mirrors with indicators, a carbon diffuser and lip, quad exhausts.
  - Lights: slim LED headlights with DRL blades and projectors, a full-width tail light bar plus clusters.
  - Identity: original Veyra emblem (ring + V + horizon bar; `Documentation/veyra_logo.svg`) on the nose,
    trunk, wheel caps and steering wheel; "VEYRA" and "SOLENNE S" badging.
  - Wheels: 5 split-spoke 20" rims, lathed tyres, lug nuts, discs, bronze calipers.
  - Interior: dash, cluster and infotainment screens with generated textures, steering wheel with
    paddles, 4 seats, console, gear selector, drive-mode dial, door cards, ambient lighting, pedals, mirror.
  - Engine: **VX8 4.0 twin-turbo V8** (block, heads, coil packs, intake plenum and runners, exhaust
    manifolds, two turbos, charge pipes, belt drive) plus bay parts (radiator, fans, strut towers,
    reservoir, battery, airbox).
  - Sockets for first-person camera, chase camera, exhausts, driver door and engine.
- Saved `Blender/Vehicles/VEH_Veyra_Solenne.blend`; exported `Exports/Vehicles/VEH_Veyra_Solenne.glb` + `.fbx`.
- 8 inspection renders in `Documentation/Renders/`.

**Tested**
- The script runs cleanly from scratch (~18 s build without renders).
- GLB and FBX export without warnings; all 8 Cycles renders reviewed by eye.
- Fixed after review: mirror glass discs at 1 m scale, the rear-view mirror and rear headrests
  poking through the glass, DRL overhanging the corner, FBX material slots on shared wheel meshes.

**Known problems / unfinished**
- 175k tris: a showcase model. It needs an in-game LOD0 of 80k or fewer, plus LOD1 and LOD2.
- Seats and dash are blocky: the bevels are too small to read as upholstery. They need stitching,
  bolster shaping and a headliner (the roof shows the body's back faces from inside).
- Doors are not separate opening parts yet; only the hood opens.
- Not yet done: UV unwrapping, baked textures (carbon is procedural only), collision hulls,
  a license plate, washer nozzles and wipers.
- The front end is fairly blunt and the body side is flat. A design pass on surfacing is needed
  (sharper shoulder crease, a lower and narrower nose).

**Next**
1. Design pass on the body surfacing and front end.
2. Interior quality pass (seats, headliner, door openings).
3. Separate opening doors, plus the in-game LOD chain and collision.
4. Then stage 3: the second vehicle class, reusing the wheel, engine and interior builders.

## 2026-12-09 — Session 2: car line-up, city kit, playable game

**Created**
- `Blender/Scripts/car_specs.py` + `build_car.py`: spec-driven car generator. 9 original cars (Veyra Solenne & Aurelle, Corvan Meridian taxi & Haul van, Kestrel Wren & Mote, Brannock Atlas & Ridge, Aurex Vanta), 50–63k tris each, game GLBs in `Exports/Vehicles/Game/`, renders in `Documentation/Renders/Cars/` and `Lineup.png`.
- `Blender/Scripts/build_city_kit.py`: modular city kit (roads, 10 buildings, props, traffic lights, gas station, taxi depot, dealership, garage, parks, parking) → `Exports/Environment/city_kit.glb`. Stop lines fixed to the approach side.
- `Game/`: Three.js web game "Meridian City Drive" (esbuild bundle). 8×8-block city, vehicle physics (load transfer, tyre model, gearbox), synthesized engine sounds per engine type, AI traffic obeying signals, pedestrians, taxi career (7 passenger types, fares, tips, ratings, reputation, red-light/crash/harsh-driving penalties), dealership, garage (paint, rims, leather, tint, ride height, black chrome, 4 performance upgrades, repair), fuel/charging, tow, 4 cameras, touch controls (wheel/slider/buttons, movable layout), keyboard + gamepad, settings, local save.
- Published as a private artifact: https://claude.ai/artifact/RCcTyeipJyPcnoaumX6Wni (GLBs uploaded as artifact assets; `assets/map.json` maps them).

**Tested** (headless Chromium, software GL): loads with no console errors; driving, camera switching, garage and dealership menus, car switching, full taxi pickup → drop-off → payout. Fixed a crash when a passenger was picked up.

**Not yet tested**: real performance on the Xiaomi Pad 6S Pro; touch input on real hardware.

**Unfinished / next**: night cycle and headlights, damage visuals, multiplayer, more districts/highway, draco compression, sound polish.

## Session 4 — maps, damage, weather, radio, smarter traffic (2026-12-10)
**Created**
- `Game/src/world.js`: non-grid road worlds made from curved road graphs. Includes procedural roads with markings, sidewalks and junctions, buildings and trees placed along the frontage, A* GPS routing, and new traffic and pedestrians for these maps.
- The 4 maps (Menu → Maps):

  | Map | Size | Layout |
  |---|---|---|
  | Meridian City | Medium | Original grid |
  | Pinebrook | Small | Winding town with cul-de-sacs |
  | Harbor Bay | Large | Organic city with a 2-lane ring highway |
  | Coast Highway | Huge | Villages joined by a highway along the sea |
- `Game/src/radio.js`: 4 procedural stations (chill, synthwave, rock, jazz) plus Off. Use the N key or the RADIO button. Radio volume is in Settings.
- Crash damage:
  - The body dents where the car is hit (vertex deformation).
  - Glass cracks above 30% damage.
  - The engine smokes above 55%, and the hood stays bent above 50%.
  - Repair at the garage resets everything.
- Rain and storms:
  - Weather can be auto, clear, rain or storm.
  - Rain falls as visible streaks, roads look wet and darker, and grip drops by up to 30%.
  - Rain adds fog, dimmer light, rain ambience and thunder.
- Smarter traffic:
  - AI cars use blinkers before turning.
  - They slow down in rain.
  - On road maps they also reserve junctions, overtake on 2-lane roads and U-turn at dead ends.

**Tested (headless Chromium, SwiftShader)**
- All 4 maps load with no script errors; traffic spawns (20 to 39 cars).
- Driving works, and a taxi offer appears after starting a shift.
- Rain renders, and grip drops as roads get wet.
- Damage shows on the HUD and smoke appears.

**Not verified**
- Radio audio (headless has no sound output).
- Dents seen up close.
- Phone performance on the large maps.

## Session 5: tracks, police duty, phone, deeper realism

**Added**
- **Tracks:** Ridgeline Circuit (road course) and Bayview Speedway (oval). Each has curbs, a start gantry, grandstands, a chequered line, a lap timer that saves your best lap, and fast AI racers.
- **Phone (P / 📱):**
  - Call police, traffic police, DOT, tow, ambulance or fire. A responder drives in with flashing lights and a siren, and clears the jam.
  - Pick the weather (auto / clear / rain / storm).
  - Choose a job (free / taxi / police), plus radio, time and map apps.
- **Traffic jams and police mode:**
  - Breakdowns and collisions stall cars with hazards on and cones placed around them.
  - In police mode you drive the Sentinel cruiser and get GPS to each incident.
  - At the scene, stop with your lights on (L) to direct traffic, clear the jam and get paid.
  - Traffic yields to your lights.
- **Cockpit:**
  - Three dashboard styles: classic analog, binnacle, and wide digital.
  - Telltales, clock, odometer and temperature.
  - Cruise control (K), 3D windshield wipers with screen raindrops (V), a hazard switch that lights up (G), and head sway.
- **Blender, all cars:**
  - Seven rim designs. Tyres have tread, sipes and sidewall lettering.
  - Cross-drilled vented brake discs with two-piece calipers.
  - Three steering wheel styles. The modern style follows the reference images: airbag hub, button pads, V lower spoke.
  - Detailed interior: vents, HVAC, headliner, visors, seat belts, perforated seats, speakers, switches.
  - Wipers.
  - Full engine bays: battery, fuse box, reservoirs, radiator, fan, strut towers, booster, airbox and wiring. Engines come as i4, turbo i4, diesel, V8 or EV drive unit.
- **New cars:** Aurex Lyra GT, Veyra Tallis SUV, Sentinel police cruiser, Warden DOT truck and Medic ambulance (16 cars in total). Cars stream in lazily after boot.
- **Speed bumps:** a Blender prop, on every city map. They don't cause damage, but you feel them through the suspension.
- **Suspension:** sensitive four-corner spring/damper. Body heave, pitch and roll come from load transfer and the road surface, and you can feel them in first person.
- **Audio:** deeper engine with a sub-octave, low-shelf boost and rumble, muffled inside the cabin; sirens; wiper sound.
- **Water:** physically based sea with two scrolling normal layers and a swell; rain splashes on the ground.
- **Fix:** roads and sidewalks no longer look cut off at junctions or bends on road-network maps.

**Tested (headless Chromium, SwiftShader)**
- City, Harbor Bay and track maps load with no script errors.
- An incident spawns and a dispatch call returns an ETA.
- Police duty: lights on at the scene, then it resolves and pays (+$479).
- The track spawns racers, and the start line, curbs and grandstands render.
- Rain, the 3D wipers and the modern steering wheel render in cockpit view.
- Junction fix confirmed in screenshots.

**Not verified**
- All audio (headless has no sound output).
- Performance on the Xiaomi tablet. Car GLBs grew from about 1 MB to 3–4.5 MB each because of the extra detail.
- Responder arrival filmed end-to-end; coast water look up close; cruise on a real device.

## Session 5b: UI, interior and emergency-light fixes (from tablet screenshots)

**UI**
- The action buttons (CAM, HORN, HOOD, RADIO, CRUISE, WIPE, LIGHTS, hazard, phone, menu) were a row of big circles across the middle of the screen. They are now a compact toolbar along the top, between the money pill and the minimap.
- Old saved button positions are reset once (layout version 2) so the new layout applies.

**Interior (all 16 cars rebuilt in Blender)**
- Steering wheel button pads: the white "checkerboard" squares are now dark, softly backlit keys with an aluminium-ringed scroll wheel.
- The rear-view mirror sat at eye height near the dash and showed up as a big black slab in the windshield. It now hangs from the roof line, with a reflective glass face and a stem.
- Rounded cluster hood and a padded dash lip with stitching (kept clear of the screens). The door top rail is padded leather instead of a bright aluminium strip.
- Ambient strip is dimmer, the dome light has its own material, and the column shroud is slimmer.
- The centre screen is redrawn: status bar, map, then a panel with speed, gear, radio and balance.
  - Its canvas now follows the screen's real shape (portrait on the Crest).
  - Text no longer overlaps; this was a font-size bug.
- Soft cabin fill light in first person (the headliner was rendering pitch black). The eye point is 4 cm lower.

**Emergency lights**
- The LIGHTS button cycles off → lights only → lights + siren. DOT trucks have amber lights but no siren.
- In both modes, traffic ahead signals, pulls to the kerb, stops, then eases back into its lane. Reach is 55 m with lights only and 90 m with the siren.

**Tested (headless, 1000×560 to match the tablet):** Crest and Sable cockpits; toolbar placement; light-mode cycling (LIGHTS → 🔵 ON → 🔊 SIREN → LIGHTS); an AI car pulling over (pull 0.68, slowing) on Harbor Bay.
**Not verified:** siren audio, feel on the real tablet. The inside of the A-pillars still shows body paint.

## Session 5c: police radio, smart AI units, multi-step scenes, paramedic job

**Police / EMS radio (📻 RADIO button while on duty, or the B key)**
- Panel with a scrolling log and buttons:
  - Backup (10-78), tow truck, ambulance, highway service.
  - On scene (10-23), available (10-8), copy (10-4).
  - Voice on/off.
- A two-line radio HUD sits under the toolbar. Each transmission plays a squelch and is spoken with the browser's speech synthesis, with a different pitch per callsign.
- Normal chatter between AI units while on duty: traffic stops and code 4, coffee breaks, loose dog, parking complaint, weather warnings, praise after you clear a scene.

**Smart AI emergency units (police, backup, tow, ambulance, DOT, fire)**
- They spawn out of view and follow a route on the real road graph (GPS router), keeping right and slowing for bends.
- Traffic ahead pulls over for them. They swing into the opposite lane to pass a stopped queue, and skip ahead if stuck.
- They park by role:
  - Backup and the officer: angled on the shoulder behind the scene.
  - Tow: in front of the car.
  - Ambulance: ahead of the scene.
  - DOT: further back.
- Backup called to you parks behind you, follows you when you drive off, and leaves when you radio 10-8.
- Each unit radios dispatch acknowledgements, ETA, "on scene" and its results. The tow truck hooks the car and drags it away.

**Multi-step traffic scenes**
- Four kinds, each with its own checklist:
  - Broken-down car: secure → flares → talk → tow → direct traffic → reopen.
  - Rear-end collision: two cars; adds ambulance if injured, plus a report.
  - Debris: debris props; DOT clears them.
  - Stalled delivery truck: needs backup first.
- The task card shows the current step, unit ETAs and the driver's quote. Pay depends on steps, queue size and speed; you lose pay for working without lights.
- Off duty, dispatch sends an AI officer (or you call one with the phone), and it works the whole checklist by itself, calling its own tow, ambulance and DOT.

**Paramedic job (Phone → Jobs → Paramedic)**
- Drives the Medic ambulance. A Meridian General hospital sign and bay are placed near the map centre and shown on the minimap.
- Calls are priority 1 or 3. Critical patients' condition drains over time.
- Stop at the patient with lights on → TREAT PATIENT → drive to hospital → HAND OVER. Hard braking, swerving and crashes cut comfort; pay depends on condition and comfort.

**Tested (headless, with a `__game.sim()` fast-forward hook)**
- Debris scene by the player: all steps; the DOT truck drove 343 m and arrived; paid $757.
- Collision with injury: the ambulance and tow drove in and did their jobs; paid $878.
- Truck scene worked entirely by the AI officer, with its own backup and tow.
- Paramedic run: treat → hospital → paid $652.
- Backup arrives, follows the player, and leaves on 10-8.

**Not verified:** spoken radio and siren audio on the tablet (no audio in headless).

## Session 5d: interior fix (dashboard height, steering wheel, pillars)

- **Steering wheel bug:** the two main spokes were rotated 90° the wrong way, so one stuck straight up (the "slab" above the hub) and one went straight down. The spokes now run out to 3 and 9 o'clock behind the button pads; trucks get a proper four-spoke wheel.
- **Wheel details:** flatter, satin airbag cover (it looked like a shiny ball). The column is shorter and the shroud and stalks are tucked under the hub. The wheel is 4.5 cm higher.
- **Dashboard lifted:**
  - Taller dash body with a sloped top pad, clamped under each car's windscreen line.
  - Dash face moved to x=0.56. The cluster, gauge rings, wide display, centre screen, vents, start button and glovebox now sit on that face. The cluster used to be half buried inside the dash, which is why the gauges looked tiny.
  - The centre stack moved so the HVAC knobs are no longer hidden inside it.
  - The bright carbon strip is now satin black with a thin aluminium line.
- **A-pillars and roof inside:** the glasshouse shell gets an inward solidify with a dark trim material, so the cabin no longer shows body paint.
- **Eye point:** 3 cm lower.
- **Checked in the game:** Sable (binnacle), Crest (classic, portrait screen), Solenne (wide), Atlas (truck wheel).

## Session 6: realism pass, on foot, traffic control, DOT, patrol, career

- **Physics:**
  - Tyre load sensitivity with lateral load transfer and anti-roll bars.
  - Tyre temperature and wear; wear is saved and new tyres cost $400.
  - Brake bias. Wheels can lock with ABS off.
  - Coolant temperature: limp mode above 112 °C, higher idle when cold.
  - Gearbox shifts by throttle, with kickdown and a rev-match blip.
  - Surfaces (road, kerb, grass, gravel). Puddles and aquaplaning in the rain. Damage pulls the car to one side.
- **Garage setup:** suspension stiffness, brake balance and gearing (free).
- **On foot:**
  - 🚪 button or F to get out and back in. Walk and jog; a passing car can hit you.
  - First- or third-person camera. The third-person camera pulls in and up when the car is behind you, and the cluster hides while you walk.
- **Traffic control at crashes:** on foot at the scene you choose which side GOes or STOPs. Letting both sides go at once is penalised, and drivers honk if you hold them too long.
- **Two kinds of police:**
  - Traffic police drive the new Brannock **Vigil** SUV (yellow/blue check, push bar) and handle crashes and jams.
  - Patrol drives the Sentinel and handles speeders (pull over → talk → ticket), stolen-car pursuits, suspicious vehicles and disturbances.
- **DOT job (Warden):**
  - Debris pickup, potholes and lane closures (4 cones).
  - Towing broken-down cars to the depot on a hitch.
- **Courier job:** fragile cargo. Freight trailer on the big trucks.
- **Ambulance:** 290 kW, 7 gears, AWD; AI medic units are faster too.
- **World:**
  - Speed limit sign and 6 speed cameras. Police can pull you over (ticket, or escape).
  - Traffic personalities: timid, normal, aggressive, slow reactions, red-light runners. Cars dodge around crashes.
  - Rush hour (fuller roads) and quiet nights. Random roadworks. More traffic overall.
- **Career:** Rookie → Regular → Senior → Expert → Legend; each rank adds +10% pay.
- **Feel:** speed FOV, cockpit head roll and shake, off-road jitter, vibration. New gravel and rain-on-roof sounds, squeal that follows slip, cabin-filtered wind.
- **Replay:** last 15 s from TV cameras (menu or Y).
- **Graphics and performance:** glow halos on lamps and car lights at night; FPS counter; auto resolution.
- **Not done:** driving school and bus routes.
- **Not verified:** feel and audio on the tablet.

## Session 6b: cockpit view
- In the game the steering wheel sits 5.5 cm lower and 1.5 cm closer, so the gauges show over the rim instead of behind the hub.
- The eye point is 2.5 cm higher and 6 cm further forward than before, so less of the roof edge covers the windscreen and overhead signs and lights stay in view.
- Checked on Sable, Meridian, Medic, Atlas and Vigil.

## Session 7: bus routes, driving school, junction jams, walking joystick, more traffic
- **New vehicle:** Corvan Transit 9 city bus. Built from the van body stretched to about 9 m, with a long window line and pillars, an amber destination sign, a yellow MERIDIAN TRANSIT band and steel wheels. The chase camera now pulls back further for long vehicles.
- **Bus driver job:**
  - Five-stop routes with blue BUS STOP poles and benches. Passengers wait at each stop.
  - Stop and hold OPEN DOORS; people get on and off.
  - Every stop has a timetable. Comfort drops with harsh driving and hits; driving past a stop counts as a miss.
  - Pay comes from fares, punctuality and comfort.
- **Driving school job (Meridian City):**
  - The instructor gives junction-by-junction directions; the route is planned over the road grid.
  - Scored out of 100 for: indicating before turns, wrong turns (re-planned), speeding, red lights, harsh braking and collisions.
  - Three lessons, then the driving test (pass mark 70, or 80 for the test). A blinker left on from the last turn does not count against the next junction.
- **Junction jams (traffic police):**
  - Signals fail at a crossroads: 2 sides at a grid corner, 3 at the edge, 4 inside. Traffic crawls through as an all-way stop, so heavy queues build.
  - Dispatch sends you straight there, with no report step. Steps: park with lights on, run the junction on foot, then reset the signals.
  - The panel has one GO/STOP button per side, laid out to match where you are looking, plus ALL STOP. Cars from two sides meeting in the box count as a near miss.
  - Queues are topped up from far away. AI officers run it on their own if you are not on duty.
- **Traffic:** Meridian City now has 20 / 34 / 48 cars by quality (was 10 / 18 / 26); the road maps have 22 / 36 / 50.
- **On foot:** a joystick replaces the steering wheel and pedals. Push in any direction to walk relative to the camera; push all the way to jog. The pedals, gear and indicator buttons hide while you walk.
- **Checked headless:** a 3-way junction cleared by hand (13 cars), a 4-way and a breakdown cleared by AI officers, a full 5-stop bus route paid out, a driving lesson passed (indicators detected), joystick directions.
- **Not verified:** how many cars the tablet can draw smoothly (auto resolution should help).

## Session 7b: 360° steering, street sweeper, deeper traffic police engine
- **Steering wheel:** the touch wheel now tracks your finger round and round (angles are unwrapped), so you can spin it a full turn. Full lock is at 360° by default; Settings → Wheel rotation offers 180° to 720°. The on-screen wheel and the 3D cockpit wheel turn by the same amount, and the wheel centres when you let go. Checked with real mouse drags: 90° gives 25% lock, 360° gives full lock.
- **New vehicle, Corvan Sweep street sweeper:** Built from the Ridge pickup. White with an orange CITY CLEANSING band and amber beacons. It has a hopper body with a tipping door and hose drum, a suction mouth, and two gutter brushes on arms that spin in the game.
- **Street sweeper job:** litter piles sit along the kerb over a few blocks. Drive the brushes over them below 25 km/h; faster and they miss. Pay is per pile. Checked headless: a full route was swept and paid.
- **Brannock Vigil:** engine pitch ×0.68 and a darker filter, so it sounds deeper.

### Session 7c — phone scroll fix
- The phone re-rendered every second and jumped back to the top. It now keeps the scroll position, and the list scrolls smoothly on touch (pan-y, contained overscroll).

### Session 7d — junction panel
- Tapping a side now gives it GO and stops the others in one tap. A centre NEXT button sends the busiest side, the busiest waiting side pulses, and ALL STOP sits in the corner. The panel is smaller and sits bottom-right.
- Fix: the panel stayed on screen after the junction cleared (the CSS !important beat the hide) and covered RESET SIGNALS.

### Session 7e — busier traffic direction
- Directing traffic at a breakdown now fills BOTH lanes on each side, packed close (10 cars behind, 8 oncoming), and tops up every 6 s while fewer than 8 are waiting (it used to be 4+4, refilled every 25 s).

### Session 7f — Traffic police 2, view-based panels, rougher bumps
- New job **Traffic police 2** (phone → Jobs): an endless rush-hour post at the most central 4-way crossroads. It adds 24–44 extra cars to town (depending on quality setting) and keeps feeding all four queues. It pays $9 per car through, angry horns and a penalty when a side waits more than 45 s, and the post closes when you change job.
- The lane buttons follow your view: the junction panel and the breakdown panel both place each side where it actually is from where you stand and look, and recalculate as you move.
- Breakdown traffic direction: the oncoming side refills every 3 s. Fixed oncoming spawns failing on blocks longer than 34 m. Only the blocked lane swings out, and oncoming cars aren't held inside the junction box (this fixed a deadlock).
- Junctions under manual control: a side only enters once the box is clear of other sides' moving cars, and cars stuck in a box for 2.5 s squeeze out for 3 s (no more total gridlock).
- Speed bumps are 10 cm and sharper-edged (were 7 cm), so the body moves about twice as much. Each bump adds a camera jolt and a short phone vibration, and the bump models are taller to match.

### Session 7g — control tower
- Every junction you run by hand (signal-out jams and Traffic police 2) gets a control tower on the corner signal pole: a ladder, a deck, yellow railings and a desk. Walk up and press CLIMB TOWER ▲ for a high camera over the whole junction; drag or use the joystick to orbit. CLIMB DOWN ▼ brings you back to the street.
- Inside a junction you control, cars pass through you: no hits, and queued cars don't block your walking.
- The lane panel now uses the real camera position and direction, so it's right from the tower too.
- Cars squeezing out of a gridlock no longer count as your near misses.

### Session 7h — free on-foot camera, less lag
- On foot the camera is free: drag to look and it stays where you leave it (no spring back), and the joystick only moves the walker, it never turns the camera. Keyboard A/D still turns the view.
- Lag on foot: every walk/camera check tested all ~1150 trees/poles and 191 buildings (up to ~20 times a frame). Now only colliders within 40 m are tested (refreshed every 0.6 s or 15 m), and the camera only checks buildings, in coarser steps.

### Session 7i — stacked cars, missing lane button
- Cars fed into junction queues were placed by count, not by where the last car really was, so they spawned on top of each other. Now each one joins the back of the shorter lane, 7.4 m behind the real last car, or isn't added. Test: 0 overlapping cars out of 61.
- From a diagonal view (the tower), two roads could land in the same button slot, so one button vanished. The panel now gives each road its own slot (best fit of the 4 roads to Ahead/Right/Behind/Left).

### Session 7j — lane buttons flipped
- Ahead/Behind and Left/Right came out swapped from the tower. Angles were measured from the camera position, which sits behind the near road, and the best-fit had a tie on a diagonal view. Now each side's direction is measured from the junction (or breakdown) centre against the camera's facing, the fit uses squared error, and the tower camera starts looking straight down a road. Checked by projecting each queue to the screen: Ahead at the top, Behind at the bottom, Left on the left, Right on the right, also with the view turned 40°.

## Session 7k — Vigil redesign + drone mode
- **Vigil (traffic police car) redesigned**: Y-spoke rims, hammer headlights, full-width tail bar, front lip, roof drone carrier (rails, alu tray, H-pad, 4 yellow clamp handles, amber lamps). Much faster: 440 kW / 720 Nm, mass 2050 kg, mu 1.08.
- **Kestrel drone** (`build_drone.py`): white shell, graphite belly, tinted canopy, carbon arms, yellow rotor guards, skids, gimbal camera, nav LEDs, red/blue strobes. Spinning rotors with blur discs.
- **Drone mode**: stop the Vigil, tap 🛸 DRONE (or X) to launch. Joystick to fly, ▲/▼ to climb/descend, push the stick fully for boost (~137 km/h). 650 m range, battery with auto-return under 10%, building/ground collision, chase cam and FPV (CAM). RETURN flies it home and docks it on the roof.
- Junction incidents and Traffic police 2 can be directed from the drone (within 70 m).
- Verified headless: launch → climb to 27 m, 130/137 km/h, auto-dock, junction panel shows and switches to manual from the drone. Not verified: tablet fps, drone sound by ear.
- Published version 1796938225-e873.

## Session 7l — More speed bumps
- Meridian (grid) city: 18 → 46 bumps, no repeats on the same block.
- Other maps: 80% of non-highway streets 60 m+ get a bump; streets over 130 m get 2, over 220 m get 3, kept 25 m clear of junctions. Counts now: town 24, bay 87, coast 29. Highways stay bump-free.
- Published version 1796938577-8589.

## Session 7m — Straight steering + traffic police fleet
- **Steering pull fixed**: crash damage added an alignment pull (left on odd-length car ids like the Vigil). With 60% damage the car turned 67° in 10 s hands-off; now 0°. Also: 3% touch dead zone, and the wheel lets go on `lostpointercapture`.
- **Traffic police fleet**: picking Traffic police or Traffic police 2 in the phone now opens a car picker (choice saved):
  - Brannock Vigil: SUV, 440 kW, drone.
  - Brannock Marshal: crossover, 300 kW, tight turning (new).
  - Veyra Strix: pursuit sedan, 480 kW (new).
  - Aurex Harrier: supercar, 600 kW (new).
- All use the yellow/blue check and the police light bar. AI traffic-police units are drawn from the whole fleet.
- Published version 1796938855-9d44.

## Session 7n — Slider pedals, Bastion, thicker bumps
- **Slider pedals** (new default; Settings → Pedals can switch back to on/off buttons). Finger height on GAS/BRAKE sets the amount, and a fill bar shows it. Tested: press low 0.17, middle 0.63, top 1.00, release 0.
- **Corvan Bastion**: tall high-roof traffic police van, 330 kW.
  - New spec knobs: `steerGain` 1.75 (twitchy rack), `lockKeep` 2.2 (keeps lock at speed), `damp` 0.1 (bouncy), `travel` 1.8 (bigger body motion), soft 0.8, cg 1.08, arb 0.4.
  - Offline vs Vigil: same small steer input gives 20.3 vs 12.6 °/s yaw; body roll about 9.3° vs 1.0°; bump pitch 2.9° vs 2.0° and keeps bouncing.
- **Thicker speed bumps**: physics hump 0.5 m → 0.9 m long, 10 → 12 cm high; props scaled 1.9× along the road and 1.75× taller.
- Published version 1796939196-af62.

## Session 7o — Bastion retune
- Nyar wanted it sensitive to bumps, not to steering. Steering is back to normal: no `steerGain`/`lockKeep`; arb 1.0, soft 1.0.
- New `bumpAmp` 2.4: the road profile under its wheels is amplified. With damp 0.12 it keeps bouncing.
- Offline vs Vigil: bump heave 13.6 cm vs 4.4, pitch 7.4° vs 2.0°; yaw 13.0 vs 12.6 °/s; roll 1.9° vs 1.0°.
- Published version 1796939357-534d.

## Session 7p — Living city + feel and sound
**Living city** (Meridian grid; bus stops and weather on every map)
- Zebra-crossing pedestrians (5/8/12 by quality):
  - They wait at the kerb until their arm has a red with 12.5 s or more left, then walk across with a leg/arm swing.
  - They are obstacles for AI traffic, so turning cars give way.
  - The player gets a −$40 warning and the pedestrian steps back.
  - They respawn at crossings 35–150 m away.
- Stop line: cars now stop 4.6 m earlier, at the painted line, so the crossing stays clear. Hand-run junctions keep the old point. Traffic police 2 throughput unchanged (27 vs 28 in the regression test).
- Bus stops around town with 1–3 people waiting (4/6/9 by quality); hidden beyond 170 m.
- Honking: a car stuck behind you at a green honks after 3 s, with longer blasts after 9 s.
- Driver mistakes every 18–40 s near you: brake-check, drifting out of lane (no indicator), running a red, dozing at a green.
- Police chases every ~3–5 min:
  - A fleeing car (about 83 km/h) and a Sentinel take the same turns via a trail map.
  - Distant siren, panned and dulled by distance; traffic ahead of the chase pulls over.
  - On police duty with lights on, staying within 14 m for 4 s boxes the runner in (+$300).
- Day-based weather: a forecast per in-game day (morning mist 4.8–8.6, showers or a storm in the afternoon, sometimes rain at night). Radio forecast around 06:30; the phone Weather app shows it.
- Evening rush: +45% cars 16:12–18:54 (+20% in the morning), removed out of sight afterwards.

**Feel and sound**
- New siren: overdriven two-oscillator horn speaker. Wail, yelp (tap HORN while the siren is on), hi-lo for the ambulance.
- Crash: thump, staggered metal crunch, scrape, and glass tinkle on big hits.
- Speed bumps: chassis thunk plus tyre chirp. Turbo blow-off on lift.
- A wrecked engine misfires.
- Each traffic police car sounds different: Strix V8TT, Harrier V10, Marshal turbo-4, Bastion diesel.
- Damage: deeper dents; a cracked windscreen in the cockpit that grows at 25/50/75% damage and starts on the side that was hit; darker, thicker engine smoke.
- Published version 1796983016-0e84.

## Session 7q — No windscreen crack, sharper high-speed steering
- Removed the cockpit crack overlay and the crack texture on the glass. Dents and smoke stay.
- Speed-sensitive lock fades less: `spd²/900` → `spd²/2400`.
  - Offline, 12% steer: yaw after 0.3 s at 150 km/h goes from 11.0 to 17.4 °/s; at 100 km/h from 14.6 to 19.5 °/s.
  - The steady-state radius is grip-limited (about 0.8 g), so turn-in is quicker but the cornering limit is unchanged.
- Published version 1796983496-f0c1.

## Session 7r — More grip, less sliding
- Tyres:
  - Base grip ×1.2.
  - Cold-tyre penalty 0.86 → 0.94.
  - Worn tread costs at most 12% (was 20%).
  - Load-sensitivity loss 0.32 → 0.2, floor 0.68 → 0.8.
  - Gentler fall-off past the slip peak (`sin(1.32·atan(10α))`).
- Rear axle ×1.3 (handbrake still halves it), so more grip doesn't turn into oversteer.
- Sport tyre upgrade steps 0.07/0.14 → 0.12/0.25.
- Offline at 70 km/h:
  - Max lateral g 0.87 → 1.10 (Vigil with tyres 0.95 → 1.36; Harrier 1.17 → 1.41).
  - Body slide at full lock 10–13° → 3–4°.
  - Handbrake turn still slides about 30°. Turn-in response unchanged.
- Published version 1796989944-57e5.

## Session 7s — Endless Straight, shift sound, siren, air horn
Nyar sent three screen recordings of sound effects (YouTube/Google). They were analysed only as references: no third-party audio is shipped, and every sound is synthesised.

**Map: Endless Straight** (`straight`)
- Two 8 km straights (3 lanes each way), joined by 110 m radius loops. Counts as a track: no bumps, no traffic, no incidents.
- Distance boards every 500 m on both straights.
- Speed HUD replaces the lap timer: live speed, run top, best per car (saved in `save.vmax`), 0–100 and 0–200 times.

**Fixes found while testing**
- The grass ground plane (two huge triangles) poked through the road at speed through depth imprecision. It is now tessellated 64×64, lowered to −0.12 and given a polygon offset. Affects every RoadWorld map.
- The lap/speed HUD was never visible: the code cleared the inline display, so the stylesheet's `display:none` won. Now set to `block` (fixes the lap timer on the circuits too). Moved to top 72 px, clear of the top bar.

**Sound**
- Gear shifts: ignition-cut dip, gearbox clunk, selector click, exhaust crackle on flat-out upshifts, wastegate chatter on turbos.
- Siren wail rebuilt to match the reference:
  - Scheduled sweeps 850 → 1550 Hz over 1.5 s, falling back over 2.5 s, plus a start-up whoop from 600 Hz.
  - Measured in the browser: 851–1523 Hz with a ~4 s cycle.
- LIGHTS now cycles lights → wail → yelp → off.
- Emergency vehicles (police, ambulance, DOT trucks) get an air horn on HORN: three detuned sawtooth reeds at 233/277/311 Hz with a pitch swoop. Measured 312 Hz.
- Published version 1797007321-79a7.

## Session 7t — Remodelled buildings, pit services on the straight
**City kit remodel** (`build_city_kit.py`; 32 pieces, about 42k tris for the whole kit)
- Facade detail lines up with the painted windows; UVs are world-space, one tile = 4 bays × 4 floors = 12 m:
  - Punched (brick/plaster): stone sills under every window.
  - Ribbon (concrete): continuous ledges.
  - Curtain (glass): vertical fins every 3 m and spandrel lines every floor.
- Stone plinth, cornice, front entrance with canopy, wall lamps and steps. Setback terraces get glass railings; the tower crown gets a lit band and a red beacon. Balconies get handrails.
- Roofs: parapet coping, AC units with fans, stair core with door, timber water tank on brick/plaster blocks, solar panels on concrete offices, antenna.
- Shops: striped sloped awnings, a sign board with a plain-word name (CORNER MARKET, HARBOR CAFE, PHARMACY, MERIDIAN BAKERY; no logos), planters.
- Houses: door surround, porch with posts and roof, chimney, gutters, window boxes, mailbox.
- Garage (Torque & Tint): open middle bay with a tiled floor, yellow two-post lift, tool wall and chest, strip lights, air compressor, customer bays, and a REPAIR . TUNE . PAINT roadside pylon.
- Fuel station: canopy downlights, pump screens and hoses, shop fascia (SHOP . COFFEE), AIR machine, bins.
- Fixed: rooftops on the lots were centred on the pad instead of the building, which gave a big floating roof slab. `rooftop(..., at=)` now offsets them. Sign boards use a non-metal dark material.

**Endless Straight**
- Pit garage (repair, tune, paint, upgrades: the full garage menu) and pit fuel, inside the loop 120–190 m before the start line.
- `RoadWorld.putLot()` factored out of `placeLots()` for reuse. Tested: the GARAGE and REFUEL buttons appear in their zones.
- Published version 1797011518-c495.

## Session 7u — Follow drone camera
- New CAM mode **Drone** (5th in the cycle; `followDrone()`):
  - Chase: trails 9.5–14 m behind and about 3 m up, swinging gently side to side, lagging by an offset relative to the car so it keeps up at 300 km/h. Orbits slowly when you're parked.
  - Fly-by: above 80 km/h, after 6 s of chasing it sprints about v·2.4 + 30 m ahead to a spot 9–13 m beside the road, 1.4–5 m up, overtaking the car.
  - Hold: it stays put and tracks the car, zooming the FOV (14–62°) to keep it framed as it blasts past. 40 m after the pass it chases again. Light hover wobble throughout.
- Verified on the straight in the Harrier: about 200 m ahead, then the car passes at 275 km/h with FOV 50 → 14°.
- Fix: the sky box (±2 km at the origin) now follows the camera. On the 8 km straight the far end of the map was outside it and showed a black sky.
- Published version 1797012107-754b.

## Session 7v — Box-body rescue ambulance, truck face
Inspired by Nyar's reference screenshots (general style only: fictional names, a generic six-armed medical star, no badges).

**Chassis** (`_ambulance()` in car_specs)
- The Ridge truck with the chassis stretched ×1.9 behind the cab, recentred (7.2 m long) and scaled ×1.24 in height (width unchanged).
- Blunt nose: the hood stays high to the front, square corners. 0.50 m wheels.

**Box module** (`amb_box` in build_car)
- Shell 3.05 m tall and 2.28 m wide in deep red, with a white lower band and pinstripe, and a wheel arch with liner and trim.
- Roof cap with an A/C pod. Three or two compartment lockers with chrome handles; a kerb-side walk-in door with window, handle and step.
- RESCUE AMBULANCE / MERIDIAN EMERGENCY MEDICAL / M1 lettering on both sides.
- Blue medical star on both sides and on the rear-door windows.
- Corner warning lights (red), white scene lights, a front-facing pair over the cab.
- Rear: red/white strip, corner reds, vertical tail clusters (brake/amber/reverse), grab rails, door split, windows.
- Red/yellow chevron panel (painted texture, slight emission), step bumper.

**New head style `truck`**
- Wide rectangular clusters with a chrome bezel, twin projectors (low/high), an LED underline and upright, amber corner and wrap-around marker.
- Tall chrome grille with a crown bar, heavy chrome bumper with recess, fog lamps and white flashers.

**Game**
- `medic` is now the Corvan Rescue, 3.9 t, the Paramedic job's vehicle.
- Verified in-game front and rear: the lights flash with the siren.
- Published version 1797188955-4e0f.

## Session 7w — New fronts on every car
- New `v9` head styles:
  - `wrap`: chrome bezel, wide wrap-around cluster, twin projectors with DRL rings, LED brow, amber corner.
  - `quad`: dark band with four LED blocks plus brow and upright.
  - `split2`: high LED blade, main lamps in low black pockets.
  - `cring`: wide cluster ringed by a C-shaped LED.
  - `retro`: big chrome round lamp plus a small driving lamp.
- Face layout: the lamp band is tucked under the hood edge, the grille fills the gap between the lamps at lamp height, plus a full-width lower intake with chrome lip and corner air curtains. Trucks use the `truck` face.
- Assignments:
  - meridian retro · wren cring · mote quad · sable wrap · haul/transit split2 · crest split2 · atlas quad
  - ridge/warden/sweep truck · sentinel quad · vigil split2 · marshal cring · strix split2 · harrier cring · bastion quad
  - solenne wrap · tallis wrap · lyra wrap · aurelle cring · vanta split2 · medic truck
- **Bug fix in the mesh builder** (affected every car): `MB._tag` labelled `faces[n0:]` as "the new faces", but BMesh reuses freed slots, so new faces could land mid-list. Tags went onto the wrong faces: front headlamp discs came out as red tail-lens material (the "red dots" on the old fronts). `_n()` now snapshots the face set and `_tag`/`new_faces` tag exactly the new ones.
- `strip()`/`lamp_disc()` ignore ray hits more than 3.2 m from their origin, so a ray that misses the near face can't decorate the far side.
- All 23 cars rebuilt and re-uploaded. Published version 1797266440-d85b.

## Session 7x — Ambulance fixes from Nyar's tablet screenshots
- **Windscreen and interior:** the spec scaled `GH[1]` as a height, but it's the windscreen-base x. The greenhouse ended 1.2 m short, so the windscreen came out as solid red body. Inside the cab you saw red or a dark blob, and the interior and camera were anchored wrongly. Now `GH = (T(x0), T(x1))`.
- **Cab height:** no longer scaled ×1.24 (Zs = 1). Same proven Ridge cab, like a pickup-based Type I ambulance; the box is 2.88 m.
- **Nose:** everything ahead of the windscreen base compressed ×0.62. The hood drops to 1.15 → 1.01 m, so the driver sees the road. Lamps, grille and intake heights adjusted.
- **Rear:**
  - The chevron panel was 9 mm inside the rear wall box, so it was hidden on the tablet. Now 3.5 cm proud, and the door split, windows, stars, handles and lights are moved out too.
  - New chrome cluster housings with round reverse, indicator, tail and brake lamps (brake lights with the brakes).
  - Star arms now in front of their discs.
- **Engine:** 290 → 450 kW, 680 → 1250 Nm, final 3.4 → 3.9. Offline: 0–100 8.2 s → 4.8 s, about 250 km/h after 40 s.
- Published version 1797276827-ed61.

## Session 7y — Emergency right of way, phantom crashes, brakes, suspension
- **Phantom crashes:** rush-hour and night thinning puts traffic cars to sleep (invisible), but `collide()` still tested them, so the player hit invisible cars in clear streets ("Crash!" plus damage). Sleeping/hidden cars are now skipped.
- **Emergency right of way** (`emergencyRightOfWay()`), with lights or siren on:
  - Every car approaching the junction ahead (grid: nearest node within 60 m in front; road maps: the node near 25 m ahead) gets `emStop`. Same-direction cars behind you are skipped.
  - Grid traffic holds at the stop line even on green and won't enter the box; road-map traffic stops 4 m short. Cars already turning clear the box.
  - Tested: 6 cars on three approaches (two with green) all stopped at the line, then the green ones went once the emergency passed.
- **Brakes:** force ×1.5 instead of ×1.1; ABS holds 97% of grip instead of 85%. 100–0 km/h: Meridian 36.4 → 31.3 m, Vigil 33.9 → 29.4 m, ambulance 38.3 → 32.6 m.
- **Suspension:** 1.65 Hz (was 1.5) and damping 0.42 (was 0.3), so it settles in one wave instead of floating. Progressive bump stops (tanh cushion over the last 25% of travel) instead of a hard clamp. The Bastion keeps its own bouncy tune.
- Published version 1797340244-4d11.
