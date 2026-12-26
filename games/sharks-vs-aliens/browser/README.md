# Sharks vs Aliens asset viewer

From this directory use Node 22.12+ and run `npm ci`, then `npm run dev`. Open the printed local URL. `npm run build` type-checks and bundles the app and assets into dist for serving over HTTP.

Choose **Great white**, **Bull shark** or **Hammerhead**. Click or tap to swim, including during a turn. A pale ring shows the destination. Double-click or double-tap anywhere in the water to target the orange ring with a dash and bite. The shark returns to Swim afterward. Drag to orbit and scroll or pinch to zoom. Reset view recenters the animal and camera. Open ocean shows moving caustics and particles. Studio has a one-meter grid.

Select **Scuba diver**, **Armored diver** or **DPV diver** for a full-size preview. The armored diver carries a harpoon and wears low-profile protective plates. The DPV diver has the same equipment and steers a diver propulsion vehicle with one hand. Neither harpoon fires. Pause, scrub or replay the selected motion.

Select **Disc pistol** to inspect the purple toy. Drag to orbit, scroll or pinch to zoom, or use **Side**, **Rear** and **Top** for fixed views. **Reset view** restores the initial angle. The **Magazine** slider previews zero to ten rubber discs in the clear tube. The starting stack matches the seven visible discs in IMG_0453. Changing the slider only changes visibility. This inspection view is separate from the playable pistol in Chomp.

**Chomp demo** starts a continuous hunt with the last selected shark. The initial side view spans eight shark lengths. The **Control** buttons switch between **Shark** and **Pistol** without resetting the hunt, camera or magazine. Drag to pan, scroll or pinch to zoom, and use Reset view to return to the original framing.

- One diver appears immediately and another joins every five seconds of play. The order repeats from scuba to armored to DPV. Uneaten divers turn at the edges and remain in play. Spawns pause at 20 swimmers and resume on a five-second tick once there is room.
- Scuba divers take one bite. Both equipped types take two. Two small bars above a swimmer show intact armor. The first hit flashes the bars and leaves one lit. Wounded divers leave a thin blood trail as they swim. Each wisp drifts and fades over seven seconds, even after a catch. DPV divers cover the same course in half the time of armored divers.
- In **Shark**, click to swim. Double-click or double-tap a diver to aim ahead of its motion. A bite only counts if the jaws meet a diver at contact. Only a finishing bite removes the swimmer, adds a catch and triggers a fading blood cloud with a scream. Empty-water attacks still work.
- In **Pistol**, click or tap to shoot a colored disc at that point. Each shot takes the bottom disc and the stack drops one slot. A brief colored ring marks where the disc crosses the swimmers' plane. Shots have no effect on divers, armor or the catch count.
- Press **Reload** to top up a partial or empty magazine. The pistol turns sideways, the lime lid swings back, and the missing discs drop through the opening. The lid closes before shooting resumes. Reload continues if you switch to Shark.
- Pause freezes the hunt, discs and reload. Replay starts a fresh hunt in the same control mode with ten discs. Exit demo or a model change returns to inspection.

Choose **Black Current** (175.5 seconds) or **Trench Run** (171.6 seconds). Selecting a score starts it from the beginning and stops the previous track. Press the active track to stop. Both scores use the same Music slider and loop switch. Looping starts enabled.

Use Effects to adjust the dash, bite and cry. Each effect button previews the full recording and has its own loop switch. Animation cues play once per event. An empty-water snap or armor hit plays at 16% of the impact gain. A catch starts the full bite and the diver's scream together and briefly lowers the music so the impact cuts through.

## Shared assets

The viewer serves `../../../assets/sharks` at the site root. The manifest maps model and audio IDs to relative filenames and animation names to cues in seconds from clip start. The demo uses Dash, Bite and Swim in order. The first Bite cue marks contact at 0.4 seconds. The scores map lists the music IDs and their display names. One HTML audio element streams the selected track on demand. Short effects are decoded in advance and scheduled on a shared Web Audio clock. A master compressor controls overlapping peaks. The audio files are stereo 48 kHz, 16-bit PCM WAV.

Run `npm run models` to regenerate all seven GLBs. This overwrites the model files. Run `npm test` to check audio assets, relative hit and miss levels, clip loops, click projection, turns, retargeting and jaw contact. The swimming checks run at 30 and 90 simulation steps per second. The hunt checks cover spawn timing, variant rotation, armor, DPV speed, moving targets, misses, trail and cloud lifetimes, the swimmer cap and slot reuse. The pistol check loads the exported GLB to verify the acrylic material, stack clearance, independent disc colors and starting count. It also checks muzzle projection, stack movement, partial and full refills, hinge motion, input lockout and reset.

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

The native OpenXR sandbox shares these models. Headset profiling remains pending. Verify stereo frame time, texture memory and overdraw on the target device before choosing a final effects budget.

## Future encounters

The planned small submarine has a compact silhouette, a visible cockpit and side thrusters. Only a hammerhead strike can damage it. Attack input, damage values and encounter rules remain open. A future gameplay mechanic will let the disc pistol slow DPV divers. The submarine and slowdown are still planned.
