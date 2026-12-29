import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadLevel } from "./level-sim.ts";

const bytes = readFileSync(new URL("level.wasm", import.meta.url));
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const minus = (a, b) => a.map((v, i) => v - b[i]);

// The home the page draws is the one the rules use.
const level = await loadLevel(bytes);
const place = level.place();
const size = ({ corners }) => [0, 2].map((k) => Math.max(...corners.map((c) => c[k])) - Math.min(...corners.map((c) => c[k])));
const close = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-4);
assert(close(size(place.rooms[0]), [1.5, 3]) && close(size(place.rooms[1]), [4, 3]));
assert(place.rooms.every((r) => Math.abs(r.height - 2.5) < 1e-4));
assert.deepEqual(place.openings.map((o) => o.kind), ["door", "entrance", "window"]);
assert.equal(place.dens.length, 3);
for (const side of [0, 1]) assert(distance(level.route(side).at(-1), place.lantern) < 1e-4);

// Keys walk in first person. Walls and the closed front of the hallway stop the player.
const walk = (l, seconds, forward, strafe, turn) => {
  let pose;
  for (let i = 0; i < seconds * 60; i++) pose = l.walk(1 / 60, forward, strafe, turn);
  return pose;
};
let pose = walk(level, 4, 1, 0, 0);
assert(pose.head[2] < -2.6 && pose.head[2] > -2.76 && Math.abs(pose.head[1] - 1.65) < 1e-4, "walk to the far wall");
pose = walk(level, 6, -1, 0, 0);
assert(pose.head[2] > 2.8 && pose.head[2] < 2.88, "walk back down the hallway");
pose = walk(level, 2, 0, 1, 0);
assert(pose.head[0] > 0.45 && pose.head[0] < 0.51, "strafe to the wall");
const before = pose.view;
pose = walk(level, 0.5, 0, 0, 1);
assert(pose.view > before + 0.3, "left turns left");
level.reset();

// The same games as tests/shark_level.cpp, played with the browser's single pointer and keys.
async function play({ hz, shark = false, pistol = false, den, reaction = 0.8, gap = 3 }) {
  const level = await loadLevel(bytes);
  assert(level.moveEel(den));
  level.start();
  let pose = level.walk(0, 0, 0, 0);
  let commandAt = -9, shotAt = 0, clicks = 2;
  const { corners } = place.rooms[1];
  const inRoom = (p) => p[2] < 0 && p[2] > corners[1][2];
  const inHall = (p) => p[2] > 0.12 && p[2] < 3.12;
  for (let frame = 0; frame < hz * 400; frame++) {
    const now = frame / hz;
    const state = level.snapshot();
    if (state.phase === "won" || state.phase === "lost") return state;
    if (state.phase === "between") level.start();
    const { head } = pose;
    // From the doorway both rooms are in sight.
    const seen = state.divers.filter((d) => d.hp && d.age >= reaction && (inRoom(d.at) || inHall(d.at)));
    const target = seen.filter((d) => d.progress < 0.9).sort((a, b) => b.progress - a.progress)[0];
    const plated = seen.find((d) => d.hp === 2);
    if (shark && target && now - commandAt >= gap) {
      commandAt = now;
      clicks = 0;
    }
    if (shark && clicks < 2 && now - commandAt >= clicks * 0.2 && target) {
      level.tick(0, head, minus(target.at, head), pose.view, { command: true });
      clicks++;
    } else if (pistol && !state.pistol.count) {
      level.tick(0, head, [0, 0, -1], pose.view, { squeeze: true });
    } else if (pistol && plated && now - shotAt >= 0.45) {
      const speed = (plated.kind === "dpv" ? 0.36 : 0.18) * (plated.slowed ? 0.5 : 1);
      const lead = (speed * distance(plated.at, head)) / 9;
      level.tick(0, head, minus(plated.at.map((v, i) => v + plated.heading[i] * lead), head), pose.view, { fire: true });
      shotAt = now;
    }
    level.tick(1 / hz, head, [0, 0, -1], pose.view);
  }
  assert.fail("The level did not end");
}

for (const hz of [30, 60, 144]) {
  const idle = await play({ hz, den: 0 });
  assert(idle.phase === "lost" && idle.eelCatches > 0, "idle play must lose");
  const full = await play({ hz, shark: true, pistol: true, den: 1 });
  console.log({ hz, idleWave: idle.wave + 1, lights: full.lights, bites: full.bites, eel: full.eelCatches });
  assert(full.phase === "won" && full.lights >= 3, "scripted player");
  assert.equal(full.bites + full.eelCatches + full.maxLights - full.lights, 28);
}

