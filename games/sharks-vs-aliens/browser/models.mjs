import { makeEel } from "./eels.mjs";
import { makeFleet } from "./fleet.mjs";
import { makeShark, bakeSkin } from "./shark.mjs";
import { makeDiver } from "./diver.mjs";
import { makePistol } from "./pistol.mjs";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { writeFile } from "node:fs/promises";

// GLTFExporter uses FileReader for binary buffers in the browser.
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};
async function save(name, root, animations, textured = false) {
  const exporter = new GLTFExporter();
  if (textured) exporter.register((writer) => bakeSkin(writer, name));
  const data = await exporter.parseAsync(root, {
    binary: true,
    animations,
  });
  await writeFile(
    new URL("../../../assets/sharks/" + name + ".glb", import.meta.url),
    new Uint8Array(data),
  );
}
for (const name of [
  "shark",
  "bull",
  "hammerhead",
  "sawshark",
  "thresher",
  "wobbegong",
]) {
  const { shark, clips } = makeShark(name);
  await save(name, shark, clips, true);
}
for (const id of ["diver", "armored", "dpv"]) {
  const { diver, clips } = makeDiver(id);
  await save(id, diver, clips);
}
await save("pistol", makePistol(), []);

for (const id of ["moray", "electric", "scout", "carrier", "station"]) {
  const { root, clips } =
    id === "moray" || id === "electric"
      ? makeEel(id === "electric")
      : makeFleet(id);
  await save(id, root, clips);
}
