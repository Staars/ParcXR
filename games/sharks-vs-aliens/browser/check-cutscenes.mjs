import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { makeCutscenes } from "./cutscenes.ts";

const assets = new URL("../../../assets/sharks/", import.meta.url);
const { models } = JSON.parse(readFileSync(new URL("manifest.json", assets)));
const cast = new Map();
for (const id of [
  "diver",
  "armored",
  "station",
  "carrier",
  "scout",
  "moray",
  "electric",
]) {
  const data = readFileSync(new URL(models[id], assets));
  const { scene: root, animations } = await new GLTFLoader().parseAsync(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    "",
  );
  root.visible = false;
  const mixer = new T.AnimationMixer(root);
  cast.set(id, {
    root,
    actions: new Map(
      animations.map((clip) => [clip.name, mixer.clipAction(clip)]),
    ),
  });
}
const reel = makeCutscenes((id) => cast.get(id));
function frame(id, t) {
  const { scene, camera } = reel.pose(id, t);
  assert.equal(camera.aspect, 16 / 9);
  scene.updateMatrixWorld(true);
  return scene.getObjectByName(id);
}
for (const [id, n] of [
  ["divers", 3],
  ["launch", 2],
]) {
  const source = id === "divers" ? "carrier" : "station";
  const outgoing = (group) =>
    group.children.filter(
      (obj) => obj.visible && obj.name && obj.name !== source,
    );
  assert.equal(outgoing(frame(id, 1)).length, 0);
  assert.equal(outgoing(frame(id, 3)).length, 1);
  const crew = outgoing(frame(id, 9.2));
  assert.equal(crew.length, n);
  assert(crew.every((actor) => actor.position.z > 2));
}
function grip(t) {
  const group = frame("ambush", t);
  const ankle = group
    .getObjectByName("BladeL")
    .getWorldPosition(new T.Vector3());
  const jaw = group
    .getObjectByName("Spine0")
    .localToWorld(new T.Vector3(0.348, -0.065, 0));
  assert(ankle.distanceTo(jaw) < 1e-5);
  return ankle;
}
const hole = frame("ambush", 0).getObjectByName("Cleft");
function localGrip(t) {
  return hole.worldToLocal(
    frame("ambush", t)
      .getObjectByName("Spine0")
      .localToWorld(new T.Vector3(0.348, -0.065, 0)),
  );
}
assert(localGrip(0.5).z < -0.7);
assert(localGrip(3.2).z > 0.5);
const contact = grip(5.8);
assert(grip(11).y < contact.y - 1.6);
assert(localGrip(9.8).z < -0.7);
const cleared = frame("ambush", 11.7);
assert(!cleared.getObjectByName("moray").visible);
assert(!cleared.getObjectByName("diver").visible);
assert(grip(5.8).distanceTo(contact) < 1e-5);
const scout = frame("blackout", 3).getObjectByName("scout");
const lights = scout.getObjectByName("scout_lamps");
assert(lights.visible);
frame("blackout", 7);
assert(!lights.visible);
const rotor = scout.getObjectByName("Port").quaternion.clone(),
  height = scout.position.y;
frame("blackout", 11);
assert(scout.position.y < height - 1);
assert(rotor.angleTo(scout.getObjectByName("Port").quaternion) < 1e-3);
frame("blackout", 2);
assert(lights.visible);
assert([...cast.values()].every(({ root }) => !root.visible));
console.log(
  "Deployment, fin contact, power failure and cutscene seeks passed.",
);