// The offset pistol must hit what the pointer covers.
{
  const level = await loadLevel(bytes);
  const { head, view } = level.walk(0, 0, 0, 0);
  level.start();
  let state = level.snapshot();
  for (let i = 0; i < 1500 && !(state.divers[0].hp && state.divers[0].progress > 0.3); i++) {
    level.tick(1 / 100, head, [0, 0, -1], view);
    state = level.snapshot();
  }
  const aim = minus(state.divers[0].at, head);
  level.tick(0, head, aim, view);
  level.tick(0, head, aim, view, { fire: true });
  assert.equal(level.snapshot().hovered, 0);
  for (let i = 0; i < 60; i++) level.tick(1 / 100, head, aim, view);
  state = level.snapshot();
  assert(state.events.some((e) => e.type === "discHit"), "pistol convergence");
  assert(state.divers[0].slowed > 0 && state.pistol.count === 9);
  assert.equal(level.snapshot().events.length, 0);
}

// Every clear pointer line gives a flying disc, also beside walls and in the doorway.
{
  const level = await loadLevel(bytes);
  const inside = ({ corners }, p, gap) => [0, 2].every((k) =>
    p[k] > Math.min(...corners.map((c) => c[k])) + gap && p[k] < Math.max(...corners.map((c) => c[k])) - gap);
  const marks = [[-0.6, 1.3, 0.3], [0.6, 1.2, 2.9], [0, 1.6, 1.6], [-1, 1.4, -0.3], [2.5, 1.1, -2.7], [0.6, 1.7, -0.2], [0.7, 1.3, -1.5]];
  let shots = 0;
  level.start();
  for (const [forward, strafe] of [[0, 0], [-1, 1], [-1, 0], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [0, -1]]) {
    const { head, view } = walk(level, 1.3, forward, strafe, 0);
    const room = place.rooms.find((r) => inside(r, head, 0));
    if (!room) continue;
    for (const mark of marks) {
      // Both ends lie in one convex room, so no wall is in between.
      const far = distance(mark, head);
      if (!inside(room, mark, 0.05) || far < 0.5) continue;
      if (level.snapshot().phase !== "wave") level.start();
      if (!level.snapshot().pistol.count) {
        level.tick(0, head, [0, 0, -1], view, { squeeze: true });
        for (let k = 0; k < 14; k++) level.tick(0.2, head, [0, 0, -1], view);
      }
      const aim = minus(mark, head);
      level.tick(0, head, aim, view);
      if (level.snapshot().hovered >= 0) continue;
      level.tick(0, head, aim, view, { fire: true });
      shots++;
      let reached = 0, hit = false;
      for (let k = 0; k < 200; k++) {
        level.tick(0.002, head, aim, view);
        const { pistol, events } = level.snapshot();
        hit ||= events.some((e) => e.type === "discHit" || e.type === "stripped");
        for (const { at } of pistol.shots.filter((s) => s.live)) reached = Math.max(reached, distance(at, head));
      }
      assert(hit || reached > far - 0.15, `disc from ${head} to ${mark} stopped after ${reached}`);
      for (let k = 0; k < 4; k++) level.tick(0.25, head, aim, view);
    }
    // Discs aimed beside the doorway may slip through it, but never through the wall.
    for (const x of [-1, -0.65, -0.5, 0.5, 0.65, 1]) {
      const aim = minus([x, 1.5, 0.06], head);
      level.tick(0, head, aim, view);
      level.tick(0, head, aim, view, { fire: true });
      for (let k = 0; k < 200; k++) {
        level.tick(0.002, head, aim, view);
        for (const { live, at } of level.snapshot().pistol.shots)
          if (live && at[2] > 0.001 && at[2] < 0.119)
            assert(Math.abs(at[0]) < 0.452 && at[1] < 2.052, `disc from ${head} inside a wall at ${at}`);
      }
      for (let k = 0; k < 4; k++) level.tick(0.25, head, aim, view);
    }
  }
  console.log(`${shots} discs flew along clear pointer lines`);
  assert(shots > 15);
}

if (process.argv.includes("--balance")) {
  for (const den of [0, 1, 2])
    for (const gap of [3, 4, 5.5])
      for (const pistol of [false, true]) {
        const r = await play({ hz: 60, shark: true, pistol, den, reaction: 1.5, gap });
        console.log({ den, gap, pistol, phase: r.phase, wave: r.wave + 1, lights: r.lights, eel: r.eelCatches });
      }
}
console.log("Lantern Shelf WebAssembly rooms, walking, rules and pointer aim passed.");
