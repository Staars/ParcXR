import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { setupAudio, type AudioManifest } from "./audio";
import { Hunt, isDiver } from "./hunt";
import { DiscPistol } from "./disc-pistol";
import { Steering } from "./steering";
import { environment } from "./room";

type Cue = { time: number; sound: string };
type Manifest = AudioManifest & {
  models: Record<string, string>;
  clips: Record<string, Cue[]>;
};
const el = (id: string) => document.getElementById(id)!;
const input = (id: string) => el(id) as HTMLInputElement;
const hint = el("hint");
const stage = el("stage");
const scene = new T.Scene();
const camera = new T.PerspectiveCamera(42, 1, 0.02, 500);
scene.add(camera);
const viewFactor = 2 * Math.tan(T.MathUtils.degToRad(camera.fov * 0.5));
let hunt: Hunt;
let playWidth = 0;
const hud = el("hunt");
const caught = el("caught");
const swimmers = el("swimmers");
const renderer = new T.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(1.6, devicePixelRatio));
stage.append(renderer.domElement);
const controls = new OrbitControls(camera, renderer.domElement);
controls.minDistance = 1;
controls.maxDistance = 24;
controls.enablePan = false;
function viewPistol(x: number, y: number, z: number) {
  controls.minDistance = 0.161;
  controls.maxDistance = 1.1;
  controls.target.set(0, -0.002, 0);
  const distance = Math.max(x < 0 ? 0.392 : 0.328, 0.305 / camera.aspect);
  camera.position.set(x, y, z).setLength(distance).add(controls.target);
  controls.update();
}
el("side").onclick = () => viewPistol(0, 0, 1);
el("rear").onclick = () => viewPistol(-1, 0.24, 0.23);
el("top").onclick = () => viewPistol(0, 1, 0.001);
function reset() {
  controls.target.set(0, 0, 0);
  const game = hunt?.running ?? false;
  controls.enableRotate = !game;
  controls.enablePan = game;
  controls.mouseButtons.LEFT = game ? T.MOUSE.PAN : T.MOUSE.ROTATE;
  controls.touches.ONE = game ? T.TOUCH.PAN : T.TOUCH.ROTATE;
  if (game) {
    hunt.fit(playWidth / camera.aspect);
    const distance = playWidth / (viewFactor * camera.aspect);
    controls.minDistance = distance * 0.32;
    controls.maxDistance = distance * 1.35;
    controls.maxTargetRadius = playWidth * 0.47;
    camera.position.set(0, 0, distance);
    controls.update();
    return;
  }
  controls.minDistance = 1;
  controls.maxDistance = 24;
  const id = (el("model") as HTMLSelectElement).value;
  if (id === "pistol") return viewPistol(0.28, 0.1, 1);
  const scale = id === "bull" ? 0.67 : id === "hammerhead" ? 0.9 : 1;
  const distance = isDiver(id)
    ? id === "diver"
      ? Math.max(1.91, 3.01 / camera.aspect)
      : Math.max(2.38, 4.95 / camera.aspect)
    : scale * Math.max(3.58, 6.4 / camera.aspect);
  if (id === "diver") controls.target.set(-0.39, 0, 0);
  if (id === "armored") controls.target.set(-0.12, 0, 0);
  camera.position
    .set(
      id === "hammerhead"
        ? 0.75
        : id === "diver"
          ? 0.92
          : id === "dpv"
            ? -0.23
            : id === "armored"
              ? 0.32
              : 0.41,
      id === "hammerhead" ? 0.29 : isDiver(id) ? 0.19 : 0.066,
      1,
    )
    .setLength(distance)
    .add(controls.target);
  controls.update();
}
new ResizeObserver(() => {
  camera.aspect = stage.clientWidth / stage.clientHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(stage.clientWidth, stage.clientHeight, false);
  reset();
}).observe(stage);
el("reset").onclick = reset;
const room = environment(scene);
const background = el("scene") as HTMLSelectElement;
background.onchange = () => room.setOcean(background.value === "ocean");
function progress(slider: HTMLInputElement) {
  slider.style.setProperty(
    "--progress",
    String((100 * Number(slider.value)) / Number(slider.max)) + "%",
  );
}
async function init() {
  const response = await fetch("./manifest.json");
  if (!response.ok) throw Error("Missing manifest.json");
  const manifest: Manifest = await response.json();
  const audioReady = setupAudio(manifest, progress);
  const loader = new GLTFLoader();
  const model = el("model") as HTMLSelectElement;
  const contact = manifest.clips.Bite[0].time;
  const assets = await Promise.all(
    Object.entries(manifest.models).map(async ([id, path]) => {
      const { scene: root, animations } = await loader.loadAsync("./" + path);
      const mixer = new T.AnimationMixer(root);
      const actions = new Map(
        animations.map((clip) => [clip.name, mixer.clipAction(clip)]),
      );
      const required =
        id === "pistol"
          ? []
          : isDiver(id)
            ? ["Swim"]
            : Object.keys(manifest.clips);
      for (const name of required) {
        if (!actions.has(name)) throw Error("Missing " + name + " on " + id);
      }
      room.illuminate(root);
      scene.add(root);
      const steering = actions.has("Bite")
        ? new Steering(root, scene)
        : undefined;
      const bitePoint = new T.Vector3();
      if (steering) {
        const mesh = root.getObjectByProperty("isSkinnedMesh", true)!;
        actions.get("Bite")!.play();
        mixer.setTime(contact);
        bitePoint
          .fromArray(mesh.userData.bitePoint)
          .applyQuaternion(root.getObjectByName("Body")!.quaternion);
        mixer.stopAllAction();
      }
      return { id, root, actions, mixer, steering, bitePoint };
    }),
  );
  function asset(id: string) {
    const found = assets.find((a) => a.id === id);
    if (!found) throw Error("Missing model " + id);
    return found;
  }
  const audio = await audioReady;
  function diverModel(id: string) {
    const diver = asset(id);
    return { root: diver.root, clip: diver.actions.get("Swim")!.getClip() };
  }
  hunt = new Hunt(scene, {
    diver: diverModel("diver"),
    armored: diverModel("armored"),
    dpv: diverModel("dpv"),
  });
  const cloudPixels = () => renderer.domElement.height / viewFactor;
  const magazine = asset("pistol").root.getObjectByName("Discs")!;
  const pistol = new DiscPistol(scene, camera, asset("pistol").root);
  const pointer = new T.Vector2();
  const reload = el("reload") as HTMLButtonElement;
  const ammo = el("ammo");
  function setMode(held: boolean) {
    pistol.model.visible = held;
    el("mag").hidden = !held;
    for (const [id, pressed] of [
      ["pistol-mode", held],
      ["shark-mode", !held],
    ] as const) {
      el(id).classList.toggle("active", pressed);
      el(id).setAttribute("aria-pressed", String(pressed));
    }
    previousTap = undefined;
    instructions();
    transport();
  }
  el("pistol-mode").onclick = () => setMode(true);
  el("shark-mode").onclick = () => setMode(false);
  reload.onclick = () => {
    if (playing && pistol.reload()) transport();
  };
  const discs = magazine.children;
  let discCount = magazine.userData.visibleCount;
  let active = asset(model.value),
    lastShark = "shark";
  const time = input("time");
  const play = el("play");
  const demo = el("demo");
  const buttons = new Map<string, HTMLButtonElement>();
  let current = "Swim",
    elapsed = 0,
    playing = true;
  let attack: { point: T.Vector3; runIn: number } | undefined;
  const ray = new T.Raycaster();
  const duration = () => active.actions.get(current)!.getClip().duration;
  function transport() {
    if (active.id === "pistol") {
      time.max = String(discs.length);
      time.value = String(discCount);
      progress(time);
      discs.forEach((disc, i) => (disc.visible = i < discCount));
      el("stamp").textContent = discCount + " / " + discs.length + " discs";
      return;
    }
    const title = playing ? "Pause" : "Play";
    if (play.title !== title) {
      play.title = title;
      play.setAttribute("aria-label", title);
      play
        .querySelector("path")!
        .setAttribute("d", playing ? "M8 5v14M16 5v14" : "M7 4 20 12 7 20z");
    }
    if (hunt.running) {
      if (pistol.model.visible) {
        const status = pistol.count + " / " + pistol.capacity;
        if (ammo.textContent !== status) ammo.textContent = status;
        reload.disabled =
          !playing || pistol.reloading || pistol.count === pistol.capacity;
        instructions();
      }
      time.max = "5";
      time.value = String(hunt.full ? 5 : 5 - hunt.remaining);
      progress(time);
      el("stamp").textContent = hunt.full
        ? "20 divers"
        : "Next diver in " + hunt.remaining.toFixed(1) + " s";
      const tally = String(hunt.caught);
      const count = String(hunt.count);
      if (caught.textContent !== tally) caught.textContent = tally;
      if (swimmers.textContent !== count) swimmers.textContent = count;
      return;
    }
    time.max = String(duration());
    time.value = String(elapsed);
    progress(time);
    el("stamp").textContent =
      elapsed.toFixed(2) + " / " + duration().toFixed(2) + " s";
  }
  function select(name: string, stopEffects = true) {
    if (stopEffects) audio.silence();
    current = name;
    elapsed = 0;
    active.steering?.unpose();
    active.mixer.stopAllAction();
    active.actions.get(name)!.reset().play();
    active.mixer.update(0);
    for (const [id, b] of buttons) b.classList.toggle("active", id === name);
    transport();
  }
  function instructions() {
    if (hunt.running) {
      if (pistol.model.visible) {
        const text = !playing
          ? "Paused"
          : pistol.reloading
            ? "Reloading…"
            : !pistol.count
              ? "Empty · Press Reload"
              : matchMedia("(pointer: coarse)").matches
                ? "Tap to shoot"
                : "Click to shoot   ·   Drag to pan";
        if (hint.textContent !== text) hint.textContent = text;
        return;
      }
      hint.textContent = !playing
        ? "Paused"
        : matchMedia("(pointer: coarse)").matches
          ? "Tap to swim · Double-tap to bite · Pinch to zoom"
          : "Click to swim   ·   Double-click to bite   ·   Drag to pan   ·   Scroll to zoom";
      return;
    }
    if (active.id === "armored" || active.id === "dpv") {
      hint.textContent =
        active.id === "dpv"
          ? "Light armor · Harpoon · 2 bites · 2× speed"
          : "Light armor · Harpoon · 2 bites";
      return;
    }
    if (matchMedia("(pointer: coarse)").matches) {
      hint.textContent =
        (active.steering ? "Tap to swim · Double-tap to bite · " : "") +
        "Drag to orbit · Pinch to zoom";
      return;
    }
    hint.textContent =
      (active.steering
        ? "Click to swim   ·   Double-click to bite   ·   "
        : "") + "Drag to orbit   ·   Scroll to zoom";
  }
  function inspect(name = "Swim") {
    if (hunt.running) {
      hunt.stop();
      pistol.reset();
      pointer.set(0, 0);
      el("mag").hidden = true;
      el("modes").hidden = true;
      hud.hidden = true;
      reset();
    }
    attack = undefined;
    demo.textContent = "Chomp demo";
    active.steering?.reset();
    active.mixer.stopAllAction();
    active = asset(model.value);
    if (active.steering) lastShark = active.id;
    for (const a of assets) a.root.visible = a === active;
    active.steering?.reset();
    const inspectingPistol = active.id === "pistol";
    playing = !inspectingPistol;
    el("magazine").hidden = !inspectingPistol;
    el("views").hidden = !inspectingPistol;
    el("clips").hidden = inspectingPistol;
    el("mode").textContent = inspectingPistol ? "View" : "Motion";
    time.disabled = false;
    time.step = inspectingPistol ? "1" : ".001";
    time.setAttribute(
      "aria-label",
      inspectingPistol ? "Discs in magazine" : "Animation time",
    );
    for (const [id, b] of buttons) b.disabled = !active.actions.has(id);
    instructions();
    if (inspectingPistol) {
      audio.silence();
      transport();
      return;
    }
    select(name);
  }
  for (const [name, cues] of Object.entries(manifest.clips)) {
    for (const cue of cues)
      if (!manifest.audio[cue.sound])
        throw Error("Missing sound: " + cue.sound);
    const b = document.createElement("button");
    b.textContent = name;
    b.onclick = () => inspect(name);
    buttons.set(name, b);
    el("clips").append(b);
  }
  model.onchange = () => {
    inspect();
    reset();
  };
  el("reset").onclick = () => {
    reset();
    if (hunt.running) return;
    if (attack) inspect();
    else active.steering?.reset();
  };
  inspect();
  function beginHunt() {
    const keepMode = pistol.model.visible;
    model.value = lastShark;
    inspect();
    const mesh = active.root.getObjectByProperty(
      "isSkinnedMesh",
      true,
    ) as T.SkinnedMesh;
    mesh.geometry.computeBoundingBox();
    playWidth = 8 * mesh.geometry.boundingBox!.getSize(new T.Vector3()).x;
    hunt.start(playWidth, playWidth / camera.aspect);
    reset();
    hud.hidden = false;
    el("clips").hidden = true;
    el("modes").hidden = false;
    el("mode").textContent = "Control";
    time.disabled = true;
    time.setAttribute("aria-label", "Diver spawn progress");
    demo.textContent = "Exit demo";
    setMode(keepMode);
  }
  demo.onclick = () => (hunt.running ? inspect() : beginHunt());
  const canvas = renderer.domElement;
  let down: T.Vector2 | undefined;
  let touch = false;
  let previousTap: { position: T.Vector2; time: number } | undefined;
  function aimAt(e: MouseEvent) {
    const box = canvas.getBoundingClientRect();
    pointer.set(
      (2 * (e.clientX - box.left)) / box.width - 1,
      1 - (2 * (e.clientY - box.top)) / box.height,
    );
  }
  canvas.addEventListener("pointerdown", (e) => {
    if (pistol.model.visible && playing) aimAt(e);
    touch = e.pointerType === "touch";
    down =
      e.isPrimary && e.button === 0
        ? new T.Vector2(e.clientX, e.clientY)
        : undefined;
  });
  canvas.addEventListener("pointermove", (e) => {
    if (pistol.model.visible && playing) aimAt(e);
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5)
      down = undefined;
  });
  canvas.addEventListener("pointercancel", () => {
    down = undefined;
  });
  canvas.onclick = (event) => {
    if (!down || !active.steering) return;
    if (pistol.model.visible) {
      down = undefined;
      if (!playing) return;
      aimAt(event);
      ray.setFromCamera(pointer, camera);
      if (pistol.fire(ray.ray)) transport();
      return;
    }
    const doubleTap =
      touch &&
      previousTap &&
      event.timeStamp - previousTap.time < 330 &&
      down.distanceTo(previousTap.position) < 22;
    previousTap =
      touch && !doubleTap
        ? { position: down, time: event.timeStamp }
        : undefined;
    down = undefined;
    if (hunt.running && !playing) return;
    const rect = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(
      new T.Vector2(
        (2 * (event.clientX - rect.left)) / rect.width - 1,
        1 - (2 * (event.clientY - rect.top)) / rect.height,
      ),
      camera,
    );
    playing = true;
    const steering = active.steering;
    if (event.detail === 2 || doubleTap) {
      const runIn = active.actions.get("Dash")!.getClip().duration;
      const tolerance = T.MathUtils.clamp(
        ((touch ? 20 : 11) * camera.position.z * viewFactor) / rect.height,
        0.46,
        1.6,
      );
      const intercept = hunt.running
        ? hunt.aim(ray.ray, runIn + contact, tolerance)
        : undefined;
      const point = steering.engage(
        ray.ray,
        camera,
        active.bitePoint,
        runIn,
        contact,
        intercept,
      );
      if (!point) return;
      attack = { point, runIn };
      hint.textContent = "Closing in";
      select("Dash", !hunt.running);
    } else {
      attack = undefined;
      if (current !== "Swim") select("Swim", !hunt.running);
      instructions();
      steering.swimTo(ray.ray, camera, hunt.running);
    }
  };
  play.onclick = () => {
    playing = !playing;
    if (!playing) audio.silence();
    if (hunt.running) instructions();
    transport();
  };
  el("restart").onclick = () => {
    if (hunt.running) beginHunt();
    else if (attack) {
      playing = true;
      hint.textContent = "Closing in";
      select("Dash");
    } else inspect(current);
  };
  time.oninput = () => {
    if (hunt.running) return;
    if (active.id === "pistol") {
      discCount = Number(time.value);
      transport();
      return;
    }
    audio.silence();
    playing = false;
    elapsed = Number(time.value);
    transport();
  };
  function pose() {
    const { steering, mixer, actions } = active;
    steering?.unpose();
    const action = actions.get(current)!;
    action.time = Math.min(elapsed, duration() - 0.00001);
    mixer.update(0);
    if (attack) {
      const t = elapsed + (current === "Dash" ? 0 : attack.runIn);
      steering!.strike(t, camera);
    }
    steering?.pose();
  }
  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = T.MathUtils.clamp((now - last) / 1000, 0, 0.1);
    last = now;
    room.update(playing || !hunt.running ? dt : 0, camera);
    if (playing) {
      if (hunt.running) {
        hunt.advance(dt, cloudPixels());
        pistol.advance(dt, pointer);
      }
      if (!attack) active.steering?.advance(dt, camera);
      const previous = elapsed;
      elapsed += dt * (active.steering?.tempo ?? 1);
      for (const cue of manifest.clips[current]) {
        if (previous <= cue.time && elapsed > cue.time) {
          const result =
            hunt.running &&
            !!attack &&
            current === "Bite" &&
            cue.time === contact &&
            hunt.bite(attack.point, cloudPixels());
          audio.cue(cue.sound, result === "caught");
          if (result === "caught") hint.textContent = "Caught!";
          if (result === "armor")
            hint.textContent = "Armor broken · One bite left";
        }
      }
      if (elapsed >= duration()) {
        if (attack && current === "Dash") {
          select("Bite", false);
          hint.textContent = "Bite";
        } else if (attack) {
          attack = undefined;
          active.steering!.reset(false);
          instructions();
          select("Swim", false);
        } else elapsed = 0;
      }
      transport();
    }
    if (active.id !== "pistol") pose();
    renderer.render(scene, camera);
  });
}
init().catch((error) => {
  hint.textContent = error.message;
});
