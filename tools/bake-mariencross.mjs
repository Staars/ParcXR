import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';

const args = process.argv.slice(2);
const check = args.includes('--check');
const paths = args.filter(arg => arg !== '--check');
if ((paths.length !== 0 && paths.length !== 2) || paths.some(path => path.startsWith('-'))) {
  console.error('Usage: node tools/bake-mariencross.mjs [--check] [SOURCE.html COURSE.mcx]');
  process.exit(2);
}
const game = new URL('../games/mariencross/', import.meta.url);
const [
  source = fileURLToPath(new URL('browser/mariencross-spiel.html', game)),
  output = fileURLToPath(new URL('quest/assets/mariencross.mcx', game)),
] = paths;
const html = readFileSync(source, 'utf8');
const start = html.indexOf('<script>');
const end = html.indexOf('const $=id=>document.getElementById(id);', start);
const packStart = html.indexOf('const chunkSize=7,chunkMap=', end);
const packEnd = html.indexOf('const chunks=[...chunkMap.values()];', packStart);
if (start < 0 || end < 0 || packStart < 0 || packEnd < 0) {
  throw new Error('Unrecognized Marien-Cross geometry source');
}
const flag = html.match(/<svg id="cityColours"[^>]*>([\s\S]*?)<\/svg>/)?.[1];
const polygons = Array.from((flag ?? '').matchAll(/<polygon\b([^>]*)>/g), ([, attributes]) => ({
  getAttribute: name => attributes.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1],
}));
if (!polygons.length) throw new Error('Missing city flag polygons');
const document = {
  querySelectorAll(selector) {
    if (selector !== '#cityColours polygon') throw new Error(`Unexpected selector: ${selector}`);
    return polygons;
  },
};

// Execute only the deterministic geometry generator and its polygon packing pass.
const data = runInNewContext(html.slice(start + '<script>'.length, end) +
  html.slice(packStart, packEnd) + `
    const span = .5;
    const steps = Math.ceil(lengthM / span);
    const samplesOut = Array.from({length: steps + 1}, (_, i) => {
      const m = i * lengthM / steps;
      const p = station(m), profile = lapProfile;
      const start = Math.min(profile.length - 5, Math.floor(m));
      const gradient = (profile[start + 4] - profile[start]) / 4;
      const heights = [-3,-2,-1,0,1,2,3].map(offset => station(m, offset / metres).y * metres);
      return [-p.x * metres, -p.z * metres, p.fx, p.fz, gradient, ...heights];
    });
    ({chunkMap, lengthM, west, obstacles, sectors, groundSections, gripPosts, samplesOut, metres});
  `, {atob, document}, {timeout: 120000, filename: source});

const chunks = [];
const vertices = [];
const indices = [];
for (const {tri} of data.chunkMap.values()) {
  const first = indices.length;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const dedup = new Map();
  for (let i = 0; i < tri.length; i += 21) {
    const points = [0, 7, 14].map(offset => {
      const v = i + offset;
      return [
        Math.fround(-tri[v] * data.metres),
        Math.fround(tri[v + 1] * data.metres),
        Math.fround(-tri[v + 2] * data.metres),
      ];
    });
    const [a, b, c] = points;
    const ab = b.map((coordinate, axis) => coordinate - a[axis]);
    const ac = c.map((coordinate, axis) => coordinate - a[axis]);
    const area = Math.hypot(
      ab[1] * ac[2] - ab[2] * ac[1],
      ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0],
    );
    if (!Number.isFinite(area) || area < 1e-8) continue;
    for (let j = 0; j < points.length; ++j) {
      const v = i + j * 7;
      const color = tri.slice(v + 3, v + 6).map(value => Math.round(value * 255));
      const vertex = [...points[j], ...color, tri[v + 6]];
      const key = vertex.join(',');
      let index = dedup.get(key);
      if (index === undefined) {
        index = vertices.length;
        dedup.set(key, index);
        vertices.push(vertex);
        points[j].forEach((value, axis) => {
          min[axis] = Math.min(min[axis], value);
          max[axis] = Math.max(max[axis], value);
        });
      }
      indices.push(index);
    }
  }
  if (indices.length > first) chunks.push([first, indices.length - first, ...min, ...max]);
}

const ground = new Map(['hard', 'grass', 'mud', 'sand'].map((name, i) => [name, i]));
const headerBytes = 56;
const bytes = Buffer.alloc(
  headerBytes + vertices.length * 16 + indices.length * 4 + chunks.length * 32 +
  data.samplesOut.length * 48 + data.groundSections.length * 8 + data.obstacles.length * 4 +
  data.sectors.length * 4 + data.gripPosts.length * 16,
);
let p = 0;
const uint = value => { bytes.writeUInt32LE(value, p); p += 4; };
const flt = value => {
  if (!Number.isFinite(value)) throw new Error('Non-finite course coordinate');
  bytes.writeFloatLE(value, p);
  p += 4;
};
for (const value of [
  0x3158434d, 1, bytes.length, vertices.length, indices.length, chunks.length,
  data.samplesOut.length, data.groundSections.length, data.obstacles.length,
  data.sectors.length, data.gripPosts.length,
]) uint(value);
for (const value of [data.lengthM, data.west.start, data.west.finish]) flt(value);
for (const [x, y, z, r, g, b, material] of vertices) {
  [x, y, z].forEach(flt);
  for (const component of [r, g, b, material]) bytes.writeUInt8(component, p++);
}
indices.forEach(uint);
for (const [first, count, ...bounds] of chunks) {
  uint(first);
  uint(count);
  bounds.forEach(flt);
}
data.samplesOut.forEach(sample => sample.forEach(flt));
for (const {start: distance, key} of data.groundSections) {
  flt(distance);
  uint(ground.get(key));
}
data.obstacles.forEach(flt);
data.sectors.forEach(([distance]) => flt(distance));
for (const {x, z, m, side} of data.gripPosts) {
  [-x * data.metres, -z * data.metres, m, side].forEach(flt);
}
if (p !== bytes.length) throw new Error('Internal course size mismatch');
if (check) {
  if (!readFileSync(output).equals(bytes)) throw new Error('Rebake ' + output);
} else {
  mkdirSync(dirname(output), {recursive: true});
  const temporary = output + '.' + process.pid + '.tmp';
  try {
    writeFileSync(temporary, bytes, {flag: 'wx'});
    renameSync(temporary, output);
  } finally {
    rmSync(temporary, {force: true});
  }
}
console.log(`${data.lengthM.toFixed(2)} m, ${data.obstacles.length} hurdles, ${data.gripPosts.length} grip posts, ${chunks.length} chunks`);
console.log(`${vertices.length} vertices, ${indices.length / 3} triangles, ${bytes.length} bytes`);
console.log('Source SHA-256:', createHash('sha256').update(html).digest('hex'));
console.log('Course SHA-256:', createHash('sha256').update(bytes).digest('hex'));
