import * as T from "three";
import jpeg from "jpeg-js";

const { sin, cos, sqrt, abs, exp, PI } = Math;
const { lerp, smoothstep, clamp } = T.MathUtils;
const hinge = 1.1;
const gillX = (i, y) =>
  0.48 + i * 0.102 + 0.19 * y + 0.065 * (1 - (y / 0.285) ** 2);

// Sample the same lateral projection on both sides. A reserved white strip
// lets teeth, eyes and fins use vertex colour in the same opaque draw.
const left = -2.35,
  span = 4.65,
  height = 1.2;
function pigmentation(species) {
  const width = 2048,
    rows = 512;
  const data = Buffer.alloc(width * rows * 4, 255);
  const random = T.MathUtils.seededRandom;
  random(329);
  const lattice = Float32Array.from({ length: 65536 }, () => random() - 0.5);
  function noise(x, y) {
    const ix = Math.floor(x),
      iy = Math.floor(y);
    const u = smoothstep(x - ix, 0, 1),
      v = smoothstep(y - iy, 0, 1);
    const at = (a, b) => lattice[(a & 255) + 256 * (b & 255)];
    return lerp(
      lerp(at(ix, iy), at(ix + 1, iy), u),
      lerp(at(ix, iy + 1), at(ix + 1, iy + 1), u),
      v,
    );
  }
  const scars = Array.from({ length: 40 }, () => [
    random() * 3.32 - 1.42,
    random() * 0.53 - 0.19,
    random() * 0.085 + 0.012,
    random() - 0.6,
  ]);
  for (let i = 0; i < width - 24; i++) {
    const x = left + (span * i) / width;
    const edge =
      -0.108 -
      0.095 * exp(-((x - 0.14) ** 2) / 0.45) +
      0.115 * smoothstep(-x, 1.1, 2.1) +
      0.038 * sin(x * 3.1) +
      0.096 * noise(x * 5, 2) +
      0.043 * noise(x * 24, 3) +
      0.014 * noise(x * 88, 1);
    const scratches = scars.filter(([cx, , len]) => abs(cx - x) < len);
    for (let j = 0; j < rows; j++) {
      const y = (0.5 - j / rows) * height;
      const n = noise(9 * x, 13 * y),
        fine = noise(62 * x, 77 * y);
      const line =
        edge +
        0.058 * noise(16 * x, 20 * y) +
        0.027 * fine +
        0.009 * noise(150 * x, 160 * y);
      const belly =
        species === "shark"
          ? smoothstep(line - y, -0.004, 0.003)
          : smoothstep(line * 0.54 - y, -0.13, 0.09);
      let shading =
        (random() - 0.5) * 16 +
        13 * n +
        12 * fine +
        14 * noise(x * 3, y * 4) +
        15 * noise(5 * x, 120 * y) * (1 - belly);
      const dorsal = smoothstep(y - 0.1 * x * x, -0.16, 0.5);
      const flank = 0.06 + 0.022 * sin(x * 2.7);
      shading -=
        9 * exp(-(((y - flank) / 0.006) ** 2)) * (1 - smoothstep(x, 0.3, 0.57));
      if (x > 0.32 && x < 1.08)
        for (let k = 0; k < 5; k++) {
          const d = (x - gillX(k, y)) / 0.023;
          shading +=
            (18 * exp(-((d - 1.1) ** 2)) - 36 * exp(-d * d)) *
            (1 - smoothstep(abs(y), 0.16, 0.295));
        }
      if (x > 1.3) {
        const eye = ((x - 1.59) / 0.102) ** 2 + ((y - 0.042) / 0.075) ** 2;
        if (species !== "hammerhead") shading -= 44 * exp(-eye);
        if (noise(x * 92, y * 110) > 0.32 && x > 1.73) shading -= 36;
      }
      for (const [cx, cy, len, slope] of scratches) {
        const dx = (x - cx) / len;
        const dy = (y - cy - slope * (x - cx) - dx * dx * 0.007) / 0.003;
        shading +=
          (40 * exp(-dy * dy) - 16 * exp(-((dy - 1) ** 2))) * (1 - dx * dx);
      }
      const offset = 4 * (i + j * width);
      for (let c = 0; c < 3; c++) {
        const back =
          species === "sawshark"
            ? lerp([184, 159, 112][c], [99, 85, 65][c], dorsal)
            : species === "bull"
            ? lerp([154, 148, 132][c], [82, 79, 71][c], dorsal)
            : species === "hammerhead"
              ? lerp([140, 157, 150][c], [68, 87, 86][c], dorsal)
              : lerp([123, 139, 145][c], [47, 62, 75][c], dorsal);
        data[offset + c] = clamp(
          lerp(back, [231, 227, 211][c], belly) + shading,
          0,
          255,
        );
      }
    }
  }
  return jpeg.encode({ width, height: rows, data }, 91).data;
}

