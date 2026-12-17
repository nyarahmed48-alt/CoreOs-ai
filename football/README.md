# PITCHCRAFT — 3D Football (TypeScript + Three.js / WebGL2)

A browser football game with custom ball aerodynamics, articulated procedurally-animated players, a
tactical utility AI, a goalkeeper that reads curved shots, and six game modes. Original teams, names,
stadiums and art — everything (textures, crowd, audio) is generated procedurally at runtime; no assets
are downloaded.

```bash
cd football
npm install
npm run dev        # http://localhost:5180
npm run build      # typecheck (strict) + production bundle in dist/
```

## Architecture

```
src/
  main.ts                    boot (WebGL2 check) → Game
  config/constants.ts        every physics / pitch / AI / difficulty constant
  core/                      math helpers, seeded RNG, value noise, typed event emitter
  engine/
    GameLoop.ts              fixed 120 Hz simulation, interpolated render (alpha) at display rate
    Input.ts                 keyboard + mouse + Standard-Mapping gamepad → actions (edge-latched per tick)
    CameraRig.ts             Broadcast, Tele, Dynamic, Pro, Free-Kick aim, behind-goal, replay/trophy orbit
    Audio.ts                 procedural WebAudio: crowd bed + swell + chants, kick thud, post clang, net, whistle, rain
    Renderer.ts              ACES filmic tone mapping, PCF shadows, HDR composer with UnrealBloom
    Replay.ts                ring-buffer recorder (ball, every bone of every rig, net cloth) + slow-mo playback
  physics/
    BallPhysics.ts           ball integrator (2 sub-steps per tick), drag crisis, Magnus, knuckle, turf contact, predictor
    KickSolver.ts            shooting-method solvers: ground pass, lob/cross, curled shot, chip; xG model
    GoalFrame.ts             capsule posts/crossbar (torus-like joints), goal-line test
    GoalNet.ts               spring-mass net: analytic elastic envelope (absorbs momentum) + Verlet cloth visual
    Dribble.ts               close-control spring vs. sprint touches, stamina-driven touch noise
    Boundary.ts              ad-board perimeter collider
  entities/
    BallDesigns.ts           4 procedural balls (colour/normal/roughness/metalness maps)
    PlayerRig.ts             articulated humanoid, procedural locomotion/actions, analytic 2-bone IK
    Player.ts                stats, momentum movement, stamina/balance, action state machine
    SkillMoves.ts            9 skill moves as ball/foot/body timelines with feints and release
    Kits.ts / TeamsData.ts   kit textures with numbers; 16 fictional clubs with deterministic squads
  ai/
    InfluenceMap.ts          2 m spatial influence grid per team
    TacticalAI.ts            utility AI (carrier options, support runs, press/cover/line) per team
    GoalkeeperAI.ts          bisector positioning, curve-reading saves, 1v1 smother, distribution
    Formations.ts            4-4-2, 4-3-3, 4-2-3-1, 3-5-2 + tactics (mentality, pressing, width)
  world/
    Pitch.ts                 painted turf (stripes, chalk, wear), micro-normal, sheen, skid marks, grass blades
    Stadium.ts               superellipse stand generator → 4 venues, LED boards, floodlight towers, training props
    Crowd.ts                 instanced GPU-animated crowd that bounces and raises arms with excitement
    Environment.ts           sky / night dome, key + hemi + spots, volumetric beams, fog/mist, rain, PMREM env map
  game/
    MatchWorld.ts            the shared simulation: ball, goals, players, possession, tackles, collisions, out-of-play
    KickFactory.ts           stat/stamina/pressure-based error on top of the solvers (shared by AI and human)
    HumanController.ts       camera-relative control, hold-to-power, modifiers, skill combos, defending, set pieces
    Team.ts / Game.ts        team state; application root and mode switching
  modes/
    BaseMode.ts              world + brains + replay + HUD/audio wiring + shot telemetry
    MatchMode.ts             referee: kick-offs, throw-ins, corners, goal kicks, fouls & cards, penalties,
                             offside, halves, added time, extra time, shoot-outs, stats
    Tournament.ts / ChampionshipMode.ts   16 teams, 4 groups, QF→SF→F, tables with cards
    PracticeMode.ts          slalom + skill gates, passing rondo, 1v1 vs defender + GK
    FreeShootingMode.ts      sandbox, corner targets, wall-pass team-mates, keeper toggle
    GoalkeeperMode.ts        attacker vs elite keeper with streaks and save rate
    FreekickMode.ts          distance/angle/wall/spin/wind with aim marker
    SceneModes.ts            menu attract-mode (live CPU match) and trophy celebration
  ui/                        HUD (scoreboard, radar, stamina/power, telemetry, legend), menus, pause/tactics,
                             championship hub, summaries
```

## Key physics constants (`config/constants.ts`)

| Quantity | Value |
| --- | --- |
| Tick | 120 Hz, ball sub-stepped ×2 (240 Hz) |
| Ball | r = 0.11 m, m = 0.43 kg, shell inertia I = ⅔mr² |
| Drag | Cd 0.47 → 0.21 across the 9–16 m/s drag crisis, + spin drag |
| Magnus | F = C_M (ω × v), C_M = ½ρA r·k so that C_L = min(S, 0.34), S = rω/v |
| Knuckle | ω < 4 rad/s and v > 16 m/s → unsteady lateral forces ~1.15 N (not predictable by the GK) |
| Spin decay | 0.055 /s in air; vertical-axis spin killed on turf |
| Turf (dry / wet / heavy) | e 0.64 / 0.56 / 0.40, μ 0.55 / 0.24 / 0.72, rolling 0.62 / 0.40 / 1.35 m/s² |
| Goal | 9.6 m × 3.2 m × 2.5 m deep (oversized arcade goal) |
| Posts | capsule r 0.06 m, e 0.70, friction 0.22 |
| Net | k 380 N/m, c 5.2 N·s/m, max stretch 1.35 m |

Difficulty tiers (Amateur → Legendary) scale decision interval (0.55 → 0.13 s), decision noise, skill-move
rate, pressing, pass/shot error, tackle timing, keeper reaction (0.34 → 0.12 s), reach and read error.

## Controls

Keyboard: WASD move · Shift sprint · Space jockey/shield · X (hold) DEFEND: auto-press + tackle · J pass/switch · K shoot/tackle (hold for power) ·
L through ball/slide · I lob/cross · E finesse (or teammate contain when defending) · F trivela · I+K chip ·
Q + direction skill moves (Q+↑↑ double step-over, Q+J elastico, Q+L heel flick, Q+I rainbow, Q+K or K→J fake
shot) · C camera · V replay (1/2/3 = 0.25/0.5/1×, drag to orbit) · H legend · Esc pause · R reset (training) · M mute.

Gamepad (Standard Mapping): left stick move, RT sprint, LT jockey, R3 (hold) DEFEND, A pass, B shoot, Y through, X lob, RB finesse,
L3 trivela, right-stick flick or LB + direction for skills, Back camera, Start pause, D-pad ↑ replay, ↓ reset.
