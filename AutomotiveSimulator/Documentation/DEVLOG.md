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
