# QuestXHR · Sharks vs Aliens / Fadenwache / Marien-Cross

Launch all three browser games from the repository root with Node 22.12+ and npm installed.

```sh
npm ci --prefix games/sharks-vs-aliens/browser
npm start --prefix games/sharks-vs-aliens/browser
```

Open the printed URL and select **Sharks vs Aliens**, then **Chomp demo** to start the hunt.
See the [controls](games/sharks-vs-aliens/browser/README.md) and [Quest sandbox guide](games/sharks-vs-aliens/quest/README.md).
Fadenwache and Marien-Cross also run directly from their standalone HTML files.

| Game | Browser | Quest 3 | Gradle flavor |
| --- | --- | --- | --- |
| Sharks vs Aliens | [Browser simulator](games/sharks-vs-aliens/browser/) | [Native passthrough sandbox](games/sharks-vs-aliens/quest/) | `sharksVsAliens` |
| Marien-Cross | [mariencross-spiel.html](games/mariencross/browser/mariencross-spiel.html) | [Native game and course](games/mariencross/quest/) | `marienCross` |
| Fadenwache | [Fadenwache.html](games/fadenwache/browser/Fadenwache.html) | [Native game and models](games/fadenwache/quest/) | `fadenwache` |

Fadenwache keeps the C++ simulation used by both versions in
[`shared/`](games/fadenwache/shared/). All three Quest apps use the same Android
project, game interface in `native/game/`, OpenXR code in `native/xr/` and
Vulkan shaders in `shaders/`.

## Sharks vs Aliens on Quest 3

Launch **Sharks vs Aliens** with Touch controllers and a tracked floor. The
great white, bull shark and hammerhead swim around you in passthrough. Press
**Y** to cycle between them. Point the left controller and click its index
trigger once to swim there or twice to attack a diver. The left controller
and its aim ray stay invisible. Fire the purple pistol with the right index
trigger and squeeze the right grip to reload.

A random diver joins every five seconds until 20 are swimming. Scuba divers
take one bite. Armored and DPV divers take two, or three disc hits and one
bite. Only sharks can finish a catch. See the [sandbox guide](games/sharks-vs-aliens/quest/README.md)
for targeting, animation, build and headset checks.

## Play Fadenwache in a browser

Open [Fadenwache.html](games/fadenwache/browser/Fadenwache.html) directly in a browser with WebGL 2
and WebAssembly. It works offline without a server or installation. The
first-person playtest uses a 5.2 × 13.45 metre gothic hall. Three lanes of
spiders cross the floor and converge on your lantern. A flash at a doorway
signals the next attack. Defend all 30 rooms against 20 spiders each.
Later levels bring faster groups, more runners and more weavers. Every fifth
room has a rush pattern.

- Use 1–6 or the toolbar to select a tool, then click or tap the floor. Set
  the lantern and three entrances before level one. You can move the pulse
  towers and foam trap for free between rooms.
- Press Space to start or pause. Match the arrow above each spider. Cyan (‹)
  needs the left mouse button and gold (›) needs the right. Hold one button
  at a time. A mismatched shot leaves the spider alive and earns no coins.
  On touchscreens, tap **Left · Cyan** or **Right · Gold**, then tap a spider.
  A second finger controls the other pistol independently. Towers can hit
  either color, and both pistols can clear a web from a tower.
- **Dodge the red jumper.** It locks onto your current lane and glows red
  for three seconds before it leaps. Switch lanes with A / D or the side
  arrows. The warning turns green once you are clear. Stay out of the marked
  lane until it lands. Neither pistol nor towers can stop it. A hit ends the
  attempt immediately, even if all five lights are still burning.
- In combat, A and D or the on-screen arrows switch lanes. W and S move
  forward and back. Use the arrow keys or Shift-drag to look around. On
  touchscreens, drag before choosing a tool during setup. Press R to recenter.
- H opens help. M toggles all audio and N toggles the original dance score,
  *The Thirteenth Step*. Sound begins after the first interaction. The speed
  control cycles through 1×, 2× and 4× without changing the music tempo.
  Jump attacks always run at 1×, then your selected speed resumes.

