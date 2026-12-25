# QuestXHR · Marien-Cross

**Sharks vs Aliens** — [Quest 3 handoff and development plan](tools/sharks-viewer/QUEST.md) · [Browser simulator and controls](tools/sharks-viewer/README.md)

QuestXHR is a native Marien-Cross port for Meta Quest 3. Ride the 1.77 km cyclocross lap through the vineyard, east loop, west hairpins and north slope, or practise the timed west section. The course has four hurdles, grab posts, four riding surfaces, and three tyre pressures. Full-lap best times are stored on the headset.

## Touch controls

| Input | Action |
| --- | --- |
| B | Start, pause, or resume |
| Left thumbstick | Steer |
| Right trigger | Pedal |
| Left trigger | Brake |
| A | Bunny hop |
| Hold X | Dismount and run |
| Double-flick left stick into a turn | Grab a nearby marked post |
| Y before or after a race | Change tyre pressure |
| Left stick click before or after a race | Switch between the full lap and west section |
| Right stick click | Recenter the riding pose |

The headset provides independent head tracking. The riding rig stays level and advances along the 3D terrain. Focus loss and headset removal pause the race.

## Build on another machine

Copy the entire QuestXHR folder, including the baked course and Gradle wrapper. The host tests and APK build use the included assets. The original HTML and Node.js are needed only to rebake the course.

