# Automotive Simulator — production repository

Open-world driving / taxi simulator. Blender first, Unreal Engine 5 later, **Android tablet
(Xiaomi Pad 6S Pro 12.4) is the target device**.

## Folders
| Folder | Contents |
|---|---|
| `Blender/Scripts/` | Procedural generators — the *source of truth*. Re-run to rebuild an asset. |
| `Blender/Vehicles/`, `Engines/`, `Interiors/`, `Environment/`, `Materials/`, `Animations/` | `.blend` files |
| `Exports/` | GLB / FBX / textures ready for Unreal |
| `Documentation/` | Dev log, standards, renders, polycount reports, logos |
| `UnrealProject/`, `Audio/`, `Backups/` | Reserved for later stages |

## Rebuilding the first vehicle
```
pip install bpy==5.3.1            # Blender as a Python module (Python 3.13)
SIM_ROOT=$PWD python Blender/Scripts/build_veyra_solenne.py
```
Env: `SIM_RENDER=0` skips renders, `SIM_SAMPLES=32`, `SIM_VIEWS=01_front34,03_side`.
In desktop Blender: open the Scripting tab, load the script, set `SIM_ROOT` (or keep the
default relative path) and press Run.

## Naming convention
| Prefix | Use | Example |
|---|---|---|
| `VEH_<Brand>_<Model>` | vehicle root collection / file | `VEH_Veyra_Solenne` |
| `VEH_<Model>_<Part>` | vehicle mesh objects | `VEH_Solenne_Wheel_FL` |
| `ENG_<Code>_<Part>` | engine meshes (reusable) | `ENG_VX8_Intake` |
| `M_<Type>_<Variant>` | materials | `M_Paint_SolenneBlue` |
| `T_<Asset>_<Map>` | textures | `T_Solenne_Cluster` |
| `SOCKET_<Purpose>` | empties Unreal reads as sockets | `SOCKET_Camera_FirstPerson` |
| `UCX_<Mesh>` | collision hulls (Unreal convention) | *(stage 5)* |
Wheels: `_FL _FR _RL _RR`. Axes: **+X forward, +Y left, +Z up, metres**, origin on the ground between the axles.
Each wheel's origin is its hub centre so Unreal can spin it.

## Quality & performance budgets (tablet)
| Asset | Showcase (Blender) | In-game LOD0 | LOD1 | LOD2 |
|---|---|---|---|---|
| Hero (player) car incl. interior | any | ≤ 80k tris | 30k | 8k |
| Traffic car (no interior/engine) | — | 15k | 6k | 1.5k |
| Engine (shown only in garage) | any | 20k | — | — |
- Draw calls: one car ≤ ~12 material slots in game; parts sharing a material are merged
  (the build script already merges trim, lights, interior and seats into single meshes).
- Textures: 2048² max on the hero car, 1024² for traffic; ASTC compression on Android.
- Glass is a separate object (translucency sorts separately and is costly on mobile).
- Wheels share one mesh (instancing).
- Procedural Blender shader nodes (e.g. carbon weave) do not export — they get baked to textures in stage 5.

## Game (Meridian City Drive)
`Game/` — `npm install && npm run build`, then copy `index.html` and `Exports` GLBs into `Game/dist/` (see DEVLOG) and serve `dist/` over HTTP.
