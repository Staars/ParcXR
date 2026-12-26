import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DiscPistol } from "./disc-pistol.ts";

// Check the exported file, including the identifiers used by the viewer.
const assets = new URL("../../../assets/sharks/", import.meta.url);
const { models } = JSON.parse(readFileSync(new URL("manifest.json", assets)));
const glb = readFileSync(new URL(models.pistol, assets));
const { scene, animations } = await new GLTFLoader().parseAsync(
  glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength),
  "",
);
assert.equal(animations.length, 0);
assert(scene.getObjectByName("Shell").isMesh);
const tube = scene.getObjectByName("Acrylic");
assert(tube.material.transparent && tube.material.opacity < 0.3);
const magazine = scene.getObjectByName("Discs");
const discs = magazine.children;
assert.equal(discs.length, 10);
assert.equal(magazine.userData.visibleCount, 7);
assert.equal(new Set(discs.map((d) => d.material)).size, discs.length);
const space = new T.Box3().setFromObject(tube);
let bottom = space.min.y;
for (const [i, disc] of discs.entries()) {
  assert.equal(disc.name, "Disc" + String(i + 1).padStart(2, "0"));
  assert.equal(disc.geometry, discs[0].geometry);
  const bounds = new T.Box3().setFromObject(disc);
  assert(space.containsBox(bounds));
  assert(bounds.min.y >= bottom);
  bottom = bounds.max.y;
}
console.log(
  "Disc pistol GLB, acrylic transparency, stack clearance and independent colors passed.",
);

// Exercise the same GLB and simulation as the viewer, independently of
// the inspect-only magazine slider. The hunt camera looks along -Z.
const world = new T.Scene();
const camera = new T.PerspectiveCamera(42, 1, 0.02, 500);
world.add(camera);
const pistol = new DiscPistol(world, camera, scene);
const lid = pistol.model.getObjectByName("Lid");
const pivot = lid.position.clone();
const held = pistol.model.getObjectByName("Discs").children;
const original = discs.map((d) => d.position.clone());
const pointer = new T.Vector2(-0.66, 0.35);
const ray = new T.Raycaster();
const step = (dt) => pistol.advance(dt, pointer);
const visible = () => held.filter((d) => d.visible);
const size = world.children.length;
for (const aspect of [0.78, 2.1]) {
  camera.aspect = aspect;
  camera.position.set(
    1,
    -2,
    37.4 / (aspect * 2 * Math.tan((21 * Math.PI) / 180)),
  );
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  ray.setFromCamera(pointer, camera);
  assert(!pistol.fire(ray.ray));
  pistol.model.visible = true;
  step(0.2);
  assert(!pistol.reload());
  assert(pistol.fire(ray.ray));
  const shot = pistol.shots[0];
  const muzzle = new T.Vector3().fromArray(
    scene.getObjectByName("Shell").userData.muzzle,
  );
  assert(shot.start.distanceTo(pistol.model.localToWorld(muzzle)) < 1e-6);
  assert.equal(shot.disc.material, held[0].material);
  assert.equal(visible().length, 9);
  step(0.07);
  assert(
    held[1].position.y < original[1].y && held[1].position.y > original[0].y,
  );
  step(0.07);
  assert(held[1].position.distanceTo(original[0]) < 1e-6);
  step(0.39);
  assert(!shot.disc.visible && shot.ring.visible);
  const target = shot.ring.position.clone().project(camera);
  assert(pointer.distanceTo(new T.Vector2(target.x, target.y)) < 1e-6);
  step(0.25);
  assert(!shot.ring.visible);
  // A partial top-up preserves every disc still in the magazine.
  assert(pistol.reload());
  assert(!pistol.fire(ray.ray) && !pistol.reload());
  step(0.39);
  assert(lid.rotation.z > Math.PI / 2);
  assert(lid.position.equals(pivot));
  const angle = lid.rotation.z;
  step(0);
  assert.equal(lid.rotation.z, angle);
  pistol.model.visible = false;
  step(0.65);
  assert(!pistol.reloading && pistol.count === 10);
  assert.equal(lid.rotation.z, 0);
  assert(held[1].position.distanceTo(original[0]) < 1e-6);
  pistol.model.visible = true;
  for (let i = 0; i < 10; i++) {
    assert(pistol.fire(ray.ray));
    assert.equal(pistol.count, 9 - i);
  }
  assert(!pistol.fire(ray.ray));
  assert.equal(visible().length, 0);
  assert(pistol.reload());
  let previous = 0;
  for (let i = 0; i < 180; i++) {
    step(0.01);
    const stack = visible().sort((a, b) => a.position.y - b.position.y);
    assert(pistol.count >= previous && pistol.count <= previous + 1);
    previous = pistol.count;
    if (stack.length > pistol.count) assert(lid.rotation.z > Math.PI / 2);
    for (let j = 1; j < stack.length; j++) {
      assert(stack[j].position.y - stack[j - 1].position.y >= 0.00463);
    }
  }
  assert.equal(visible().length, 10);
  assert(!pistol.reloading && pistol.count === 10 && lid.rotation.z === 0);
  assert(pistol.fire(ray.ray));
  assert(pistol.reload());
  step(0.28);
  pistol.reset();
  assert(!pistol.model.visible && !pistol.reloading && lid.rotation.z === 0);
  assert(pistol.shots.every((s) => !s.disc.visible && !s.ring.visible));
  assert.equal(world.children.length, size);
  discs.forEach((d, i) => assert(d.position.equals(original[i])));
}
console.log(
  "Disc feed, muzzle projection, reload timing, hinge, empty lockout, mode switch and reset passed.",
);
