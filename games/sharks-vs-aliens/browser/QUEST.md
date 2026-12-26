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

The GLBs, audio and manifest are in [assets/sharks](../../../assets/sharks). The pistol generator embeds the traced shapes. No Photos library or reference JPEGs are needed. The viewer simulates the two controls one at a time. The Android project builds Marien-Cross and Fadenwache.

## First session with Quest 3

1. Follow the [native Android build and device checks](../../../README.md) to verify the existing app on the headset. Check that adb sees the authorized device, stereo rendering works, and both controllers track. Record any runtime or build issues before extracting shared code.
2. Build Sharks vs Aliens as a separate APK with its own application ID and saves. Share the native C++ OpenXR session, Vulkan device and stereo rendering code. Keep the cycling course, HUD and cycling actions in the original app. Verify both apps still launch independently.
3. Start with one scanned room in passthrough. Request spatial access, load room geometry and provide a setup prompt if missing. Show one animated shark and one swimming diver at room scale. Check visibility against furniture and pause on tracking loss.
4. Bind the off-hand aim pose to the companion and the dominant-hand grip to the pistol, with left/right swap. Test simultaneous steering and firing, jaw contact, muzzle alignment, visible stack depletion and hinged reload. Decide physical button bindings on the headset.
5. Measure stereo frame times, memory, skinning cost and transparency on Quest 3. Start with one diver and increase the count. The browser's 20-diver cap is a test setting. Verify the original cycling app after any shared runtime changes.

## Later decisions

Target about 30 ocean missions playable in one real room. Explore additional scanned rooms and full VR later. Decide disc effects and ammunition colors after testing aiming. Slowing a DPV diver is a candidate. Harpoon behavior and the hammerhead-only submarine encounter are still open.