Use JDK 17, Python 3 for APK verification, and the Android SDK Command-Line Tools. Set `ANDROID_HOME` to the SDK location. With `sdkmanager` on `PATH`, install the pinned packages on the build machine. [Android SDK setup](https://developer.android.com/about/versions/17/setup-sdk) · [sdkmanager](https://developer.android.com/tools/sdkmanager)

```sh
sdkmanager --sdk_root="$ANDROID_HOME" --licenses
sdkmanager --sdk_root="$ANDROID_HOME" --install \
  "platforms;android-37.0" "build-tools;36.0.0" \
  "ndk;27.0.12077973" "cmake;3.22.1" "platform-tools"
```

In `android/local.properties`, set `glslc.dir` to the absolute directory containing the host's shader compiler in `$ANDROID_HOME/ndk/27.0.12077973/shader-tools/`. The NDK uses `darwin-x86_64` on macOS, `linux-x86_64` on Linux, and `windows-x86_64` on Windows. Use forward slashes in the property even on Windows. [AGP shader configuration](https://developer.android.com/build/releases/agp-9-0-0-release-notes)

The wrapper pins Gradle 9.3.1 and the project pins AGP 9.1.1 and the Khronos OpenXR Android loader 1.1.54. A fresh build fetches the Gradle distribution and Maven dependencies. The APK targets ARM64 with minSdk 32 and targetSdk 34. [Gradle checksums](https://gradle.org/release-checksums/) · [AGP compatibility](https://developer.android.com/build/releases/agp-9-1-0-release-notes) · [OpenXR loader release](https://github.com/KhronosGroup/OpenXR-SDK-Source/releases/tag/release-1.1.54)

Build and verify from the QuestXHR folder. On Windows, use `android\gradlew.bat` and the SDK's `apkanalyzer.bat` and `apksigner.bat` executables.

```sh
./android/gradlew --project-dir android --no-daemon :app:assembleDebug
apk=android/app/build/outputs/apk/debug/app-debug.apk
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --verbose "$apk"
python3 android/verify_apk.py "$apk" \
  --apkanalyzer "$ANDROID_HOME/cmdline-tools/latest/bin/apkanalyzer"
```

## Quest verification

With the test headset in developer mode and USB debugging authorized, install and launch the verified debug APK. The launcher entry is **QuestXHR · Marien-Cross**.

```sh
"$ANDROID_HOME/platform-tools/adb" devices -l
"$ANDROID_HOME/platform-tools/adb" install -r "$apk"
"$ANDROID_HOME/platform-tools/adb" shell am start -n org.questxhr.app/android.app.NativeActivity
"$ANDROID_HOME/platform-tools/adb" logcat -d -s QuestXHR AndroidRuntime
```

1. Check that the immersive app reaches OpenXR `FOCUSED`, shows the course and HUD in both eyes, and follows head motion. Recenter with the right stick click.
2. Try the Touch controls, a hurdle hop or dismount, and a crash followed by recovery. Open the system menu or remove the headset during a ride. Verify that the lap clock stays paused until B resumes the race.
3. Finish the west practice and a full lap. Relaunch the app and confirm that the full-lap best time persists.
4. Record the headset OS version, refresh rate, frame times, and missed frames during a ride before tuning render performance.

The host build, software Vulkan stereo draw, shader validation, and debug APK build and package verification passed. Quest hardware checks remain pending.

## Game and renderer

The Android NativeActivity owns OpenXR session setup, Touch actions, frame timing, and pose tracking. The C++20 game interface supplies the mesh, simulation, view rig, and HUD. The race uses a fixed 180 Hz simulation step. Vulkan 1.1 multiview draws both eyes in one render pass into a two-layer OpenXR swapchain. The renderer uploads indexed course geometry to device-local buffers at startup, culls chunks against both eyes, and keeps three frame slots with per-slot fences. Gradle compiles the shaders to SPIR-V and packages them with the course for offline play.

The geometry comes from the original Marien-Cross course generator. Rebake it with Node.js when the source geometry changes.

```sh
node tools/bake-mariencross.mjs ../mariencross/mariencross-spiel.html \
  android/app/src/main/assets/mariencross.mcx
```

The exporter samples the route every 0.5 m, preserves its surface transitions and obstacles, and triangulates its authored terrain, track, and scenery. Keep a copy of the exact source HTML alongside your project archive if you expect to rebake it.

| File | SHA-256 |
| --- | --- |
| `mariencross-spiel.html` | `2f0aa1a9646329cf7e5642680fb8962dc985995f749cf0bde1d8d691aa18bd72` |
| `mariencross.mcx` | `4c06351339a5e96a2cacebcbeb8112545a826862c0ddff7c2311501f1b689801` |

The first port includes the offline race and single local lap record. The original browser music and named top-ten table were outside this first port.

## Host verification

```sh
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --parallel
ctest --test-dir build --output-on-failure
```

The host test rides the real course from start to finish, clears all four hurdles, checks the west practice finish and timing, and exercises pause, crash recovery, hops, and left and right post grabs. With a local `glslc`, check the shaders independently of Gradle.

```sh
mkdir -p build/spirv
for shader in shaders/*.vert shaders/*.frag; do
  glslc --target-env=vulkan1.1 -O "$shader" -o "build/spirv/${shader##*/}.spv" || exit 1
done
```

## Credits

- The baked racing line is adapted from CX Marienberg by David | gravelmania, through the Marien-Cross web game. [Original route](https://www.strava.com/routes/3547344007598780032)
- DGM1 terrain elevations and DOP20-derived mapped detail © GeoBasis-DE/LGB. Data changed under Data licence Germany – attribution – version 2.0. [Terrain source](https://geobasis-bb.de/lgb/de/geodaten/3d-produkte/gelaendemodell/) · [Orthophoto source](https://geobasis-bb.de/lgb/de/geodaten/luftbilder/luftbilder-aktuell/) · [Licence](https://www.govdata.de/dl-de/by-2-0)
- Paths © OpenStreetMap contributors under the Open Database License. [Attribution and licence](https://www.openstreetmap.org/copyright)
- Gradle wrapper scripts and bootstrap JAR are Apache-2.0. The JAR matches the official 9.0.0/9.1.0 wrapper checksum and verifies the separately pinned 9.3.1 distribution. The OpenXR loader is fetched at build time under its upstream licensing. [Gradle checksums](https://gradle.org/release-checksums/) · [Khronos licence notices](https://github.com/KhronosGroup/OpenXR-SDK/blob/release-1.1.54/COPYING.adoc)

Before putting the baked mesh or an APK in a public release, confirm the route reuse terms and review the OSM terms for the data represented in the mesh. The source project records a public Strava embed as its route source. That record identifies the route and author, but gives no redistribution licence for the baked route. Choose the QuestXHR code licence separately if you intend to release the repository as open source. [Strava embed documentation](https://support.strava.com/en-us/articles/15402053-sharing-your-activities-and-routes-with-a-strava-embed) · [Strava terms](https://www.strava.com/legal/terms) · [OSM Produced Work guideline](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Produced_Work_-_Guideline)
