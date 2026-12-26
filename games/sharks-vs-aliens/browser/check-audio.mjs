import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cueLayers } from "./mix.ts";

const assets = new URL("../../../assets/sharks/", import.meta.url);
const { audio, scores, clips } = JSON.parse(
  readFileSync(new URL("manifest.json", assets)),
);
assert.equal(new Set(Object.keys(scores).map((id) => audio[id])).size, 2);
assert.equal(clips.Bite[0].sound, "bite");
assert.deepEqual(cueLayers("dash", false), [{ id: "dash", gain: 1 }]);
const miss = cueLayers("bite", false);
const hit = cueLayers("bite", true);
assert.deepEqual(
  miss.map((layer) => layer.id),
  ["bite"],
);
assert.deepEqual(hit, [
  { id: "bite", gain: 1 },
  { id: "cry", gain: 1 },
]);
assert(miss[0].gain > 0 && miss[0].gain < 0.25);

// Verify the source format and aligned impact headroom before the live
// dynamics compressor. No browser or platform audio device is needed.
function samples(id) {
  const wav = readFileSync(new URL(audio[id], assets));
  assert.equal(wav.toString("ascii", 8, 12), "WAVE");
  const fmt = wav.indexOf("fmt ") + 8;
  assert.equal(wav.readUInt16LE(fmt), 1);
  assert.equal(wav.readUInt16LE(fmt + 2), 2);
  assert.equal(wav.readUInt32LE(fmt + 4), 48000);
  assert.equal(wav.readUInt16LE(fmt + 14), 16);
  const data = wav.indexOf("data", fmt) + 8;
  const length = wav.readUInt32LE(data - 4);
  assert(length > 0 && data + length <= wav.length);
  return new Int16Array(wav.buffer, wav.byteOffset + data, length / 2);
}
for (const id of Object.keys(scores)) assert(samples(id).length > 96000 * 150);
const effects = new Map(
  Object.keys(audio)
    .filter((id) => !Object.hasOwn(scores, id))
    .map((id) => [id, samples(id)]),
);
function peak(layers) {
  const length = Math.max(...layers.map(({ id }) => effects.get(id).length));
  let maximum = 0;
  for (let i = 0; i < length; i++) {
    let sample = 0;
    for (const { id, gain } of layers)
      sample += (effects.get(id)[i] ?? 0) * gain;
    maximum = Math.max(maximum, Math.abs(sample));
  }
  return maximum / 32768;
}
const caught = peak(hit),
  empty = peak(miss);
assert(caught < 1 && caught > empty * 4);
console.log(
  "Audio assets and cue mix passed. Peak on catch",
  caught.toFixed(3),
  "and miss",
  empty.toFixed(3),
);
