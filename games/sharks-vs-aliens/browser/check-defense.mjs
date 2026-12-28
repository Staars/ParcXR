import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const assets = new URL("../../../assets/sharks/", import.meta.url);
const { models } = JSON.parse(readFileSync(new URL("manifest.json", assets)));
const motions = {
  moray: ["Swim", "Snap"],
  electric: ["Swim", "Shock"],
  scout: ["Cruise"],
  carrier: ["Cruise"],
  station: ["Scan"],
};
const sizes = {};
for (const [id, names] of Object.entries(motions)) {
  const data = readFileSync(new URL(models[id], assets));
  const { scene, animations } = await new GLTFLoader().parseAsync(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    "",
  );
  assert.deepEqual(
    animations.map((clip) => clip.name),
    names,
  );
  const mixer = new T.AnimationMixer(scene);
  for (const clip of animations) {
    assert(clip.validate());
    for (const track of clip.tracks) {
      assert(scene.getObjectByName(track.name.split(".")[0]), track.name);
      const n = track.getValueSize();
      const first = track.values.slice(0, n),
        last = track.values.slice(-n);
      // A full revolution ends at the antipodal quaternion.
      if (track instanceof T.QuaternionKeyframeTrack) {
        const a = new T.Quaternion().fromArray(first);
        const b = new T.Quaternion().fromArray(last);
        assert(a.normalize().angleTo(b.normalize()) < 1e-5, track.name);
      } else assert.deepEqual(first, last);
    }
    const action = mixer.clipAction(clip).play();
    mixer.setTime(clip.duration * (clip.name === "Snap" ? 0.42 : 0.51));
    if (clip.name === "Shock")
      assert(scene.getObjectByName("Arcs").scale.x > 0.7);
    if (clip.name === "Snap")
      assert(scene.getObjectByName("Mandible").rotation.z < -0.4);
    if (clip.name === "Scan")
      assert(Math.abs(scene.getObjectByName("Scanner").quaternion.y) > 0.96);
    if (clip.name === "Cruise") {
      for (const side of ["Port", "Starboard"])
        assert(Math.abs(scene.getObjectByName(side).quaternion.x) > 0.1);
    }
    action.stop();
  }
  sizes[id] = new T.Box3().setFromObject(scene).getSize(new T.Vector3());
  assert(sizes[id].toArray().every((n) => Number.isFinite(n) && n > 0));
}
assert(sizes.carrier.x > 2 * sizes.scout.x);
console.log("Defense GLBs, animation bindings, loops and moving parts passed.");
