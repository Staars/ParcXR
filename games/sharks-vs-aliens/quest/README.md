# Sharks vs Aliens on Quest 3

The sandbox launches directly into a continuous hunt in passthrough. It uses
the Quest stage floor and two Touch controllers. Stay in a clear play area.
The app does not scan walls or furniture, so virtual animals and objects
can pass through real surfaces. The hunt and catch count last for one session.

## Upload

From the repository root, run `./upload` to build and install the debug APK on
a connected Quest. For multiple devices, use `./upload SERIAL` with the serial
from `adb devices`. The script reads the SDK path from Android environment
variables or `android/local.properties`, then falls back to adb on PATH.

## Controls

| Touch input | Result |
| --- | --- |
| Left index trigger once | Swim toward the aim point captured on the first press. |
| Left index twice within 300 ms | Dash toward the diver under the second aim and bite. Empty water gives a practice snap. |
| Left Y | Cycle great white → bull shark → hammerhead → great white. |
| Right index trigger | Fire the bottom disc. Release between shots. |
| Right grip squeeze | Top up the magazine. Shooting resumes when the lime lid closes. |

A turquoise line shows the left swim command and a violet line follows the
disc trajectory from the muzzle. The pistol line hides during reload. The narrow upper
strip shows the selected shark, catch count and ammunition. For a single
click, aim up to 2.6 m along the controller ray, limited to a swimming height
of 0.52–2.35 m. The click waits out the double-click window. A double click
targets a diver at its actual depth. Switching sharks lets a previous order
finish. Both hands work independently during a dash or reload.

## The hunt

A random scuba, armored or DPV diver arrives immediately and then every five
seconds of active play. At 20 swimmers the next spawn waits for a vacant
slot and another five-second tick. DPV divers circle twice as fast as the
other two variants. Shots travel at 9 m/s, so lead a fast target.

| Diver | Starting HP | Disc hits | Shark bites |
| --- | ---: | --- | --- |
| Scuba | 1 | No HP loss | One finishes |
| Armored or DPV | 2 | Three hits on that diver reduce it to 1 HP | Two finish intact armor, one finishes at 1 HP |

The bars above an equipped diver show HP. Small marks track the first two
disc hits. Each disc stops on the first body it hits. Another disc can never
finish a swimmer. A wounded diver leaves a drifting seven-second trail.
The shark predicts the intercept through its 1.3-second dash and checks the
animated jaws 0.4 seconds into Bite. Only contact hurts a diver. A finishing
bite removes it, adds one catch and triggers a fading cloud, bite and cry.

The great white, bull and hammerhead resume independent swimming after a
command. The animals use 44% of the source dimensions to fit the room.
The pistol keeps its original size and ten independently colored discs.
Wakes fade behind the spinning projectiles. Small clumps of algae and three
clay pots stay anchored to the launch floor.

Opening the system menu or losing head, floor or passthrough tracking
suspends play. On recovery, release held triggers and squeeze before using
them again. Losing one controller disables its commands. The other hand
continues working. A change of stage origin starts a fresh hunt.

## Local build and verification

Follow the [repository setup](../../../README.md#build-on-another-machine)
for the pinned Android SDK, JDK and shader compiler. Run from the repository
root with Python 3 on PATH. The following commands do not access a headset.

```sh
cmake -S . -B build/sharks-host -DCMAKE_BUILD_TYPE=Release
cmake --build build/sharks-host --parallel
ctest --test-dir build/sharks-host --output-on-failure
./android/gradlew --project-dir android --no-daemon :app:assembleSharksVsAliensDebug
apk=android/app/build/outputs/apk/sharksVsAliens/debug/app-sharksVsAliens-debug.apk
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --verbose "$apk"
python3 android/verify_apk.py "$apk" --game sharks \
  --apkanalyzer "$ANDROID_HOME/cmdline-tools/latest/bin/apkanalyzer"
```

The package ID is `org.questxhr.sharks`. Gradle and CMake generate
`sharks.sva` using [the packer](../../../tools/bake-sharks.py) and the
[existing browser assets](../../../assets/sharks). The pack includes all
seven GLBs' geometry, skin weights, joint tracks, inverse binds, embedded
JPEGs, pistol parts, bite and muzzle metadata, and the dash, bite and cry
PCM samples. The browser scores stay out of the APK. Verification rebuilds
the pack and compares every byte with the APK.

The shared NativeActivity, OpenXR session, stage recovery, passthrough
underlay and multiview Vulkan renderer live in `native/xr/`. The sandbox
samples joint quaternions on the CPU and sends separate transform palettes
to the GPU for each swimmer. Both eyes use the same animation time. The
transparent tube and instanced wisps use depth testing with depth writes
disabled. AAudio mixes the short effects.

## Headset checks

Local tests cover simulation and draw data. The following still need a Quest.

1. Check both eyes for passthrough, stable floor props, skin textures and
   the three different silhouettes. Walk a short distance and check the
   sharks adjust their routes while the pots stay fixed.
2. Cycle with Y. Compare a single click, a moving diver double click and a
   miss. Check the turquoise line ends at the swim destination.
3. Check right grip alignment, barrel direction, muzzle position, clear
   tube, stack depletion, wakes, and partial and empty reloads while steering.
4. Verify three impacts on each equipped variant leave one bar. Check the
   moving jaw, catch cloud, sound timing and single catch increment.
5. Check menu pause, tracking recovery, held-trigger suppression and stage
   recentering. Measure stereo frame times and memory at one and 20 divers.
