# Sharks vs Aliens asset viewer

From this directory use Node 22.12+ and run `npm ci`, then `npm run dev`. Open the printed local URL. `npm run build` type-checks and bundles the app and assets into dist for serving over HTTP.

**Intro** plays a 24-second 3D sequence where a WeCube creator vibe-codes an invasion, 3D-prints three divers and sends them into the ocean toward Atlantis. The intro uses the Music slider level. Use **Mute** to silence the film or **Skip intro** to go straight to the map. Closing the map resumes the previous view.

Use **Cutscenes** to open four independently playable 12-second scenes. Choose **Diver deployment** to watch the carrier release three divers or **Submarine launch** to follow two scouts out of the research station. In **Moray ambush**, the eel emerges from a dark hole in a rocky cleft, catches a fin and pulls the diver back inside. In **Electric eel strike**, the scout loses power, stops its propellers and sinks.

Pause or drag the timeline to inspect a frame. At the end, press **Replay** to watch the scene again. **Close** or Escape returns to the previous model or hunt. The scenes use excerpts from the intro score at the Music slider level. See the [Quest handoff](QUEST.md#virtual-screen) for the rendering interface.

Choose **Great white**, **Bull shark**, **Hammerhead**, **Saw shark**, **Thresher shark** or **Wobbegong**. Click or tap to swim, including during a turn. A pale ring shows the destination. Double-click or double-tap anywhere in the water to target the orange ring with a dash and bite. The shark returns to Swim afterward. Drag to orbit and scroll or pinch to zoom. Reset view recenters the animal and camera. Open ocean shows moving caustics and particles. Studio has a one-meter grid.

Select **Scuba diver**, **Armored diver** or **DPV diver** for a full-size preview. The armored diver carries a harpoon and wears low-profile protective plates. The DPV diver has the same equipment and steers a diver propulsion vehicle with one hand. Neither harpoon fires. Pause, scrub or replay the selected motion.

Select **Disc pistol** to inspect the purple toy. Drag to orbit, scroll or pinch to zoom, or use **Side**, **Rear** and **Top** for fixed views. **Reset view** restores the initial angle. The **Magazine** slider previews zero to ten rubber discs in the clear tube. The starting stack matches the seven visible discs in IMG_0453. Changing the slider only changes visibility. This inspection view is separate from the playable pistol in Chomp.

Select **Thresher shark** and choose **Whip** to preview the overhead tail strike. In **Chomp demo**, double-click or double-tap a diver to stun them for four seconds. Yellow sparks mark a stunned diver. Repeat the attack during the stun to bite.

Select **Wobbegong** and start **Chomp demo** to set an automatic ambush. Click or tap to move the resting shark along the seabed. When a diver passes above its jaws, the shark lunges, pulls the diver down and settles back into position. Armor absorbs the first attack.

**Chomp demo** starts a continuous hunt with the last selected shark. The initial side view spans eight shark lengths. The **Control** buttons switch between **Shark** and **Pistol** without resetting the hunt, camera or magazine. Drag to pan, scroll or pinch to zoom, and use Reset view to return to the original framing.

- One diver appears immediately and another joins every five seconds of play. The order repeats from scuba to armored to DPV. Uneaten divers turn at the edges and remain in play. Spawns pause at 20 swimmers and resume on a five-second tick once there is room.
- Scuba divers take one bite. Both equipped types take two. Two small bars above a swimmer show intact armor. The first hit flashes the bars and leaves one lit. Wounded divers leave a thin blood trail as they swim. Each wisp drifts and fades over seven seconds, even after a catch. DPV divers cover the same course in half the time of armored divers.
- In **Shark**, click to swim. Double-click or double-tap a diver to aim ahead of its motion. A bite only counts if the jaws meet a diver at contact. Only a finishing bite removes the swimmer, adds a catch and triggers a fading blood cloud with a scream. Empty-water attacks still work.
- In **Pistol**, click or tap to shoot a colored disc at that point. Each shot takes the bottom disc and the stack drops one slot. A brief colored ring marks where the disc crosses the swimmers' plane. Shots have no effect on divers, armor or the catch count.
- Press **Reload** to top up a partial or empty magazine. The pistol turns sideways, the lime lid swings back, and the missing discs drop through the opening. The lid closes before shooting resumes. Reload continues if you switch to Shark.
- Pause freezes the hunt, discs and reload. Replay starts a fresh hunt in the same control mode with ten discs. Exit demo or a model change returns to inspection.

Choose **Black Current** (175.5 seconds) or **Trench Run** (171.6 seconds). Selecting a score starts it from the beginning and stops the previous track. Press the active track to stop. Both scores use the same Music slider and loop switch. Looping starts enabled.

Use Effects to adjust the dash, bite and cry. Each effect button previews the full recording and has its own loop switch. Animation cues play once per event. An empty-water snap or armor hit plays at 16% of the impact gain. A catch starts the full bite and the diver's scream together and briefly lowers the music so the impact cuts through.

## Level 1: Lantern Shelf

Open **World Map**, keep waypoint 1 selected and press **Play**. You stand in a home of two rooms with the sea laid over it. The level needs a mouse and keyboard.

- Walk with the arrow keys or **W** and **S**. Left and right turn, **A** and **D** step sideways. The mouse aims without moving the view. Walls stop you and only the doorway connects the rooms.
- Divers come down the hallway and through the window and steal one of the lantern's five lights each. The entrance glows before they arrive, and a note names it when it is out of view. Survive three waves with at least one light to win. Five lights earn three stars and three lights earn two.
- Click to move the shark. Double-click a diver to bite. The shark swims through the doorway if it has to, so a distant diver takes longer. You can only target what you see.
- Right-click shoots a disc and **R** reloads. A disc halves a diver's speed for 1.5 seconds and three discs strip armor. Two bars above a diver show its armor and dots count the discs.
- Choose the eel's den before each wave. The green shell shows its reach. It strikes a passing diver at most once every seven seconds.
- **Space** starts a wave, pauses and resumes. **Escape** pauses, then leaves. Leaving the window pauses too.
- **Walls** dissolves the rooms into open ocean and leaves glowing outlines. This changes only the picture. **Mute** silences the level. The score follows the Music slider, and a track that already plays continues.

### Rooms

All positions are data in `../shared/course.hpp`, in meters with the floor at y = 0. The browser draws the rooms from the values the rules use.

| Part | Size | Position |
| --- | --- | --- |
| Hallway | 1.5 × 3.0 m | x −0.75 to 0.75, z 0.12 to 3.12 |
| Room | 4.0 × 3.0 m | x −1.25 to 2.75, z −3 to 0 |
| Doorway | 0.9 × 2.05 m | x ±0.45, through the wall between z 0 and 0.12 |
| Front entrance | 0.9 × 2.05 m | x ±0.45, z 3.12 |
| Window | 1.2 × 1.2 m | x 1.35 to 2.55, y 0.85 to 2.05, z −3 |
| Lantern | light at 1 m | x −0.55, z −1.9 |

Ceilings are 2.5 m high and the wall between the rooms is 0.12 m thick. Animals and divers are drawn at 0.25 of their model size. The pistol keeps its full size in the rules and is drawn smaller in the corner of the view.

### Code

| File | Task |
| --- | --- |
| `../shared/shell.cpp` | Rooms, openings, sight lines and walking |
| `../shared/pilot.cpp` | Shark paths through the rooms with space for its body |
| `../shared/lantern_shelf.cpp` | Waves, divers, eel and outcomes |
| `../shared/actors.cpp` | Shark and pistol mechanics, also used by the Quest sandbox |
| `bridge.cpp`, `level-sim.ts` | WebAssembly interface |
| `level.ts`, `level-view.ts` | Input and panels, models and effects |
| `house.ts`, `shelf.ts` | Rooms, and the reef around and inside them |
| `moray.ts`, `lantern.ts`, `particles.ts` | Eel, lantern, blood, bubbles and armor bars |

After changing a shared C++ file or `bridge.cpp`, install [WASI SDK 35](https://github.com/WebAssembly/wasi-sdk/releases/tag/wasi-sdk-35) in `~/.local/share/wasi-sdk-35.0` or set `WASI_SDK_PATH`, then run `npm run level` and commit `level.wasm`. `python3 tools/build-sharks.py --check` from the repository root reports a stale module. `node --experimental-strip-types check-level.mjs --balance` compares scripted players of different speeds. `tests/shark_level.cpp` checks walls, routes, sight lines, shark navigation, jaw contact and outcomes at four frame rates.

## Shared assets

The viewer serves `../../../assets/sharks` at the site root. The manifest maps model and audio IDs to relative filenames and animation names to cues in seconds from clip start. The demo uses Dash, Bite and Swim in order. The first Bite cue marks contact at 0.4 seconds. The scores map lists the music IDs and their display names. One HTML audio element streams the selected track on demand. Short effects are decoded in advance and scheduled on a shared Web Audio clock. A master compressor controls overlapping peaks. The manifest audio files are stereo 48 kHz, 16-bit PCM WAV. The film streams `atlantis.mp3` separately.

Run `npm run models` to regenerate all 15 GLBs. This overwrites the model files. Run `npm test` to check audio assets, relative hit and miss levels, clip loops, click projection, turns, retargeting and jaw contact. The swimming checks run at 30 and 90 simulation steps per second. The hunt checks cover spawn timing, variant rotation, armor, DPV speed, moving targets, misses, trail and cloud lifetimes, the swimmer cap and slot reuse. The pistol check loads the exported GLB to verify the acrylic material, stack clearance, independent disc colors and starting count. It also checks muzzle projection, stack movement, partial and full refills, hinge motion, input lockout and reset.

## Quest integration notes

GLB coordinates are right-handed, meters, +Y up, +X forward. Each shark and diver has one indexed opaque skinned primitive. Each vertex has at most two nonzero weights.

| Model | File | Triangles | Joints |
| --- | --- | ---: | ---: |
| Great white | shark.glb | 15,408 | 10 |
| Bull shark | bull.glb | 15,344 | 10 |
| Hammerhead | hammerhead.glb | 16,936 | 10 |
| Scuba diver | diver.glb | 14,740 | 14 |
| Armored diver | armored.glb | 17,510 | 14 |
| DPV diver | dpv.glb | 20,714 | 15 |

The model `pistol.glb` uses +X forward and +Y up. The profile follows the supplied photos. Scale is estimated at approximately 17 cm long. The ten-disc capacity is a visual estimate. The full model has 25,636 triangles, opaque `Shell` and `Lid` meshes, one alpha-blended `Acrylic` cylinder and the `Discs` group. Render the tube after opaque surfaces with depth testing enabled and depth writes disabled. The viewer adds angle-dependent highlights. The GLB contains the entire stack. Show the first `Discs.extras.visibleCount` children for the starting load. `Disc01` through `Disc10` run from bottom to top, share geometry and each have an independent material for recoloring.

The held copy starts with all ten discs visible. The viewer launches a disc from the local point in `Shell.extras.muzzle`. The cap, finger tab and rear hinge tab form one rigid mesh. Rotate `Lid` around local +Z from zero to 1.94 radians to open the tube. The viewer drives these transforms at runtime. It scales distant discs for readability and reuses a pool of ten projectiles. The [Quest sandbox](../quest/README.md) uses both Touch controllers simultaneously.

Each shark has one embedded 2048 × 512 JPEG. Multiply sRGB-decoded base color by linear vertex color. All three divers use vertex color alone. For native playback sample the quaternion tracks, compose joint world transforms and apply the inverse bind matrices. Body leads the shark spine and Tail, with separate Jaw and pectoral joints. Each shark mesh node stores a local bitePoint in glTF extras. Apply the Body transform at contact to align the jaws with the target. The diver's Chest joint drives the hood, arms and alternating leg kicks with articulated ankles and blades. The DPV variant adds a Rotor joint for the shrouded propeller and uses a gentler steering kick.

Browser steering adds bank and spine lag over the GLB pose. The click ray meets a camera-facing plane with extra depth near the edges. This keeps the marker aligned with the pointer and gives the shark more room to turn. On Quest, the left Touch aim ray supplies the destination. The ocean shader, particles and light projection are viewer effects. The GLB stands alone without them. In Chomp mode the swimmers and target points share the z = 0 plane. Each diver has an independent skeleton and animation mixer, sharing geometry and material with others of the same type. The armor bars share one draw call. Two reusable particle emitters handle the blood clouds.

Wounded divers share one draw call and a fixed ring buffer. The viewer samples their paths 15 times per second of play. A vertex shader uses each sample's position and time to drift and disperse the wisps. Pausing freezes the trails. Replay and Exit demo clear them.

The native OpenXR sandbox uses the original seven GLBs listed above. Headset profiling remains pending. Verify stereo frame time, texture memory and overdraw on the target device before choosing a final effects budget.

## Tower defense previews

Select a model in the **Tower defense** group. The moray eel can **Swim** and **Snap**, while the electric eel can **Swim** and **Shock**. Both submarine sizes have spinning propellers in **Cruise**. The underwater research station rotates its scanner in **Scan**. Pause and scrub to inspect each motion. The GLBs include the moving parts and animations. The viewer adds reflections to the cockpit and observation domes.

These are browser asset previews. The moray guards the lantern in Level 1. Encounters with the electric eel, submarines and station remain future work.

## World map

Open **World Map** to explore 30 fictional levels from Lantern Shelf to Atlantis. Choose any numbered waypoint or use the arrow buttons to inspect the route. On narrow screens, drag the chart to pan. Level 1 is playable. The other waypoints show the level order and names. The coastline comes from Natural Earth via world-atlas, with attribution in land.svg.
