import * as T from "three";
import {
  mergeGeometries,
  mergeVertices,
  toCreasedNormals,
} from "three/addons/utils/BufferGeometryUtils.js";

// Digitized side profile from IMG_0453, normalized to 1320px across. A
// third coordinate rounds the corner toward its two neighbouring vertices.
function profile(corners) {
  const shape = new T.Shape();
  const vertices = corners.map(([x, y]) => new T.Vector2(x, -y));
  for (const [i, p] of vertices.entries()) {
    const radius = corners[i][2] ?? 0;
    function toward(q) {
      return p.clone().lerp(q, Math.min(0.49, radius / p.distanceTo(q)));
    }
    const a = toward(vertices.at(i - 1));
    const b = toward(vertices[(i + 1) % vertices.length]);
    if (i === 0) shape.moveTo(a.x, a.y);
    else shape.lineTo(a.x, a.y);
    if (radius) shape.quadraticCurveTo(p.x, p.y, b.x, b.y);
  }
  shape.closePath();
  return shape;
}
function mold(path, width, bevel) {
  const shape = profile(path);
  const g = new T.ExtrudeGeometry(shape, {
    depth: width - 2 * bevel,
    bevelEnabled: bevel > 0,
    bevelSegments: bevel > 1 ? 3 : 2,
    bevelSize: bevel,
    bevelThickness: bevel,
    curveSegments: 3,
  });
  return g.translate(0, 0, bevel - width / 2);
}
function rect(x, y, w, h, r) {
  return [
    [x - w / 2, y - h / 2, r],
    [x + w / 2, y - h / 2, r],
    [x + w / 2, y + h / 2, r],
    [x - w / 2, y + h / 2, r],
  ];
}
function lathe(path, segments = 36) {
  const g = new T.LatheGeometry(
    path.map(([r, y]) => new T.Vector2(r, y)),
    segments,
  );
  g.deleteAttribute("uv");
  return g;
}
function surface(name, color, roughness, options = {}) {
  const material = new T.MeshStandardMaterial({ color, roughness, ...options });
  material.name = name;
  return material;
}
function part(parent, name, geometry, material) {
  const mesh = new T.Mesh(geometry, material);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

const purple = 0xb138ab,
  shade = 0x9d2fa0,
  dark = 0x681779,
  lime = 0xb3f114;
const magX = 697,
  floor = 470,
  pitch = 16.5,
  capacity = 10;
const colors = [
  0x2872db, 0x296bdd, 0x19d279, 0xffd126, 0xffde14, 0xffd51d, 0x21d274,
  0x2872db, 0xffdb14, 0x21d274,
];
// Estimated scale. The photographs give proportions, no measured length.
const scale = 0.00029;
const units = (x, y, z = 0) => [
  (x - 635) * scale,
  (621 - y) * scale,
  z * scale,
];

// Subdivide large flat triangles before bowing the injection-molded surfaces.
function sculpt(geometry, warp) {
  const pos = geometry.attributes.position;
  const vertices = [],
    normals = [];
  const normal = geometry.attributes.normal;
  function triangle(a, b, c) {
    const ab = a.p.distanceToSquared(b.p),
      bc = b.p.distanceToSquared(c.p),
      ca = c.p.distanceToSquared(a.p);
    const longest = Math.max(ab, bc, ca);
    if (longest < 70 * 70) {
      // Transform normals by the inverse transpose of the local stretch,
      // preserving smooth highlights across long, narrow bevel triangles.
      for (const {
        p: { x, y, z },
        n,
      } of [a, b, c]) {
        const stretch = warp(x, -y);
        const dx = (warp(x + 0.1, -y) - warp(x - 0.1, -y)) * 5;
        const dy = (warp(x, -y - 0.1) - warp(x, -y + 0.1)) * 5;
        const nz = n.z / stretch;
        vertices.push(x, y, z * stretch);
        normals.push(
          ...new T.Vector3(n.x - z * dx * nz, n.y - z * dy * nz, nz)
            .normalize()
            .toArray(),
        );
      }
      return;
    }
    if (longest === bc) [a, b, c] = [b, c, a];
    else if (longest === ca) [a, b, c] = [c, a, b];
    const mid = {
      p: a.p.clone().lerp(b.p, 0.5),
      n: a.n.clone().lerp(b.n, 0.5),
    };
    triangle(a, mid, c);
    triangle(mid, b, c);
  }
  for (let i = 0; i < pos.count; i += 3) {
    triangle(
      ...[i, i + 1, i + 2].map((j) => ({
        p: new T.Vector3().fromBufferAttribute(pos, j),
        n: new T.Vector3().fromBufferAttribute(normal, j),
      })),
    );
  }
  return new T.BufferGeometry()
    .setAttribute("position", new T.Float32BufferAttribute(vertices, 3))
    .setAttribute("normal", new T.Float32BufferAttribute(normals, 3));
}

export function makePistol() {
  const root = new T.Group();
  root.name = "DiscPistol";
  const pieces = [];
  function add(color, geometry, x = 0, y = 0, z = 0, warp) {
    let g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.deleteAttribute("uv");
    g.translate(x, -y, z);
    g = toCreasedNormals(g, Math.PI * 0.27);
    if (warp) g = sculpt(g, warp);
    const tint = new T.Color(color);
    const attr = new T.BufferAttribute(
      new Float32Array(g.attributes.position.count * 3),
      3,
    );
    for (let i = 0; i < attr.count; i++) attr.setXYZ(i, tint.r, tint.g, tint.b);
    g.setAttribute("color", attr);
    pieces.push(g);
  }
  function body(x, y) {
    return (
      1 -
      0.13 * ((y - 539) / 73) ** 2 -
      0.08 * ((x - 588) / 235) ** 2 -
      0.22 * Math.max(0, (x - 670) / 252) ** 2
    );
  }
  function panel(path, width, bevel, color = purple) {
    add(color, mold(path, width, bevel), 0, 0, 0, body);
  }
  // The aft shell has two inset facets and a stepped seam beneath the
  // swept side panels. Both halves taper smoothly toward the open slot.
  panel(
    [
      [400, 544, 6],
      [438, 500, 16],
      [502, 482, 16],
      [749, 505, 14],
      [766, 560, 5],
      [862, 572, 6],
      [879, 594, 8],
      [838, 604, 15],
      [737, 611, 35],
      [579, 611, 34],
      [430, 589, 12],
    ],
    167,
    8,
    shade,
  );
  panel(
    [
      [385, 543, 5],
      [428, 488, 12],
      [518, 482, 18],
      [512, 533, 6],
      [435, 542, 4],
    ],
    178,
    4,
  );
  panel(
    [
      [410, 578, 6],
      [437, 539, 4],
      [525, 532, 5],
      [491, 578, 3],
    ],
    183,
    3,
    0xa336b6,
  );
  panel(
    [
      [494, 578, 3],
      [520, 538, 3],
      [572, 532, 4],
      [572, 581, 4],
    ],
    178,
    3,
    0x9d33ae,
  );
  panel(
    [
      [447, 536, 7],
      [480, 479, 9],
      [576, 476, 21],
      [701, 482, 24],
      [810, 493, 29],
      [898, 506, 17],
      [914, 524, 6],
      [772, 524, 2],
      [772, 560, 2],
      [906, 560, 5],
      [878, 590, 9],
      [582, 590, 10],
      [544, 536, 6],
    ],
    196,
    6,
  );
  // Dark interior between the two jaws of the toy.
  add(0x38113f, mold(rect(775, 542, 10, 26, 2), 172, 2));
  add(0x531965, mold(rect(837, 529, 130, 2, 1), 123, 0.55));
  add(0x531965, mold(rect(837, 555, 130, 2, 1), 123, 0.55));
  // Swept grip with a palm swell, inset ridges and a smoothly curved heel.
  function grip(x, y) {
    const center = 531 - 94 * T.MathUtils.smoothstep(y, 600, 885);
    return (
      1 - 0.19 * ((x - center) / 100) ** 2 + 0.1 * Math.cos((y - 862) * 0.015)
    );
  }
  function handle(path, width, bevel, color = purple) {
    add(color, mold(path, width, bevel), 0, 0, 0, grip);
  }
  handle(
    [
      [423, 584, 6],
      [604, 580, 11],
      [563, 670, 20],
      [557, 721, 21],
      [537, 771, 15],
      [512, 870, 27],
      [518, 923, 19],
      [493, 954, 12],
      [384, 936, 16],
      [356, 897, 16],
      [370, 825, 30],
      [413, 746, 20],
      [456, 661, 23],
      [461, 616, 14],
    ],
    122,
    10,
    0xa337aa,
  );
  handle(
    [
      [560, 726, 8],
      [560, 742, 8],
      [519, 756, 24],
      [467, 793, 22],
      [442, 836, 24],
      [438, 887, 22],
      [465, 954, 18],
      [378, 944, 20],
      [352, 898, 27],
      [357, 846, 27],
      [385, 786, 20],
      [447, 751, 30],
      [525, 729, 30],
    ],
    134,
    5,
  );
  // Curved front strap and bridge around the trigger recess.
  add(
    purple,
    mold(
      [
        [742, 611, 4],
        [814, 607, 7],
        [791, 661, 21],
        [754, 723, 8],
        [729, 723, 4],
        [756, 684, 16],
        [771, 642, 19],
        [765, 628, 7],
      ],
      51,
      3,
    ),
  );
  add(
    0xb138ab,
    mold(
      [
        [467, 713, 12],
        [532, 725, 12],
        [750, 724, 7],
        [736, 741, 8],
        [554, 744, 18],
        [505, 775, 12],
      ],
      62,
      4,
    ),
  );
  for (const [i, edge] of [
    [0, 540],
    [1, 525],
    [2, 517],
    [3, 443],
  ]) {
    const y = 617 + i * 33,
      x = [463, 458, 439, 420][i];
    handle(
      [
        [x, y - 3, 3],
        [edge - 7, y + 11 - i * 4, 4],
        [edge, y + 17 - i * 4, 5],
        [edge - 4, y + 22 - i * 4, 5],
        [x - 5, y + 15, 4],
      ],
      128,
      2,
      0xaa36ab,
    );
  }
  // Lime trigger with raised borders on both sides.
  add(
    0x8ad117,
    mold(
      [
        [565, 645, 2],
        [654, 645, 2],
        [661, 624, 2],
        [691, 624, 3],
        [679, 657, 9],
        [680, 684, 10],
        [687, 713, 4],
        [660, 713, 3],
        [643, 678, 3],
        [566, 678, 4],
      ],
      46,
      2,
    ),
  );
  const trigger = [
    [639, 652, 3],
    [660, 652, 2],
    [665, 633, 2],
    [681, 633, 2],
    [675, 661, 9],
    [677, 685, 8],
    [684, 708, 2],
    [665, 708, 2],
    [648, 673, 2],
    [639, 673, 2],
  ];
  add(lime, mold(trigger, 50, 5));
  add(0x86bf12, mold(trigger, 52, 1.3));
  add(lime, mold(rect(684, 628, 42, 6, 2), 52, 1.5));
  add(lime, mold(rect(683, 713, 40, 5, 2), 48, 1.2));
  add(lime, mold(rect(675, 618, 25, 11, 2), 34, 1));
  // The cap hinge is forked and has a hollow waist in side view.
  add(
    purple,
    mold(
      [
        [560, 469, 5],
        [571, 444, 8],
        [578, 415, 12],
        [575, 390, 10],
        [559, 365, 7],
        [566, 326, 4],
        [604, 326, 3],
        [604, 483, 4],
      ],
      72,
      4,
    ),
  );
  for (const s of [-1, 1]) {
    add(
      purple,
      mold(
        [
          [560, 364, 4],
          [568, 302, 5],
          [593, 302, 5],
          [594, 320, 3],
          [604, 321, 3],
          [604, 370, 9],
        ],
        17,
        3,
      ),
      0,
      0,
      29 * s,
    );
  }
  const firstLidPiece = pieces.length;
  add(lime, mold(rect(598, 301, 62, 18, 6), 34, 3));
  add(lime, mold(rect(787, 300, 25, 6, 3), 19, 2));
  // Concentric moulding ridges and a central window over the stack.
  const top = floor - pitch * capacity - 10;
  add(
    lime,
    lathe(
      [
        [45, -10],
        [90, -10],
        [93, -8],
        [93, 8],
        [91, 10],
        [81, 10],
        [79, 9],
        [75, 10],
        [60, 10],
        [56, 8],
        [53, 10],
        [46, 10],
        [44, 8],
        [44, -7],
        [45, -10],
      ],
      48,
    ),
    magX,
    top,
  );
  // Keep the cap, rear tab and lift lip rigid around the pin in the fork.
  const plastic = surface("Molded vinyl", 0xffffff, 0.29, {
    vertexColors: true,
  });
  const lid = mergeVertices(mergeGeometries(pieces.splice(firstLidPiece)));
  lid.translate(-582, 301, 0).scale(scale, scale, scale);
  part(root, "Lid", lid, plastic).position.set(...units(582, 301));
  add(0x903294, new T.CylinderGeometry(89, 89, 26, 48), magX, floor + 13);
  // The reverse side has the visible cross-head screw wells of IMG_0452.
  for (const [x, y, z, r] of [
    [877, 516, 70, 8],
    [445, 514, 86, 11],
    [788, 634, 29, 8],
    [585, 358, 37, 8],
    [588, 443, 36, 5],
    [431, 894, 74, 11],
  ]) {
    const cylinder = (c, rad, h, d) =>
      add(
        c,
        new T.CylinderGeometry(rad, rad, h, 16).rotateX(Math.PI / 2),
        x,
        y,
        -z - d,
      );
    cylinder(dark, r + 2, 9, -2);
    cylinder(0x2d0b38, r, 3, 2);
    if (r > 5) {
      cylinder(0xaaa3b7, r * 0.72, 2, 3);
      for (const angle of [0, Math.PI / 2])
        add(
          0x443650,
          new T.BoxGeometry(r, r * 0.25, 1.5).rotateZ(angle + 0.41),
          x,
          y,
          -z - 4,
        );
    }
  }
  const shell = mergeVertices(mergeGeometries(pieces));
  shell.translate(-635, 621, 0).scale(scale, scale, scale);
  part(root, "Shell", shell, plastic).userData.muzzle = units(921, 542);

  const tube = new T.CylinderGeometry(89, 89, 167, 64, 1, true)
    .translate(0, 83.5, 0)
    .scale(scale, scale, scale);
  tube.deleteAttribute("uv");
  const wall = part(
    root,
    "Acrylic",
    tube,
    surface("Clear acrylic", 0xabedff, 0.13, {
      transparent: true,
      opacity: 0.19,
      depthWrite: false,
    }),
  );
  wall.position.set(...units(magX, floor));
  // Individually recolorable rings with shared geometry. Lowest first.
  const discs = new T.Group();
  discs.name = "Discs";
  discs.userData.visibleCount = 7;
  root.add(discs);
  const disc = lathe(
    [
      [16, -6],
      [18, -8],
      [78, -8],
      [80, -6.8],
      [80, 6.8],
      [78, 8],
      [18, 8],
      [16, 6],
      [16, -6],
    ],
    40,
  ).scale(scale, scale, scale);
  for (let i = 0; i < capacity; i++) {
    const name = "Disc" + String(i + 1).padStart(2, "0");
    const mesh = part(
      discs,
      name,
      disc,
      surface(name + " rubber", colors[i], 0.82),
    );
    mesh.position.set(...units(magX, floor - (i + 0.5) * pitch));
  }
  return root;
}
