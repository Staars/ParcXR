import "./level.css";
import moduleUrl from "./level.wasm?url";
import * as T from "three";
import type { AssetSource } from "./cutscenes";
import { loadLevel, type Level, type Place, type Press, type Snapshot, type Vec } from "./level-sim";
import { makeLevelView } from "./level-view";

type LevelAudio = {
  cue(id: string, caught?: boolean): void;
  silence(): void;
  score: { begin(): void; hold(on: boolean): void; end(): void; mute(on: boolean): void };
};
const moves = {
  ArrowUp: [1, 0, 0], KeyW: [1, 0, 0], ArrowDown: [-1, 0, 0], KeyS: [-1, 0, 0],
  KeyA: [0, -1, 0], KeyD: [0, 1, 0], ArrowLeft: [0, 0, 1], ArrowRight: [0, 0, -1],
} as const;
const lamp = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h8l2 4-2 9H8L6 10zM9 19h6v2H9zM10 6V4a2 2 0 0 1 4 0v2"/><path class="flame" d="M12 9c2 2 2.4 3.2 2.4 4.6A2.4 2.4 0 0 1 12 16a2.4 2.4 0 0 1-2.4-2.4C9.600 12.200 10 11 12 9z"/></svg>';

export function createLevel(
  renderer: T.WebGLRenderer,
  asset: AssetSource,
  audio: LevelAudio,
  finish: () => void,
) {
  const dialog = document.createElement("dialog");
  dialog.id = "level";
  dialog.setAttribute("aria-label", "Level 1, Lantern Shelf");
  dialog.innerHTML = `
    <div class="field" tabindex="0" autofocus></div>
    <div class="level-hud">
      <div class="chip"><span class="lights" role="img">${lamp.repeat(5)}</span></div>
      <div class="chip"><span class="wave"></span></div>
      <div class="chip"><span class="ammo"><span class="discs" aria-hidden="true">${"<i></i>".repeat(10)}</span><output></output></span></div>
      <div class="level-buttons">
        <button type="button" class="walls" aria-pressed="false" title="Show the rooms or the open ocean">Walls</button>
        <button type="button" class="mute" aria-pressed="false">Mute</button>
        <button type="button" class="leave">Leave level</button>
      </div>
    </div>
    <div class="level-alert" role="status" hidden></div>
    <div class="level-keys">Arrows or WASD to walk · Click to swim · Double-click to bite · Right-click to shoot · R to reload · Space to pause</div>
    <div class="level-panel">
      <h3></h3><p></p>
      <div class="level-row">
        <div class="dens" role="group" aria-label="Eel den"><span>Eel den</span>
          <button type="button">Hallway</button><button type="button">Doorway</button><button type="button">Window</button>
        </div>
        <button type="button" class="go"></button>
      </div>
    </div>`;
  document.body.append(dialog);
  const get = <E extends HTMLElement>(selector: string) => dialog.querySelector<E>(selector)!;
  const field = get(".field"), panel = get(".level-panel"), go = get<HTMLButtonElement>(".go");
  const walls = get<HTMLButtonElement>(".walls"), mute = get<HTMLButtonElement>(".mute");
  const alert = get(".level-alert");
  const lamps = [...dialog.querySelectorAll(".lights svg")], pips = [...dialog.querySelectorAll(".discs i")];
  const denButtons = [...dialog.querySelectorAll<HTMLButtonElement>(".dens button")];
  let level: Level | undefined;
  let view: ReturnType<typeof makeLevelView> | undefined;
  let state: Snapshot | undefined;
  let place: Place | undefined;
  let time = 0, head: Vec = [0, 1.65, 0], heading = 0;
  let dissolved = false, muted = false, resting = false;
  const keys = new Set<string>();
  const pointer = new T.Vector2();
  const raycaster = new T.Raycaster();
  // Presses keep the ray they were made with, so quick clicks between frames are never lost.
  const presses: { ray: Vec; press: Press }[] = [];

  function ray(): Vec {
    raycaster.setFromCamera(pointer, view!.camera);
    return raycaster.ray.direction.toArray() as Vec;
  }
  function aim(e: PointerEvent) {
    const box = field.getBoundingClientRect();
    pointer.set((2 * (e.clientX - box.left)) / box.width - 1, 1 - (2 * (e.clientY - box.top)) / box.height);
  }
  function text(node: HTMLElement, value: string) {
    if (node.textContent !== value) node.textContent = value;
  }
  function advance() {
    if (!level || !state) return;
    if (state.paused) level.pause(false);
    else if (state.phase === "wave") level.pause(true);
    else {
      if (state.phase === "won" || state.phase === "lost") view!.clear();
      level.start();
    }
    presses.length = 0;
    field.focus();
  }
  function hold() {
    if (level && state?.phase === "wave") level.pause(true);
  }
  field.onpointermove = aim;
  field.onpointerdown = (e) => {
    if (!view || !state || state.paused || (e.button !== 0 && e.button !== 2)) return;
    aim(e);
    field.focus();
    presses.push({ ray: ray(), press: e.button === 0 ? { command: true } : { fire: true } });
  };
  dialog.oncontextmenu = (e) => e.preventDefault();
  dialog.onkeydown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code in moves) keys.add(e.code);
    else if (e.repeat) return;
    else if (e.code === "Space" && !(e.target instanceof HTMLButtonElement)) advance();
    else if (e.code === "KeyR" && view && !state?.paused) presses.push({ ray: ray(), press: { squeeze: true } });
    else return;
    e.preventDefault();
  };
  dialog.onkeyup = (e) => keys.delete(e.code);
  // Escape pauses a running wave first and leaves the level otherwise.
  dialog.oncancel = (e) => {
    if (state?.phase !== "wave" || state.paused) return;
    e.preventDefault();
    hold();
  };
  dialog.onclose = () => {
    level?.reset();
    view?.clear();
    state = undefined;
    resting = false;
    presses.length = 0;
    keys.clear();
    audio.score.end();
    finish();
  };
  window.addEventListener("blur", () => {
    keys.clear();
    hold();
  });
  document.addEventListener("visibilitychange", () => document.hidden && hold());
  get(".leave").onclick = () => dialog.close();
  go.onclick = advance;
  walls.onclick = () => {
    dissolved = !dissolved;
    walls.setAttribute("aria-pressed", String(dissolved));
    walls.textContent = dissolved ? "Open ocean" : "Walls";
    field.focus();
  };
  function silence(on: boolean) {
    muted = on;
    audio.score.mute(on);
    mute.textContent = on ? "Unmute" : "Mute";
    mute.setAttribute("aria-pressed", String(on));
  }
  mute.onclick = () => {
    silence(!muted);
    field.focus();
  };
  denButtons.forEach((button, i) => (button.onclick = () => {
    level?.moveEel(i);
    field.focus();
  }));

  // Points to an entrance that is about to open, unless the player already sees it.
  function announce(s: Snapshot) {
    let words = "";
    if (s.phase === "wave" && !s.paused && place) {
      const fresh = s.divers.find((d) => d.hp && d.progress < 0.2);
      const side = s.nextRoute >= 0 && s.nextSpawn < 2.5 ? s.nextRoute : (fresh?.route ?? -1);
      if (side >= 0) {
        const o = place.openings[place.entrances[side]];
        const dx = (o.a[0] + o.b[0]) / 2 - head[0], dz = (o.a[2] + o.b[2]) / 2 - head[2];
        const off = Math.atan2(Math.sin(Math.atan2(-dx, -dz) - heading), Math.cos(Math.atan2(-dx, -dz) - heading));
        const { corners } = place.rooms[o.room];
        const [xs, zs] = [corners.map((c) => c[0]), corners.map((c) => c[2])];
        const inside = head[0] >= Math.min(...xs) && head[0] <= Math.max(...xs) && head[2] >= Math.min(...zs) - 0.2 && head[2] <= Math.max(...zs) + 0.2;
        const name = o.kind === "window" ? "Divers at the window" : "Divers in the hallway";
        if (Math.abs(off) > 0.65) words = off > 0 ? "←  " + name : name + "  →";
        else if (!inside) words = name;
      }
    }
    alert.hidden = !words;
    if (words) text(alert, words);
  }

  function hud(s: Snapshot) {
    const lights = get(".lights");
    lamps.forEach((icon, i) => icon.classList.toggle("out", i >= s.lights));
    lights.setAttribute("aria-label", s.lights + " of " + s.maxLights + " lights");
    const active = s.divers.filter((d) => d.hp).length;
    text(get(".wave"), "Wave " + (s.wave + 1) + " / " + s.waves +
      (s.phase === "wave" ? "  ·  " + (s.waveSize - s.spawned + active) + " divers left" : ""));
    pips.forEach((pip, i) => pip.classList.toggle("spent", i >= s.pistol.count));
    text(get(".ammo output"), s.pistol.reload >= 0 ? "Reloading…" : s.pistol.count ? "" : "Press R");
    const editing = s.phase === "setup" || s.phase === "between";
    panel.hidden = s.phase === "wave" && !s.paused;
    dialog.classList.toggle("paused", s.paused);
    get(".level-keys").hidden = s.phase === "won" || s.phase === "lost";
    get(".dens").hidden = !editing;
    denButtons.forEach((b, i) => b.setAttribute("aria-pressed", String(i === s.eel.den)));
    const total = s.bites + s.eelCatches;
    const copy: Record<Snapshot["phase"], [string, string, string]> = {
      setup: ["Protect the lantern",
        "Divers come through the window and down the hallway. Walk between the rooms, send the shark and choose where the eel waits.",
        "Start wave 1"],
      between: ["Wave " + s.wave + " cleared",
        s.wave === 1 ? "Armored divers join from both sides. Three discs or a bite break their armor." : "Fast scooter divers join the last wave.",
        "Start wave " + (s.wave + 1)],
      wave: ["Paused", "Space resumes. Escape leaves the level.", "Resume"],
      won: ["Lantern Shelf is safe",
        total + " divers caught, " + s.eelCatches + " by the eel. " + s.lights + (s.lights === 1 ? " light" : " lights") + " left.", "Play again"],
      lost: ["The lantern went dark", "The divers took every light in wave " + (s.wave + 1) + ".", "Try again"],
    };
    const [title, body, action] = copy[s.phase];
    text(get("h3"), title + (s.phase === "won" ? "  " + "★".repeat(s.stars) + "☆".repeat(3 - s.stars) : ""));
    text(get(".level-panel p"), body);
    text(go, action);
    announce(s);
  }

  return {
    async open() {
      if (!level) {
        const response = await fetch(moduleUrl);
        if (!response.ok) throw Error("Cannot load the level");
        level = await loadLevel(await response.arrayBuffer());
        place = level.place();
        view = makeLevelView(renderer, level, asset);
        view.clear();
      }
      dialog.prepend(renderer.domElement);
      dialog.showModal();
      field.focus();
      silence(document.getElementById("mute")?.getAttribute("aria-pressed") === "true" || muted);
      audio.score.begin();
    },
    render(dt: number) {
      if (!dialog.open || !level || !view) return false;
      const { camera } = view;
      const canvas = renderer.domElement;
      const width = dialog.clientWidth, height = dialog.clientHeight, scale = renderer.getPixelRatio();
      if (canvas.width !== Math.floor(width * scale) || canvas.height !== Math.floor(height * scale))
        renderer.setSize(width, height, false);
      const aspect = width / height;
      if (camera.aspect !== aspect) {
        camera.aspect = aspect;
        // Keep the width of the view on narrow windows.
        const wide = 2 * T.MathUtils.radToDeg(Math.atan(Math.tan(T.MathUtils.degToRad(46)) / aspect));
        camera.fov = T.MathUtils.clamp(wide, 60, 92);
        camera.updateProjectionMatrix();
      }
      let forward = 0, strafe = 0, turn = 0;
      for (const code of keys) {
        const [f, s, t] = moves[code as keyof typeof moves];
        forward += f;
        strafe += s;
        turn += t;
      }
      ({ head, view: heading } = level.walk(dt, Math.sign(forward), Math.sign(strafe), Math.sign(turn)));
      camera.position.set(...head);
      camera.rotation.set(-0.13, heading, 0);
      camera.updateMatrixWorld();

      for (const { ray, press } of presses.splice(0)) {
        level.tick(0, head, ray, heading, press);
        level.tick(0, head, ray, heading);
      }
      level.tick(dt, head, ray(), heading);
      state = level.snapshot();
      if (state.paused !== resting) {
        resting = state.paused;
        audio.score.hold(resting);
        if (resting) audio.silence();
      }
      if (!state.paused) time += dt;
      for (const { type } of state.events) {
        if (type === "rush" || type === "strike") audio.cue("dash");
        if (type === "snap" || type === "armor") audio.cue("bite");
        if (type === "caught" || type === "eelCaught") audio.cue("bite", true);
      }
      view.draw(state, state.paused ? 0 : dt, time, dissolved);
      hud(state);
      return true;
    },
  };
}