Each room includes one jumper among the 20 spiders. From level 11 there
are two. A successful dodge counts as one spider cleared and earns one coin.

Reach the end of a room with at least one of the lantern’s five lights to
bank one coin per defeated spider and three coins per surviving light.
The lights refill for each room. The camera glides through the center door
and the next level starts after five seconds. Press Space to skip the journey
or to start early. Choosing a tool, opening the shop with T, or selecting
**Stay to build** stops the countdown. Reduced motion skips the camera move.

Buy up to four additional towers in the shop. The first costs 30 coins.
Select **Buy**, then place the tower on a valid spot near a path to pay.
Use **Boost** for two ranks of faster fire per tower. Retrying a failed
room keeps earlier earnings and purchases. The browser saves placements
and level checkpoints locally when storage is available. Reset clears them.
When importing a 100-spider checkpoint, the game keeps the level, room layout
and lost lights. It recalculates rewards for 20 spiders per room, then buys
back towers first and upgrades second as far as the new balance permits.

The HTML embeds WebAssembly built from the same C++ simulation as the Quest
version. Floor placement and shots use rays from the browser camera. To
refresh the module after changing the simulation or
[`browser/bridge.cpp`](games/fadenwache/browser/bridge.cpp), install a WASI SDK and
run `python3 tools/build-fadenwache.py /path/to/wasi-sdk`. Add `--check` to
compare the embedded module with a build from the same SDK version.
The Quest integration is in development
and still needs testing on a headset.

## Fadenwache on Quest 3

### Hand tracking

