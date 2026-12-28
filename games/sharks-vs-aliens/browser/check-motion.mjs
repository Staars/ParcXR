import assert from "node:assert/strict";
import * as T from "three";
import { Hunt, diverIds } from "./hunt.ts";
import { Steering } from "./steering.ts";
import { makeShark } from "./shark.mjs";
import { makeDiver } from "./diver.mjs";

const divers = {};
const diverClips = [];
for (const [i, id] of diverIds.entries()) {
  const { diver, clips } = makeDiver(id);
  const mesh = diver.getObjectByName(
    ["ScubaDiver", "ArmoredDiver", "DPVDiver"][i],
  );
  assert.equal(mesh.skeleton.bones.length, id === "dpv" ? 15 : 14);
  assert.deepEqual(
    clips.map((c) => c.name),
    ["Swim"],
  );
  divers[id] = { root: diver, clip: clips[0] };
  diverClips.push(...clips);
}
for (const id of [
  "shark",
  "bull",
  "hammerhead",
  "sawshark",
  "thresher",
  "wobbegong",
]) {
  const { shark, clips } = makeShark(id);
  assert.deepEqual(
    clips.map((c) => c.name),
    ["Swim", "Dash", "Bite", ...(id === "thresher" ? ["Whip"] : [])],
  );
  const fish = shark.getObjectByProperty("isSkinnedMesh", true);
  assert.equal(fish.skeleton.bones.length, 10);
  for (const clip of [...clips, ...diverClips]) {
    assert(clip.validate());
    for (const track of clip.tracks) {
      assert.deepEqual(
        track.values.slice(0, 4).map((n) => Math.round(n * 1e5) + 0),
        track.values.slice(-4).map((n) => Math.round(n * 1e5) + 0),
      );
    }
  }
  const contact = 0.4;
  const runIn = clips.find((c) => c.name === "Dash").duration;
  const mixer = new T.AnimationMixer(shark);
  mixer.clipAction(clips.find((c) => c.name === "Bite")).play();
  mixer.setTime(contact);
  const mouth = new T.Vector3().fromArray(fish.userData.bitePoint);
  const offset = mouth
    .clone()
    .applyQuaternion(shark.getObjectByName("Body").quaternion);
  const camera = new T.PerspectiveCamera(42, 1.92, 0.1, 60);
  const steering = new Steering(shark, new T.Scene());
  const ray = new T.Raycaster();
  for (const view of [
    [0.41, 0.066, 1],
    [1, 0.55, -0.84],
    [0.1, 1, 0.05],
  ]) {
    camera.position.set(...view).setLength(3.58);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    for (const fps of [30, 90]) {
      steering.reset();
      for (const [x, y, seconds] of [
        [-0.7, 0.28, 4],
        [0.88, -0.25, 0.4],
        [-0.32, 0.32, 4],
        [0, 0, 4],
      ]) {
        const click = new T.Vector2(x, y);
        ray.setFromCamera(click, camera);
        const old = shark.position.clone();
        steering.swimTo(ray.ray, camera);
        assert(old.equals(shark.position));
        for (let i = 0; i < fps * seconds; i++) {
          const before = shark.quaternion.clone();
          steering.advance(1 / fps, camera);
          assert(old.distanceTo(shark.position) < 3.3 / fps);
          assert(before.angleTo(shark.quaternion) < 6 / fps);
          old.copy(shark.position);
        }
        if (seconds >= 4) {
          const result = shark.position.clone().project(camera);
          assert(click.distanceTo(new T.Vector2(result.x, result.y)) < 1e-5);
        }
      }
    }
    for (const [x, y] of [
      [-0.8, 0.25],
      [0.5, -0.4],
      [0, 0],
      [0.96, -0.95],
    ]) {
      const click = new T.Vector2(x, y);
      ray.setFromCamera(click, camera);
      const start = shark.position.clone();
      steering.engage(ray.ray, camera, offset, runIn, contact);
      steering.strike(0, camera);
      assert(shark.position.distanceTo(start) < 1e-6);
      for (const t of [runIn + contact, 0.2, runIn + contact]) {
        steering.strike(t, camera);
        if (t < runIn) continue;
        shark.updateMatrixWorld(true);
        const jaw = shark
          .getObjectByName("Body")
          .localToWorld(mouth.clone())
          .project(camera);
        assert(click.distanceTo(new T.Vector2(jaw.x, jaw.y)) < 1e-5);
      }
      steering.reset(false);
    }
  }
}
console.log(
  "Clip loops, click projection, turns, retargeting and bite alignment passed.",
);

// Simulate the continuous hunt without a renderer or a wall-clock timer.
const hunt = new Hunt(new T.Scene(), divers);
const step = (seconds) => {
  for (let i = 0; i < Math.round(seconds * 30); i++) hunt.advance(1 / 30, 800);
};
const visible = () =>
  hunt.group.children.filter((child) => child.visible && !child.isPoints);
const clouds = () =>
  hunt.group.children.filter(
    (child) => child.visible && child.name === "BloodCloud",
  );
const trails = hunt.group.getObjectByName("BloodTrails");
const traceCount = () => trails.geometry.drawRange.count;
const traceAt = (i) =>
  new T.Vector3().fromBufferAttribute(trails.geometry.attributes.position, i);
