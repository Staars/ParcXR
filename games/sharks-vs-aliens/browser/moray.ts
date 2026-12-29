import * as T from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import type { AssetSource } from "./cutscenes.ts";
import type { Snapshot } from "./level-sim.ts";
import { shadeInCleft } from "./reef.ts";
import type { Shelf } from "./shelf.ts";

const { smoothstep, damp, clamp } = T.MathUtils;
const up = new T.Vector3(0, 1, 0);
// The teeth meet here, relative to the head joint.
const grip = new T.Vector3(0.348, -0.065, 0);
const hidden = -0.1, retreat = 0.015, peek = 0.19;

const side = new T.Vector3(), above = new T.Vector3(), frame = new T.Matrix4();
// Rotates +X onto a direction and keeps the back as upright as possible.
export function facing(out: T.Quaternion, x: T.Vector3) {
  side.crossVectors(x, up);
  if (side.lengthSq() < 1e-6) side.set(0, 0, 1);
  side.normalize();
  frame.makeBasis(x, above.crossVectors(side, x), side);
  return out.setFromRotationMatrix(frame);
}

// The spine follows a curve that starts deep in the rock, leaves the hole along its axis and
// ends at the jaws. A lunge slides the body along the curve, so its rear never shows.
export function makeMoray(source: ReturnType<AssetSource>, shelf: Shelf, size: number) {
  const root = clone(source.root) as T.Group;
  root.visible = true;
  root.position.setScalar(0);
  root.quaternion.identity();
  root.scale.setScalar(size);
  root.traverse((node) => {
    if (!(node instanceof T.SkinnedMesh)) return;
    node.material = node.material.clone();
    node.frustumCulled = false;
  });
  shelf.illuminate(root);
  const mouth = shelf.doors[0].mouth.clone(), outward = shelf.doors[0].outward.clone();
  shadeInCleft(root, mouth, outward, 0.12);
  const spine = Array.from({ length: 22 }, (_, i) => root.getObjectByName("Spine" + i)!);
  const mandible = root.getObjectByName("Mandible")!;
  const spacing = -spine[1].position.x * size;
  const joints = [...spine, mandible];
  const clip = (name: string) => {
    const { tracks, duration } = source.actions.get(name)!.getClip();
    const curves = joints.map((joint) => {
      const track = tracks.find((t) => t.name === joint.name + ".quaternion")!;
      return new T.QuaternionLinearInterpolant(track.times, track.values, 4, new Float32Array(4));
    });
    return (time: number, joint: number, out: T.Quaternion) =>
      out.fromArray(curves[joint].evaluate(clamp(time, 0, duration - 1e-4)) as unknown as number[]).normalize();
  };
  const swim = clip("Swim"), snap = clip("Snap");
  const swimTime = source.actions.get("Swim")!.getClip().duration;

  const count = 48;
  const bend = new T.CubicBezierCurve3();
  const heading = outward.clone(), look = new T.Vector3(), tip = mouth.clone();
  const throat = new T.Vector3(), rest = new T.Vector3(), along = new T.Vector3();
  const still = new T.Quaternion(), parent = new T.Quaternion(), world = new T.Quaternion();
  const beat = new T.Quaternion(), bite = new T.Quaternion();
  const samples = Array.from({ length: count + 1 }, () => new T.Vector3());
  const lengths = new Float32Array(count + 1);
  let den = 0, reach = hidden, clock = 0;

  // Walks back from the head. Past the curve the body drops straight into the rock.
  function place(distance: number, out: T.Vector3) {
    const from = lengths[count] - distance;
    if (from <= 0) return out.copy(samples[0]).addScaledVector(up, from);
    let i = 1;
    while (i < count && lengths[i] < from) i++;
    return out.lerpVectors(samples[i - 1], samples[i], (from - lengths[i - 1]) / Math.max(1e-6, lengths[i] - lengths[i - 1]));
  }

  return {
    root,
    tip,
    mouth,
    outward,
    // interest is the point the resting head watches.
    advance(eel: Snapshot["eel"], dt: number, interest: T.Vector3) {
      clock += dt * (eel.clock >= 0 ? 1.4 : 1);
      if (eel.den !== den && reach < hidden + 0.015) {
        den = eel.den;
        mouth.copy(shelf.doors[den].mouth);
        outward.copy(shelf.doors[den].outward);
        heading.copy(outward);
      }
      const moving = eel.den !== den;
      const goal = moving ? hidden - 0.02 : eel.rest > 0 || eel.clock > 0.65 ? retreat : peek;
      reach = damp(reach, goal, moving ? 10 : goal === peek ? 2.4 : 5, dt);

      look.copy(interest).sub(mouth).normalize().multiplyScalar(0.8).add(outward);
      look.x += 0.16 * Math.sin(clock * 0.7);
      look.y += 0.1 * Math.sin(clock * 1.1 + 1);
      look.normalize();
      heading.lerp(look, 1 - Math.exp(-4 * dt)).normalize();
      rest.copy(mouth).addScaledVector(outward, Math.min(reach, 0.07)).addScaledVector(heading, Math.max(0, reach - 0.07));
      tip.copy(rest);
      along.copy(heading);
      if (eel.clock >= 0) {
        throat.fromArray(eel.target);
        tip.lerp(throat, eel.lunge);
        throat.sub(mouth).addScaledVector(outward, -0.07).normalize();
        along.lerp(throat, smoothstep(eel.clock, 0.05, 0.45) * (1 - smoothstep(eel.clock, 0.9, 1.25))).normalize();
      }

      const strike = eel.clock < 0 ? 0 : smoothstep(eel.clock, 0, 0.1) * (1 - smoothstep(eel.clock, 1.05, 1.25));
      const local = (joint: number, out: T.Quaternion) => {
        swim(clock % swimTime, joint, out);
        return strike ? out.slerp(snap(eel.clock, joint, bite), strike) : out;
      };
      // The head joint sits behind the teeth.
      facing(world, along).multiply(local(0, beat));
      const head = samples[count];
      head.copy(grip).multiplyScalar(size).applyQuaternion(world).negate().add(tip);
      spine[0].quaternion.copy(world);
      spine[0].position.copy(head).divideScalar(size);

      throat.copy(mouth).addScaledVector(outward, -0.17);
      const span = head.distanceTo(throat);
      bend.v0.copy(throat);
      bend.v1.copy(throat).addScaledVector(outward, 0.12 + 0.36 * span);
      bend.v2.copy(head).addScaledVector(along, -0.3 * span);
      bend.v3.copy(head);
      for (let i = 0; i <= count; i++) {
        if (i < count) bend.getPoint(i / count, samples[i]);
        lengths[i] = i ? lengths[i - 1] + samples[i].distanceTo(samples[i - 1]) : 0;
      }
      // Chain the joints backwards. Each one keeps the roll of the joint before it.
      parent.copy(world);
      look.set(-1, 0, 0).applyQuaternion(world);
      rest.copy(head).addScaledVector(look, spacing);
      for (let i = 1; i < spine.length; i++) {
        place((i + 1) * spacing, throat);
        look.copy(rest).sub(throat).normalize();
        along.set(1, 0, 0).applyQuaternion(parent);
        world.copy(still.setFromUnitVectors(along, look)).multiply(parent);
        spine[i].quaternion.copy(parent).invert().multiply(world);
        parent.copy(world);
        rest.addScaledVector(look, -spacing);
      }
      mandible.quaternion.copy(local(22, beat));
      root.updateMatrixWorld(true);
    },
    reset() {
      reach = hidden;
    },
  };
}