Turn on [hand tracking on the headset](https://developers.meta.com/vr/documentation/native/android/mobile-hand-tracking/),
set both controllers down and show your open hands. The native app uses the
Quest hand pointers and keeps Touch input available. Pinch the named finger
to the thumb of the same hand, then release between commands. The app opens
in the manor with three lanes and starting defenses. Hold **right middle**
before the first wave to switch from the manor to custom room setup.

| Fadenwache gesture | Action |
| --- | --- |
| Left index | Aim at the floor and pinch to place the lantern, entrance or selected defense |
| Left middle | Cycle towers, the purchase slot and foam |
| Left ring | Add entrances before level one, remove extras after three, or upgrade a selected tower on later levels |
| Right index | Start the level or retry after a loss or pause |
| During play, hold either index pinch | Fire cyan on the left or gold on the right, independently |
| Right middle | Pause or resume combat. During setup hold for 0.7 seconds to go back or reset |
| Hold left middle for 0.7 seconds | Start a new room while paused or at a result screen |
| Hold right ring for 2 seconds | Quit from any screen, including floor tracking recovery. Release before the bar fills to cancel |

Keep both hands in view during combat. Losing either pointer pauses the game.
Show both open hands again and pinch right middle to resume. Dodge jumpers by
moving sideways as described below. No pinch is needed to dodge.

### Touch controllers

Press A to start in the manor or press B before the first wave to set up a
custom room in passthrough. For a custom room, point the left controller at
the floor and pull the trigger to place the lantern and first entrance.
Press Y before level one to add a second and third entrance. Place the middle
entrance second for three parallel lanes in a long room. Short and irregular
room layouts can use direct routes.

Use X to cycle through owned towers, a new tower if available, and foam.
The left trigger places the selected item. From level two, Y upgrades the
selected tower. A starts the level. Pull the left trigger for cyan spiders
and the right trigger for gold spiders. Both hands have independent sights
and can fire at separate targets. B pauses and resumes. Losing tracking on
either hand pauses combat until both controllers are tracked and you press B.
When a red jumper targets you, lean or step sideways within your clear play
area until the HUD reads **CLEAR**. The game checks for at least 30 cm of
tracked head movement across the line of attack at landing. The target stays
fixed while you move. Losing head tracking pauses play.
The game keeps the physical floor and camera anchored between levels. Use
the Quest system menu to leave the app or open Marien-Cross.

## Play Marien-Cross in a browser

Open [mariencross-spiel.html](games/mariencross/browser/mariencross-spiel.html)
directly. Choose the full lap or the west hairpin practice and set the tyre
pressure before starting. Hold ↑ to pedal, steer with A and D, brake with S,
and press W or Space to hop. Tap R repeatedly to run. P pauses or resumes.
On touchscreens, draw circles on the crank or course to pedal, tap to run
and press and hold to hop.

## Marien-Cross on Quest 3

QuestXHR includes a native Marien-Cross port for Meta Quest 3. Ride the 1.77 km cyclocross lap through the vineyard, east loop, west hairpins and north slope, or practise the timed west section. The course has four hurdles, grab posts, four riding surfaces, and three tyre pressures. Full-lap best times are stored on the headset.

### Hand tracking

Hold your hands like handlebars and lower the wrist on the side you want to
turn toward. Pinch right middle to start, pause or resume. Hold right index
to pedal, left index to brake or left middle to run. Pinch left ring to hop
during a ride or change tyres before a ride. Pinch left little finger to
change the course before a ride and right little finger to recenter.
Keep both hands in view. Tracking loss pauses the ride.

To **quit**, open your right hand, then pinch your right ring finger to
your thumb for 2 seconds. Release before the bar fills to cancel. In both
games you only need the right hand to quit. Cancelling once the bar appears
leaves an active ride or wave paused.

### Touch controls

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

Copy the entire repository, including the baked assets and Gradle wrapper.
The host tests and APK build use the included assets. Only rebaking or
checking the assets against the browser games requires Node.js.

Use JDK 17, Python 3 for shark assets and APK verification, and the Android SDK Command-Line Tools. Set `ANDROID_HOME` to the SDK location. With `sdkmanager` on `PATH`, install the pinned packages on the build machine. [Android SDK setup](https://developer.android.com/about/versions/17/setup-sdk) · [sdkmanager](https://developer.android.com/tools/sdkmanager)

```sh
sdkmanager --sdk_root="$ANDROID_HOME" --licenses
sdkmanager --sdk_root="$ANDROID_HOME" --install \
  "platforms;android-37.0" "build-tools;36.0.0" \
  "ndk;27.0.12077973" "cmake;3.22.1" "platform-tools"
```

In `android/local.properties`, set `glslc.dir` to the absolute directory containing the host's shader compiler in `$ANDROID_HOME/ndk/27.0.12077973/shader-tools/`. The NDK uses `darwin-x86_64` on macOS, `linux-x86_64` on Linux, and `windows-x86_64` on Windows. Use forward slashes in the property even on Windows. [AGP shader configuration](https://developer.android.com/build/releases/agp-9-0-0-release-notes)

The wrapper pins Gradle 9.3.1 and the project pins AGP 9.1.1 and the Khronos OpenXR Android loader 1.1.54. A fresh build fetches the Gradle distribution and Maven dependencies. All three APKs target ARM64 with minSdk 32 and targetSdk 34. [Gradle checksums](https://gradle.org/release-checksums/) · [AGP compatibility](https://developer.android.com/build/releases/agp-9-1-0-release-notes) · [OpenXR loader release](https://github.com/KhronosGroup/OpenXR-SDK-Source/releases/tag/release-1.1.54)

Build and verify from the QuestXHR folder. On Windows, use `android\gradlew.bat` and the SDK's `apkanalyzer.bat` and `apksigner.bat` executables.

```sh
./android/gradlew --project-dir android --no-daemon \
  :app:assembleSharksVsAliensDebug :app:assembleFadenwacheDebug :app:assembleMarienCrossDebug
sharks_apk=android/app/build/outputs/apk/sharksVsAliens/debug/app-sharksVsAliens-debug.apk
fadenwache_apk=android/app/build/outputs/apk/fadenwache/debug/app-fadenwache-debug.apk
mariencross_apk=android/app/build/outputs/apk/marienCross/debug/app-marienCross-debug.apk
apksigner="$ANDROID_HOME/build-tools/36.0.0/apksigner"
apkanalyzer="$ANDROID_HOME/cmdline-tools/latest/bin/apkanalyzer"
"$apksigner" verify --verbose "$sharks_apk"
python3 android/verify_apk.py "$sharks_apk" --game sharks --apkanalyzer "$apkanalyzer"
"$apksigner" verify --verbose "$fadenwache_apk"
"$apksigner" verify --verbose "$mariencross_apk"
python3 android/verify_apk.py "$fadenwache_apk" --game fadenwache --apkanalyzer "$apkanalyzer"
python3 android/verify_apk.py "$mariencross_apk" --game mariencross --apkanalyzer "$apkanalyzer"
```

## Quest verification

The commands below cover the two hand-tracking games. They require developer mode and authorized USB debugging. See the separate [Sharks vs Aliens headset checks](games/sharks-vs-aliens/quest/README.md#headset-checks). Marien-Cross uses the existing `org.questxhr.app` package so an in-place update with the same signing key retains the saved lap record. Fadenwache uses `org.questxhr.fadenwache`.

```sh
adb="$ANDROID_HOME/platform-tools/adb"
"$adb" devices -l
"$adb" install -r "$fadenwache_apk"
"$adb" install -r "$mariencross_apk"
"$adb" logcat -d -s QuestXHR AndroidRuntime
```

1. Open **Marien-Cross** from the app library. Check that the course and HUD appear on launch in both eyes and follow head motion. Recenter with the right stick click. Verify that the OpenXR session reaches `FOCUSED`.
2. Try the Touch controls, a hurdle hop or dismount, and a crash followed by recovery. Open the system menu or remove the headset during a ride. Verify that the lap clock stays paused until B resumes the race.
3. Finish the west practice and a full lap. Relaunch the app and confirm that the full-lap best time persists.
4. Open **Fadenwache** from the app library. Check that it opens directly in the manor. Verify floor alignment, all three routes, tower purchases, and tracking recovery. Try switching to custom room setup before starting a wave.
5. In each app, set down the controllers and open your right hand. Pinch your ring finger to your thumb, release halfway through the quit bar and verify the app stays open. Repeat for 2 seconds and verify that the app closes.
6. Record the headset OS version, refresh rate, frame times, and missed frames during a ride before tuning render performance.

All three debug APKs passed package verification. Quest hardware checks remain pending.

## Game and renderer

The three Gradle flavors share the NativeActivity, OpenXR session and input code, and Vulkan renderer. Each builds a native entry point for its game and packages its own offline assets with the SPIR-V shaders. Vulkan 1.1 multiview draws both eyes in one render pass into a two-layer OpenXR swapchain. The renderer uploads indexed geometry to device-local buffers at startup and keeps three frame slots with per-slot fences. Marien-Cross culls course chunks against both eyes and uses a fixed 180 Hz simulation step.

### Rebuild Quest assets from the browser games

Gradle and the host tests run `tools/bake-sharks.py` automatically for
Sharks vs Aliens. It reads the seven GLBs, manifest and short effects in
`assets/sharks/`. The generated pack stays in the build directory.

For Fadenwache and Marien-Cross, each exporter reads the HTML in its game's `browser/` folder and writes to
the adjacent `quest/assets/` folder. Run the corresponding command after
editing course geometry or models. Add `--check` to compare the generated
bytes with the checked-in assets without writing files. CI checks both.

```sh
node tools/bake-mariencross.mjs
node tools/bake-fadenwache.mjs
```

The Marien-Cross exporter samples the route every 0.5 m, preserves its surface
transitions and obstacles, and triangulates the terrain, track and scenery.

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

The shark tests load the real pack and exercise Touch commands, moving jaw contact, armor, spawning, firing, stack motion and reload. The cycling test rides the real course from start to finish, clears all four hurdles, checks the west practice finish and timing, and exercises pause, crash recovery, hops, and left and right post grabs. With a local `glslc`, check the shaders independently of Gradle.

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