hunt.start(37.4, 16);
assert.equal(hunt.count, 1);
const first = visible()[0];
const oldPosition = first.position.clone();
step(4.9);
assert.equal(hunt.count, 1);
assert(!first.position.equals(oldPosition));
step(0.1);
assert.equal(hunt.count, 2);
assert(first.visible);
const ray = new T.Ray(first.position.clone().setZ(24), new T.Vector3(0, 0, -1));
const intercept = hunt.aim(ray, 1.7, 0.5);
assert.equal(hunt.bite(new T.Vector3(0, 7, 0), 800), "miss");
step(1.7);
assert(intercept.distanceTo(first.position) < 1e-5);
assert.equal(hunt.bite(intercept, 800), "caught");
assert.equal(hunt.caught, 1);
assert.equal(hunt.count, 1);
assert.equal(clouds().length, 1);
assert(!trails.visible);
assert(!first.visible);
step(3.4);
assert.equal(clouds().length, 0);
const [armored, dpv] = visible();
assert(armored.getObjectByName("ArmoredDiver"));
assert(dpv.getObjectByName("DPVDiver"));
// At matching phases a DPV covers the same lane segment in half the time.
// The second and third spawns are mirrored, so compare absolute displacement.
const laneX = (age, speed) => 37.4 * 0.421 * Math.sin(1.93 + age * speed);
assert(Math.abs(armored.position.x + laneX(5.1, 0.055)) < 1e-6);
assert(Math.abs(dpv.position.x - laneX(0.1, 0.11)) < 1e-6);
step(1);
assert(Math.abs(dpv.position.x - laneX(1.1, 0.11)) < 1e-6);
for (const swimmer of [armored, dpv]) {
  const catches = hunt.caught;
  const point = swimmer.position.clone();
  const ray = new T.Ray(point.setZ(24), new T.Vector3(0, 0, -1));
  const lead = hunt.aim(ray, 1.7, 0.5);
  step(1.7);
  assert(lead.distanceTo(swimmer.position) < 1e-5);
  assert.equal(hunt.bite(lead, 800), "armor");
  assert(swimmer.visible);
  assert.equal(hunt.caught, catches);
  assert.equal(clouds().length, 0);
  assert(trails.visible);
  assert.equal(traceCount(), 1);
  const origin = traceAt(0);
  assert(origin.distanceTo(lead) < 0.4);
  step(3);
  assert(traceAt(0).equals(origin));
  assert(traceCount() > 40);
  assert(traceAt(traceCount() - 1).distanceTo(swimmer.position) < 0.5);
  const n = traceCount();
  const time = trails.material.uniforms.time.value;
  hunt.advance(0, 800);
  assert.equal(traceCount(), n);
  assert.equal(trails.material.uniforms.time.value, time);
  assert.equal(hunt.bite(swimmer.position, 800), "caught");
  assert.equal(hunt.caught, catches + 1);
  assert(!swimmer.visible);
  assert.equal(clouds().length, 1);
  step(3.4);
  assert.equal(clouds().length, 0);
  assert(trails.visible);
  assert.equal(traceCount(), n);
  step(3.7);
  assert(!trails.visible);
  assert.equal(traceCount(), 0);
}
assert(first.visible);
hunt.start(37.4, 16);
step(120);
assert(hunt.full);
assert.equal(visible().length, 20);
for (const s of visible()) {
  if (s.getObjectByName("ArmoredDiver") || s.getObjectByName("DPVDiver")) {
    assert.equal(hunt.bite(s.position, 800), "armor");
  }
}
const slots = hunt.group.children.slice();
const buffer = trails.geometry.attributes.position;
step(120);
assert.equal(traceCount(), buffer.count);
assert.equal(trails.geometry.attributes.position, buffer);
assert.equal(visible().length, 20);
assert(
  visible().every(
    (s) => Math.abs(s.position.x) < 18.7 && Math.abs(s.position.y) < 8,
  ),
);
hunt.stop();
assert(!hunt.running);
assert(!trails.visible);
assert.equal(traceCount(), 0);
assert.equal(visible().length, 0);
hunt.start(37.4, 16);
assert.equal(hunt.caught, 0);
step(100);
assert(!trails.visible);
assert.equal(slots.length, hunt.group.children.length);
assert(slots.every((slot, i) => slot === hunt.group.children[i]));
console.log(
  "Hunt rotation, armor, DPV speed, interception, misses, trails, clouds, cap and resource reuse passed.",
);

hunt.start(37.4, 16);
const target = visible()[0];
const origin = target.position.clone();
assert(!hunt.whip(new T.Vector3(0, 7, 0)));
assert(hunt.whip(origin));
step(3.9);
assert(target.position.equals(origin));
assert.equal(hunt.caught, 0);
step(0.3);
assert(!target.position.equals(origin));
hunt.start(37.4, 16);
const trap = new T.Group();
hunt.arm(trap);
const bottom = trap.position.y;
const prey = visible()[0];
trap.position.x = prey.position.x - 1.28;
step(0.4);
assert(trap.position.y > bottom + 0.6);
assert.equal(hunt.caught, 0);
step(0.7);
assert.equal(hunt.caught, 1);
assert(!prey.visible);
assert(Math.abs(trap.position.y - bottom) < 0.001);
hunt.stop();
console.log("Tail stun, recovery, ambush and seabed return passed.");