// Embed the baked map using the exporter's binary buffer writer in Node.
export function bakeSkin(writer, species) {
  return {
    afterParse() {
      writer.pending.push(
        writer
          .processBufferViewImage(new Blob([pigmentation(species)]))
          .then((bufferView) => {
            const gltf = writer.json;
            gltf.images = [{ bufferView, mimeType: "image/jpeg" }];
            gltf.textures = [{ source: 0 }];
            gltf.materials[0].pbrMetallicRoughness.baseColorTexture = {
              index: 0,
            };
          }),
      );
    },
  };
}

export function makeShark(species) {
  const carpet = species === "wobbegong",
    thresher = species === "thresher",
    saw = species === "sawshark",
    bull = species === "bull",
    hammer = species === "hammerhead";
  const size = carpet ? 0.76 : thresher ? 0.73 : saw ? 0.62 : bull ? 0.65 : hammer ? 0.8 : 1;
  const depth = carpet ? 0.43 : thresher ? 0.83 : saw ? 0.57 : hammer ? 0.69 : bull ? 1.06 : 1;
  const beamScale = carpet ? 1.65 : thresher ? 0.82 : saw ? 0.72 : hammer ? 0.75 : bull ? 1.18 : 1;
  // Each head shares the jaw topology but differs in length and cross section.
  const snout = (x) =>
    x <= hinge
      ? x
      : hinge +
        (x - hinge) * (bull ? 0.84 - 0.18 * (x - hinge) : hammer ? 0.83 : 1);
  function shape(x, y, z) {
    const shoulder = smoothstep(x, -1.7, 0.45);
    return [
      snout(x) * size,
      y * size * lerp(1, depth, shoulder),
      z * size * lerp(1, beamScale, shoulder),
    ];
  }
  const vertices = [],
    colors = [],
    uv = [],
    indices = [],
    joints = [],
    weights = [];
  const bones = [];
  function bone(name, parent, x = 0, y = 0, z = 0) {
    const b = new T.Bone();
    b.name = name;
    b.position.set(
      ...(parent && parent === body
        ? shape(x, y, z)
        : [x * size, y * size, z * size]),
    );
    if (parent) parent.add(b);
    bones.push(b);
    return b;
  }
  const body = bone("Body");
  const jaw = bone("Jaw", body, hinge, -0.18);
  const stations = [0, -0.38, -0.76, -1.12, -1.47, -1.78, -2.03];
  const spine = [body];
  for (let i = 1; i < stations.length; i++)
    spine.push(
      bone(
        i === 6 ? "Tail" : "Spine" + i,
        spine[i - 1],
        stations[i] - stations[i - 1],
      ),
    );
  function weight(a, b = a, t = 0) {
    joints.push(
      t === 1 ? 0 : bones.indexOf(a),
      t === 0 ? 0 : bones.indexOf(b),
      0,
      0,
    );
    weights.push(1 - t, t, 0, 0);
  }
  function bind(x) {
    for (let i = 1; i < stations.length; i++) {
      const blend =
        (stations[i - 1] - x) / (stations[i - 1] - stations[i]) - 0.5;
      if (blend < 1) return weight(spine[i - 1], spine[i], Math.max(0, blend));
    }
    weight(spine.at(-1));
  }
  function vertex(x, y, z, color = null, skin = bind) {
    if (carpet && color === null) {
      // Broken saddles continue across the back and both cheeks.
      const band = sin(10 * x + 1.7 * sin(z * 13) + 0.6 * cos(24 * y));
      const spots = sin(37 * x + 11 * z) * cos(27 * z + 15 * y);
      color = new T.Color(0x584732).lerp(new T.Color(0xb1945d),
        smoothstep(band + 0.5 * spots, -0.5, 0.4));
      color.lerp(new T.Color(0xefd59c), smoothstep(abs(spots), 0.65, 0.92));
      color.lerp(new T.Color(0xead8b0), smoothstep(-y, 0.14, 0.29));
    }
    vertices.push(...shape(x, y, z));
    colors.push(...new T.Color(color ?? 0xffffff).toArray());
    if (color === null) uv.push((x - left) / span, 0.5 - y / height);
    else uv.push(0.994, 0.5);
    skin(x, y, z);
  }
  // Loft a sequence of cross-sections. All surfaces have outward winding.
  function patch(rows, cols, flip, point) {
    const base = vertices.length / 3;
    for (let i = 0; i <= rows; i++)
      for (let j = 0; j <= cols; j++) {
        point(i, j, i / rows, j / cols);
        if (!i || !j) continue;
        const a = base + (i - 1) * (cols + 1) + j - 1,
          b = a + cols + 1;
        if (flip) indices.push(a, a + 1, b, b, a + 1, b + 1);
        else indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
  }
  // [station, dorsal contour, ventral contour, half beam].
  const sections = [
    [-2.235, 0.041, 0.039, 0.001],
    [-2.2, 0.106, -0.07, 0.052],
    [-2.08, 0.14, -0.111, 0.088],
    [-1.94, 0.118, -0.098, 0.097],
    [-1.81, 0.1, -0.092, 0.116],
    [-1.6, 0.139, -0.143, 0.136],
    [-1.4, 0.182, -0.185, 0.151],
    [-1.1, 0.254, -0.263, 0.205],
    [-0.8, 0.325, -0.337, 0.257],
    [-0.5, 0.394, -0.41, 0.325],
    [-0.22, 0.456, -0.48, 0.382],
    [0.1, 0.505, -0.524, 0.438],
    [0.36, 0.517, -0.544, 0.465],
    [0.61, 0.488, -0.53, 0.47],
    [0.85, 0.442, -0.478, 0.445],
    [hinge, 0.375, -0.405, 0.397],
  ];
  const contour = new T.CatmullRomCurve3(
    sections.map(([x, top, bottom]) => new T.Vector3(x, top, bottom)),
  );
  const beam = new T.CatmullRomCurve3(
    sections.map(([x, , , z]) => new T.Vector3(x, z, 0)),
  );
  const slices = Array.from({ length: 61 }, (_, i) => {
    const { x, y, z } = contour.getPoint(i / 60);
    return [x, y, z, beam.getPoint(i / 60).y];
  });
  const girth = (y, top = 0.375, bottom = -0.405) =>
    sqrt(Math.max(0, 1 - ((2 * y - top - bottom) / (top - bottom)) ** 2));
  function hullWidth(x, y) {
    const k = slices.findIndex(([station]) => station >= x);
    const a = slices[k - 1],
      b = slices[k];
    const [, top, bottom, width] = a.map((p, i) =>
      lerp(p, b[i], (x - a[0]) / (b[0] - a[0])),
    );
    return width * girth(y, top, bottom);
  }
  // Head sections run around the snout from the cheek to the midline.
  // [height at cheek, forward extent, height on centreline].
  const crown = [
    [0.375, 0, 0.375],
    [0.365, 0.105, 0.36],
    [0.339, 0.213, 0.325],
    [0.297, 0.333, 0.286],
    [0.245, 0.452, 0.232],
    [0.183, 0.573, 0.179],
    [0.117, 0.708, 0.128],
    [0.057, 0.833, 0.082],
    [0.016, 0.932, 0.04],
    [-0.016, 0.984, 0.002],
    [-0.05, 0.994, -0.039],
    [-0.084, 0.96, -0.073],
    [-0.115, 0.897, -0.092],
    [-0.147, 0.82, -0.103],
    [-0.17, 0.77, -0.117],
    [-0.18, 0.755, -0.126],
  ];
  const chin = [
    [-0.18, 0.741, -0.151],
    [-0.194, 0.75, -0.16],
    [-0.21, 0.747, -0.181],
    [-0.236, 0.713, -0.213],
    [-0.272, 0.653, -0.25],
    [-0.308, 0.569, -0.287],
    [-0.34, 0.476, -0.317],
    [-0.368, 0.363, -0.35],
    [-0.39, 0.221, -0.381],
    [-0.402, 0.102, -0.4],
    [-0.405, 0, -0.405],
  ];
  const levels = [...crown, ...chin.slice(1)];
  const jawSkin = (x) => weight(body, jaw, smoothstep(x, hinge, hinge + 0.13));
  function face([y, len, end], t, side) {
    const a = (t * PI) / 2;
    return [
      hinge + len * sin(a),
      lerp(y, end, sin(a) ** 2),
      side * 0.397 * girth(y) * cos(a) * (1 + (bull ? 0.025 : -0.09) * sin(a)),
    ];
  }
  for (const s of [-1, 1]) {
    patch(slices.length - 1, levels.length - 1, s === 1, (i, j) => {
      const [x, top, bottom, width] = slices[i];
      const y = lerp(bottom, top, (levels[j][0] + 0.405) / 0.78);
      const keel =
        (hammer || bull ? 0.18 : 1) *
        exp(-(((x + 1.79) / 0.34) ** 2) - (y / 0.034) ** 2) *
        0.071;
      vertex(x, y, s * (width * girth(y, top, bottom) + keel));
    });
    for (const rows of [crown, chin]) {
      const lower = rows === chin;
      const skin = lower ? jawSkin : bind;
      patch(rows.length - 1, 24, s === -1, (i, j, u, t) =>
        vertex(...face(rows[i], t, s), null, skin),
      );
      const rim = lower ? chin[0] : crown.at(-1);
      const sign = lower ? -1 : 1;
      function mouth(t, f) {
        const [x, y, z] = face(rim, t, s);
        return [
          lerp(hinge - 0.02, x, f),
          lerp(-0.18 + sign * 0.16, y, f),
          z * f,
        ];
      }
      const gum = [
        0x190f16, 0x33161c, 0x5c2726, 0x9d5351, 0xc17e71, 0xe3b4a1, 0xd4b4a2,
      ];
      const rings = [0, 0.35, 0.72, 0.88, 0.94, 0.98, 1];
      patch(rings.length - 1, 24, s === sign, (i, j, u, t) =>
        vertex(...mouth(t, rings[i]), gum[i], skin),
      );
      // Broad triangular crowns with a second smaller row in the gum.
      for (let row = 0; row < 2; row++)
        for (let k = 0; k < 14; k++) {
          const t = 1 - (k + 0.5 + row * 0.43) / 14;
          const f = 0.965 - row * 0.073;
          const n = 0.034 - row * 0.007;
          const [x, y, z] = mouth(t, f);
          const h = (0.032 + 0.046 * t) * (1 - row * 0.31) * (lower ? 0.8 : 1);
          const tooth = [
            mouth(t - n, f),
            mouth(t + n, f),
            mouth(t, f - 0.038),
            [x - 0.014, y - sign * h, z * 0.977],
          ];
          const first = vertices.length / 3;
          for (const [i, p] of tooth.entries())
            vertex(...p, i === 3 ? 0xfffdf1 : 0xddcdb3, skin);
          for (let l = 0; l < 3; l++) {
            const a = first + l,
              b = first + ((l + 1) % 3);
            if (s !== sign) indices.push(a, b, first + 3);
            else indices.push(b, a, first + 3);
          }
        }
    }
    // Soft tissue between jaws. Blend the web from skull to mandible.
    patch(6, 8, s < 0, (i, j, u, t) => {
      const a = face(crown.at(-1), t * 0.24, s);
      const b = face(chin[0], t * 0.24, s);
      const x = lerp(a[0], b[0], u) - 0.004;
      vertex(
        x,
        lerp(a[1], b[1], u),
        lerp(a[2], b[2], u) * (1 - 0.05 * sin(PI * u)),
        new T.Color(0xccaca1).lerp(new T.Color(0x642e30), t),
        () => weight(body, jaw, u * smoothstep(x, hinge, hinge + 0.13)),
      );
    });
    // Tapered ridges and crevices follow the flank.
    for (let k = 0; k < 5; k++) {
      const shades = [
        0x687a80, 0x414c52, 0x1e2025, 0x463c3d, 0x839295, 0x899a9d,
      ];
      patch(16, 5, s === 1, (i, j, u, t) => {
        const y = lerp(-0.198 + k * 0.008, 0.205 + k * 0.009, u);
        const x = gillX(k, y) + (t - 0.5) * 0.043 * sin(PI * u) ** 0.65;
        const bulge = [-0.003, 0.005, 0.006, 0.008, 0.013, -0.002][j];
        vertex(x, y, s * (hullWidth(x, y) + bulge * sin(PI * u)), shades[j]);
      });
    }
    function oval(point, rx, ry, rz, color, rotation) {
      patch(10, 18, true, (i, j, u, v) => {
        const a = u * PI,
          b = v * PI * 2;
        const p = new T.Vector3(
          rx * sin(a) * cos(b),
          ry * cos(a),
          rz * sin(a) * sin(b),
        );
        p.applyAxisAngle(new T.Vector3(0, 1, 0), s * rotation);
        vertex(p.x + point[0], p.y + point[1], p.z + point[2], color);
      });
    }
    // A single concentric, convex cornea. Colour and glint are painted into
    // this surface so no overlapping globes can appear at grazing angles.
    function eyeAt([x, y, z], yaw, radius) {
      const centre = new T.Vector3(x, y, z);
      const normal = new T.Vector3(sin(yaw), 0, s * cos(yaw));
      const across = new T.Vector3(cos(yaw), 0, -s * sin(yaw));
      patch(12, 26, s < 0, (i, j, r, t) => {
        const u = r * cos(2 * PI * t),
          v = r * sin(2 * PI * t);
        const point = centre.clone().addScaledVector(across, radius * u);
        point.y += radius * v;
        point.addScaledVector(normal, radius * (0.42 - 0.67 * r * r));
        const iris = new T.Color(0x04080b).lerp(
          new T.Color(0x253139),
          smoothstep(r, 0.5, 0.75),
        );
        iris.lerp(
          new T.Color(0xdce9ec),
          smoothstep(0.15 - Math.hypot(u - 0.24, v - 0.31), 0, 0.14),
        );
        vertex(point.x, point.y, point.z, iris);
      });
    }
    if (carpet) {
      eyeAt(face(crown[5], 0.37, s), 0.35, 0.062);
      // Forked dermal tassels follow the curved lip around each cheek.
      for (let k = 0; k < 13; k++) {
        const t = (k + 0.5) / 13;
        const [x, y, z] = face(crown[11], t, s);
        const length = 0.12 + 0.055 * cos(k * 2.4);
        for (const fork of [-1, 1]) {
          patch(7, 7, false, (i, j, u, v) => {
            const spread = fork * 0.038 * smoothstep(u, 0.36, 1);
            const radius = 0.024 * (1 - u);
            vertex(x + length * t * u + radius * cos(2 * PI * v) - spread * (1 - t),
              y - 0.14 * u, z + s * (length * (1 - t) * u + spread * t) + radius * sin(2 * PI * v),
              k % 2 ? 0xc3a369 : 0x846939);
          });
        }
      }
    } else if (hammer) {
      // Swept cephalofoil. Cross sections flatten out from the cheek to the
      // curved leading edge and thicken again around the lateral eye sockets.
      const foil = [
        [0, 2.079, 1.314, 0.142],
        [0.16, 2.135, 1.303, 0.135],
        [0.31, 2.124, 1.314, 0.12],
        [0.43, 2.117, 1.391, 0.109],
        [0.54, 2.091, 1.519, 0.093],
        [0.67, 2.05, 1.566, 0.082],
        [0.79, 2.018, 1.575, 0.076],
        [0.91, 1.972, 1.536, 0.081],
        [1.045, 1.945, 1.437, 0.089],
        [1.124, 1.923, 1.387, 0.098],
        [1.184, 1.873, 1.443, 0.101],
        [1.215, 1.817, 1.562, 0.09],
        [1.235, 1.755, 1.667, 0.052],
        [1.241, 1.716, 1.715, 0.001],
      ];
      patch(foil.length - 1, 30, s > 0, (i, j, u, t) => {
        const [width, front, back, r] = foil[i];
        const angle = t * PI * 2;
        const x = lerp(back, front, 0.5 + 0.5 * cos(angle));
        const y = 0.013 + r * sin(angle) * (1 + 0.25 * cos(angle));
        const c = new T.Color(0x637978).lerp(
          new T.Color(0xe4e1d3),
          smoothstep(-sin(angle), -0.23, 0.48),
        );
        c.multiplyScalar(0.96 + 0.065 * sin(53 * x + 14 * width));
        vertex(x, y, width * s, c);
      });
      eyeAt([1.764, 0.023, 1.234 * s], 0.18, 0.065);
      oval([1.954, -0.004, 0.923 * s], 0.021, 0.014, 0.078, 0x354549, 0);
    } else {
      eyeAt(face(crown[7], 0.4, s), 0.36, bull ? 0.041 : 0.055);
      oval(face(crown[11], 0.66, s), 0.046, 0.011, 0.014, 0x2e3332, 0.63);
    }
  }
  if (saw) {
    // The rostrum belongs to the skull, independent of the animated lower jaw.
    const widthAt = (t) => 0.205 - 0.144 * t;
    patch(36, 24, true, (i, j, t, v) => {
      const angle = 2 * PI * v;
      const taper = sqrt(1 - smoothstep(t, 0.96, 1));
      const color = new T.Color(0xe5d6b1).lerp(
        new T.Color(0x826842), smoothstep(cos(angle), -0.5, 0.5),
      );
      vertex(1.86 + t * 1.86, -0.035 + (0.079 - t * 0.05) * cos(angle) * taper,
        widthAt(t) * sin(angle) * taper, color);
    });
    for (const side of [-1, 1]) {
      for (let k = 0; k < 27; k++) {
        const t = 0.085 + k * 0.034;
        const length = (k % 2 ? 0.076 : 0.135) * (1 - 0.33 * t);
        patch(4, 8, side < 0, (i, j, u, v) => {
          const angle = 2 * PI * v;
          const radius = 0.023 * (1 - u);
          vertex(1.86 + t * 1.86 + radius * cos(angle) - 0.029 * u * u,
            -0.035 + radius * sin(angle),
            side * (widthAt(t) - 0.012 + length * u), 0xffedc1);
        });
      }
      patch(18, 8, false, (i, j, u, v) => {
        const angle = 2 * PI * v;
        const radius = 0.018 * (1 - u);
        vertex(2.68 - 0.32 * u * u + radius * cos(angle),
          -0.055 - 0.4 * u, side * (0.1 + 0.12 * u) + radius * sin(angle), 0xd7b984);
      });
    }
  }
  // Airfoil cross sections. Rows specify span, leading and trailing edges,
  // thickness and (for paired fins) droop.
  function fin(profile, direction, paired = false, skin = bind) {
    const n = 16;
    patch(
      profile.length - 1,
      n,
      paired ? direction > 0 : direction < 0,
      (i, j, u, v) => {
        const [r, front, back, thick, dip] = profile[i];
        const x = lerp(back, front, (1 + cos(2 * PI * v)) / 2);
        const h = sin(2 * PI * v) * thick * (1 + 0.37 * cos(2 * PI * v));
        let color = new T.Color(
          bull ? 0x918a7a : hammer ? 0x788985 : 0x697d86,
        ).lerp(new T.Color(bull ? 0x534e49 : 0x33404a), u * 0.89);
        if (paired && j > 8)
          color.lerp(new T.Color(0xe4e1d3), 1 - smoothstep(u, 0.45, 0.83));
        if (!paired && direction < 0 && r < 0.6)
          color.lerp(new T.Color(0xdbdad1), 0.45 * (1 - u));
        if (carpet) color.set(0x80663d).lerp(new T.Color(0xd8bc80), 0.5 + 0.48 * sin(17 * x + 12 * r));
        if (paired) {
          color.lerp(new T.Color(0x89979b), 0.73 * (1 - smoothstep(u, 0, 0.4)));
          const width =
            r * (carpet ? 0.56 : 1) *
            (1 - (bull ? 0.31 : hammer ? 0.25 : 0) * smoothstep(r, 0.38, 1.38));
          vertex(x, dip + h, width * direction, color, skin);
        } else vertex(x, r * direction, h, color, skin);
      },
    );
  }
  fin(
    hammer
      ? [
          [0.34, 0.28, -0.48, 0.088],
          [0.49, 0.245, -0.428, 0.079],
          [0.63, 0.196, -0.298, 0.066],
          [0.88, 0.119, -0.217, 0.052],
          [1.132, 0.005, -0.186, 0.042],
          [1.38, -0.137, -0.233, 0.03],
          [1.53, -0.253, -0.31, 0.019],
          [1.586, -0.324, -0.326, 0],
        ]
      : bull
        ? [
            [0.35, 0.51, -0.296, 0.115],
            [0.466, 0.45, -0.245, 0.11],
            [0.63, 0.314, -0.169, 0.086],
            [0.78, 0.154, -0.15, 0.064],
            [0.871, 0.031, -0.162, 0.041],
            [0.917, -0.078, -0.15, 0.022],
            [0.92, -0.121, -0.122, 0],
          ]
        : [
            [0.35, 0.227, -0.509, 0.102],
            [0.458, 0.149, -0.471, 0.086],
            [0.524, 0.083, -0.368, 0.074],
            [0.608, 0.025, -0.327, 0.059],
            [0.727, -0.067, -0.322, 0.045],
            [0.838, -0.173, -0.345, 0.033],
            [0.92, -0.27, -0.366, 0.022],
            [0.966, -0.339, -0.382, 0.01],
            [0.973, -0.375, -0.376, 0],
          ],
    1,
  );
  fin(
    [
      [0.078, -1.23, -1.61, 0.043],
      [0.17, -1.316, -1.526, 0.031],
      [0.23, -1.394, -1.485, 0.02],
      [0.256, -1.466, -1.467, 0],
    ],
    1,
  );
  fin(
    [
      [0.07, -1.33, -1.66, 0.044],
      [0.139, -1.393, -1.574, 0.031],
      [0.208, -1.478, -1.525, 0.012],
      [0.22, -1.519, -1.52, 0],
    ],
    -1,
  );
  const flukes = [
    [
      [-0.04, -1.907, -2.323, 0.061],
      [0.08, -1.915, -2.28, 0.071],
      [0.19, -1.991, -2.275, 0.061],
      [0.324, -2.081, -2.337, 0.047],
      [0.5, -2.219, -2.416, 0.036],
      [0.699, -2.394, -2.526, 0.027],
      [0.733, -2.426, -2.528, 0.024],
      [0.756, -2.451, -2.513, 0.021],
      [0.779, -2.476, -2.558, 0.016],
      [0.847, -2.556, -2.591, 0.008],
      [0.862, -2.581, -2.582, 0],
    ],
    [
      [-0.04, -1.925, -2.283, 0.067],
      [0.082, -1.928, -2.328, 0.065],
      [0.168, -1.971, -2.31, 0.056],
      [0.275, -2.051, -2.312, 0.043],
      [0.42, -2.162, -2.361, 0.038],
      [0.564, -2.303, -2.425, 0.024],
      [0.637, -2.398, -2.452, 0.015],
      [0.661, -2.445, -2.446, 0],
    ],
  ];
  for (const s of [-1, 1]) {
    const lobe = flukes[s === 1 ? 0 : 1].map(([y, front, back, r]) => {
      if (thresher && s > 0) {
        const rise = Math.max(y, 0);
        const sweep = 2.45 * rise + 0.5 * rise * rise;
        return [y * 2.15, front - sweep, back - sweep - 0.18 * sin(PI * rise / 0.862), r];
      }
      if (!bull && !hammer) return [y, front, back, r];
      const sweep = Math.max(0, y) * (s > 0 ? (hammer ? 0.74 : 0.46) : 0.21);
      const flare =
        (s > 0 ? 0.127 : 0.052) *
        sin((PI * Math.max(0, y)) / (s > 0 ? 0.862 : 0.661));
      return [
        y * (s > 0 ? 0.93 : 0.67),
        front - sweep,
        back - sweep - flare,
        r,
      ];
    });
    fin(lobe, s, false, () => weight(spine.at(-1)));
    const wing = bone(
      "Pectoral" + (s === 1 ? "L" : "R"),
      body,
      0.27,
      -0.208,
      s * 0.38,
    );
    fin(
      [
        [0.305, 0.56, -0.169, 0.087, -0.205],
        [0.407, 0.509, -0.18, 0.071, -0.214],
        [0.531, 0.424, -0.138, 0.061, -0.251],
        [0.654, 0.318, -0.166, 0.066, -0.293],
        [0.842, 0.132, -0.246, 0.051, -0.362],
        [1.028, -0.078, -0.368, 0.038, -0.452],
        [1.207, -0.309, -0.493, 0.03, -0.562],
        [1.285, -0.443, -0.549, 0.018, -0.628],
        [1.319, -0.527, -0.561, 0.009, -0.662],
        [1.322, -0.552, -0.553, 0, -0.669],
      ],
      s,
      true,
      (x, y, z) => weight(body, wing, smoothstep(abs(z), 0.34, 0.66)),
    );
    fin(
      [
        [0.066, -0.638, -1.062, 0.07, -0.241],
        [0.17, -0.744, -1.048, 0.052, -0.288],
        [0.263, -0.877, -1.059, 0.031, -0.331],
        [0.325, -1.039, -1.04, 0, -0.369],
      ],
      s,
      true,
    );
  }
  const geo = new T.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.setAttribute(
    "color",
    new T.Uint8BufferAttribute(
      colors.map((v) => Math.round(v * 255)),
      3,
      true,
    ),
  );
  geo.setAttribute("skinIndex", new T.Uint16BufferAttribute(joints, 4));
  geo.setAttribute("skinWeight", new T.Float32BufferAttribute(weights, 4));
  geo.computeVertexNormals();
  // Smooth normals across shared patch edges (including the midline).
  const seam = new Map();
  const normals = geo.attributes.normal;
  const keys = [];
  for (let i = 0; i < normals.count; i++) {
    const key = vertices
      .slice(i * 3, i * 3 + 3)
      .map((v) => Math.round(v * 1e5))
      .join();
    keys.push(key);
    if (!seam.has(key)) seam.set(key, new T.Vector3());
    seam.get(key).add(new T.Vector3().fromBufferAttribute(normals, i));
  }
  keys.forEach((key, i) => {
    const normal = seam.get(key).normalize();
    if (normal.lengthSq() < 0.5) normal.set(0, 1, 0);
    normals.setXYZ(i, normal.x, normal.y, normal.z);
  });
  const shark = new T.Scene();
  const mesh = new T.SkinnedMesh(
    geo,
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.48 }),
  );
  mesh.name = carpet ? "Wobbegong" : thresher ? "ThresherShark" : saw ? "SawShark" : bull ? "BullShark" : hammer ? "Hammerhead" : "GreatWhite";
  mesh.userData.bitePoint = shape(1.76, -0.153, 0);
  shark.add(mesh, body);
  shark.updateMatrixWorld(true);
  mesh.bind(new T.Skeleton(bones));
  console.log(
    mesh.name,
    indices.length / 3,
    "triangles,",
    bones.length,
    "joints",
  );
  function motion(name, duration, strength) {
    const times = Array.from({ length: 41 }, (_, i) => (duration * i) / 40);
    const tracks = [];
    for (const b of bones) {
      const samples = times.flatMap((time) => {
        const t = time / duration,
          phase = t * 2 * PI;
        const i = spine.indexOf(b);
        const q = new T.Euler();
        if (b === body) {
          q.set(
            0.033 * sin(phase + 0.7),
            -0.058 * strength * sin(phase),
            0.012 * sin(2 * phase),
          );
          if (name === "Bite") q.z += 0.24 * sin(PI * smoothstep(t, 0, 0.49));
        } else if (b === jaw) {
          q.z = -0.072 - 0.037 * (1 - cos(phase));
          if (name === "Dash") q.z -= 0.14 * sin(PI * t);
          if (name === "Bite")
            q.z =
              -0.048 -
              0.73 * smoothstep(t, 0, 0.24) * (1 - smoothstep(t, 0.29, 0.4)) +
              0.09 * sin(PI * smoothstep(t, 0.37, 0.52));
        } else if (i > 0) {
          q.y =
            [0, 0.05, 0.083, 0.117, 0.146, 0.175, 0.275][i] *
            strength *
            sin(phase - i * 0.72);
        } else {
          const side = Math.sign(b.position.z);
          q.x = 0.047 * sin(phase + side * 0.8) + side * 0.023 * sin(phase * 2);
          q.y = side * (0.024 + 0.022 * cos(phase));
        }
        if (name === "Whip" && i >= 0) {
          // A slow wind-up travels down the spine before the blade snaps overhead.
          const delay = i * 0.017;
          const wind = smoothstep(t, 0, 0.19) * (1 - smoothstep(t, 0.2 + delay, 0.395));
          const snap = smoothstep(t, 0.19 + delay, 0.4) * (1 - smoothstep(t, 0.42 + delay, 0.82));
          const recoil = sin(PI * smoothstep(t, 0.63 + delay, 1));
          q.set(0, 0, [0.12, 0.08, 0.1, 0.14, 0.18, 0.22, 0.38][i] *
            (wind + 0.36 * recoil) - [0.14, 0.08, 0.09, 0.13, 0.18, 0.21, 1.76][i] * snap);
        }
        return new T.Quaternion().setFromEuler(q).toArray();
      });
      tracks.push(
        new T.QuaternionKeyframeTrack(b.name + ".quaternion", times, samples),
      );
    }
    return new T.AnimationClip(name, duration, tracks);
  }
  return {
    shark,
    clips: [
      motion(
        "Swim",
        hammer ? 2.16 : bull ? 1.95 : 2.4,
        hammer ? 1.14 : bull ? 0.92 : 1,
      ),
      motion("Dash", 1.3, 1.42),
      motion("Bite", 1, 0.97),
      ...(thresher ? [motion("Whip", 1, 1)] : []),
    ],
  };
}
