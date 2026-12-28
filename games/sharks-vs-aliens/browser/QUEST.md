# Sharks vs Aliens — Quest 3 handoff

An alien creator on wecube has vibe-coded and printed human-looking divers to invade the oceans. The player defends the sea with a shark companion and a toy disc pistol. Keep the creatures believable and the story playful.

## Run the prototype on a second computer

From the repository root with Node 22.12+ and npm installed, run

```sh
cd games/sharks-vs-aliens/browser
npm ci
npm test
npm run build
npm run dev
```

Open the printed URL in a desktop browser. Choose **Chomp demo**. Double-click a diver in Shark mode, switch to Pistol, fire several discs and reload. Switch back during reload. The hunt continues. Shots are visual only. See the [viewer guide](README.md) for all controls and asset conventions.

The GLBs, audio and manifest are in [assets/sharks](../../../assets/sharks). The pistol generator embeds the traced shapes. No Photos library or reference JPEGs are needed. The viewer simulates the two controls one at a time. The Android project builds three independent APKs.

## Native Quest sandbox

Follow the [native guide](../quest/README.md) for the standalone
`sharksVsAliens` flavor, Touch bindings, physical bite and disc rules,
local tests and headset checklist. The sandbox uses floor-relative
passthrough. Scanned room geometry, furniture occlusion, hand swapping
and persistent progress remain future work.

## Virtual screen

The four browser cutscenes use a fixed 16∶9 camera and an external clock. In a Three.js host, create `makeCutscenes(lookup)` from [cutscenes.ts](cutscenes.ts) once. Pass a model lookup that returns the loaded GLB root and its map of animation actions. The player clones its actors and shares their geometry.

Call `player.render(id, seconds, renderer, target)` once per frame with a 16∶9 `WebGLRenderTarget`. The IDs are `divers`, `launch`, `ambush` and `blackout`. Sample `target.texture` on an unlit quad in the stereo scene. Both eyes see the same movie. The render call restores the previous render target and XR setting. The host owns the render target, audio and playback controls. The 12-second clips start at either 0 seconds (launches) or 12 seconds (eel encounters) in `atlantis.mp3`.

The native OpenXR sandbox uses a separate renderer. A native port will need a corresponding texture pass or a video playback path. Profile the result on Quest before choosing texture resolution and frame rate.

## Later decisions

Target about 30 ocean missions playable in one real room. Explore additional scanned rooms and full VR later. Decide disc effects and ammunition colors after testing aiming. Slowing a DPV diver is a candidate. Harpoon behavior and the hammerhead-only submarine encounter are still open.
