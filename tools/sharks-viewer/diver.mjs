import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const { sin, cos, PI } = Math;
const { lerp, smoothstep } = T.MathUtils;
const v = (x, y, z) => new T.Vector3(x, y, z);
const black = 0x101822,
  slate = 0x263542,
  suit = 0x202c36,
  seam = 0x445667;
const rubber = 0x0d151c,
  metal = 0x9cadb5,
  reflective = 0xe6e5d7;

// Horizontal trim, +X forward. Geometry is authored in the bind pose and
// packed into one indexed, vertex-coloured skin for export.
export function makeDiver(id = "diver") {
  const dpv = id === "dpv",
    armored = id === "armored" || dpv;
  const amber = dpv ? 0x4fe9dc : armored ? 0xe57640 : 0xee911c;
  const ceramic = 0x465b68;
  const kick = dpv ? 0.19 : 1;
  const parts = [],
    bones = [],
    animated = new Map();
  function bone(name, parent, pivot, motion) {
    const node = new T.Bone();
    node.name = name;
    node.position.copy(pivot);
    if (parent) {
      node.position.sub(parent.getWorldPosition(new T.Vector3()));
      parent.add(node);
    }
    bones.push(node);
    animated.set(node, motion);
    return node;
  }
  const body = bone("Chest", null, v(0, 0, 0), (t) => [
    0.07 * sin(t) * kick,
    0.042 * sin(t + 0.6) * kick,
    (dpv ? 0.008 : 0.037) + 0.019 * cos(2 * t) * kick,
  ]);
  const head = bone("Hood", body, v(0.3, 0, 0), (t) => [
    -0.038 * sin(t),
    -0.076 * sin(t + 0.4),
    0.048 * cos(t),
  ]);
  function add(geo, color, bind = body) {
    const colors = [],
      joints = [],
      weights = [];
    const position = geo.attributes.position;
    for (let i = 0; i < position.count; i++) {
      const p = new T.Vector3().fromBufferAttribute(position, i);
      const c = typeof color === "function" ? color(p, i) : color;
      colors.push(...new T.Color(c).toArray().map((n) => Math.round(n * 255)));
      const [a, b, t] = typeof bind === "function" ? bind(p) : [bind, body, 0];
      joints.push(
        t === 1 ? 0 : bones.indexOf(a),
        t === 0 ? 0 : bones.indexOf(b),
        0,
        0,
      );
      weights.push(1 - t, t, 0, 0);
    }
    geo.deleteAttribute("uv");
    geo.setAttribute("color", new T.Uint8BufferAttribute(colors, 3, true));
    geo.setAttribute("skinIndex", new T.Uint16BufferAttribute(joints, 4));
    geo.setAttribute("skinWeight", new T.Float32BufferAttribute(weights, 4));
    parts.push(geo);
  }
  function ellipsoid(p, r, c, bind, tilt = 0) {
    add(
      new T.SphereGeometry(1, 16, 10)
        .scale(...r)
        .rotateX(tilt)
        .translate(...p),
      c,
      bind,
    );
  }
  function tube(points, r, c, bind = body) {
    const path = new T.CatmullRomCurve3(points.map((p) => v(...p)));
    add(new T.TubeGeometry(path, points.length * 3, r, 7, false), c, bind);
  }
  // Loft elliptical sections along a limb, with optional superellipse exponent
  // for straps, panels and the flattened blades of the fins.
  function loft(rows, color, bind = body, exponent = 1, n = 18) {
    const position = [],
      indices = [];
    const round = (a) => Math.sign(a) * Math.pow(Math.abs(a), exponent);
    const flip = rows[0][0] < rows.at(-1)[0];
    for (const [i, [x, y, z, h, w]] of rows.entries()) {
      for (let j = 0; j < n; j++) {
        const angle = (j * 2 * PI) / n;
        position.push(x, y + h * round(cos(angle)), z + w * round(sin(angle)));
        if (!i) continue;
        const a = (i - 1) * n + j,
          b = (i - 1) * n + ((j + 1) % n);
        if (flip) indices.push(a, b, a + n, b, b + n, a + n);
        else indices.push(a, a + n, b, b, a + n, b + n);
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(position, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    add(geo, color, bind);
  }
  function barrel(x, y, z, length, r, c, bind = body) {
    add(
      new T.CylinderGeometry(r, r, length, 22)
        .rotateZ(-PI / 2)
        .translate(x, y, z),
      c,
      bind,
    );
  }
  function armor() {
    // Three overlapping, chamfered chest plates follow the jacket curve.
    for (let i = 0; i < 3; i++) {
      const x = -0.09 + i * 0.084,
        y = -0.114 - i * 0.008;
      loft(
        [
          [x, y, 0, 0.017, 0.106],
          [x + 0.009, y, 0, 0.029, 0.13],
          [x + 0.077, y, 0, 0.03, 0.14],
          [x + 0.088, y, 0, 0.018, 0.112],
        ],
        ceramic,
        body,
        0.52,
        12,
      );
    }
    for (const s of [-1, 1]) {
      const flank = 0.196 * s;
      loft(
        [
          [-0.129, 0.051, flank, 0.034, 0.014],
          [-0.096, 0.055, flank, 0.061, 0.027],
          [0.032, 0.05, flank, 0.069, 0.03],
          [0.058, 0.062, flank, 0.047, 0.021],
        ],
        ceramic,
        body,
        0.54,
        12,
      );
      for (const x of [-0.085, -0.055, -0.025]) {
        tube(
          [
            [x, 0.078, 0.225 * s],
            [x + 0.018, 0.031, 0.227 * s],
          ],
          0.0036,
          black,
        );
      }
    }
  }
  function harpoon(joint, s) {
    // Compact carried speargun. Keep the hardware rigid relative to the glove.
    const z = 0.101 * s,
      y = dpv ? -0.214 : -0.206;
    loft(
      [
        [0.227, y, z, 0.023, 0.023],
        [0.239, y, z, 0.031, 0.025],
        [0.405, y, z, 0.028, 0.022],
        [0.47, y, z, 0.018, 0.018],
      ],
      slate,
      joint,
      0.58,
      12,
    );
    barrel(0.247, y, z, 0.036, 0.034, rubber, joint);
    tube(
      [
        [0.387, y, z],
        [0.4, y - 0.041, z],
        [0.417, y - 0.103, z],
      ],
      0.016,
      black,
      joint,
    );
    tube(
      [
        [0.408, y - 0.063, z],
        [0.47, y - 0.058, z],
        [0.479, y, z],
      ],
      0.006,
      metal,
      joint,
    );
    barrel(0.687, y, z, 0.494, 0.0155, ceramic, joint);
    barrel(0.487, y, z, 0.034, 0.02, amber, joint);
    barrel(0.922, y, z, 0.044, 0.023, rubber, joint);
    barrel(0.817, y + 0.02, z, 0.711, 0.0067, metal, joint);
    for (const side of [-1, 1]) {
      tube(
        [
          [0.45, y + 0.021, z + side * 0.009],
          [0.696, y + 0.014, z + side * 0.019],
          [0.915, y + 0.003, z + side * 0.019],
        ],
        0.005,
        black,
        joint,
      );
    }
    loft(
      [
        [1.098, y + 0.02, z, 0.01, 0.009],
        [1.113, y + 0.02, z, 0.021, 0.011],
        [1.209, y + 0.02, z, 0.001, 0.001],
      ],
      reflective,
      joint,
      1,
      8,
    );
    tube(
      [
        [1.152, y + 0.019, z],
        [1.112, y - 0.016, z],
        [1.081, y - 0.026, z],
      ],
      0.005,
      metal,
      joint,
    );
  }
  function scooter(shoulder, elbow) {
    // Outstretched left arm with a gloved hand around the transverse grip.
    loft(
      [
        [0.198, 0.011, 0.182, 0.06, 0.061],
        [0.268, -0.012, 0.202, 0.078, 0.076],
        [0.347, -0.057, 0.219, 0.066, 0.059],
        [0.454, -0.106, 0.227, 0.048, 0.052],
        [0.52, -0.122, 0.236, 0.05, 0.05],
        [0.665, -0.116, 0.247, 0.035, 0.035],
        [0.718, -0.115, 0.247, 0.032, 0.031],
      ],
      (p) => (p.x > 0.602 ? rubber : suit),
      (p) => [shoulder, elbow, smoothstep(p.x, 0.39, 0.492)],
    );
    tube(
      [
        [0.219, 0.003, 0.258],
        [0.301, -0.023, 0.28],
        [0.424, -0.09, 0.274],
      ],
      0.009,
      amber,
      shoulder,
    );
    loft(
      [
        [0.191, 0.022, 0.21, 0.041, 0.039],
        [0.215, 0.024, 0.218, 0.068, 0.058],
        [0.277, 0.004, 0.224, 0.057, 0.063],
        [0.295, -0.004, 0.225, 0.043, 0.049],
      ],
      ceramic,
      shoulder,
      0.72,
      12,
    );
    barrel(0.637, -0.115, 0.245, 0.031, 0.043, black, elbow);
    ellipsoid([0.638, -0.119, 0.284], [0.019, 0.02, 0.009], metal, elbow);
    loft(
      [
        [0.679, -0.112, 0.244, 0.029, 0.04],
        [0.709, -0.113, 0.245, 0.034, 0.048],
        [0.745, -0.119, 0.245, 0.032, 0.047],
        [0.759, -0.121, 0.245, 0.02, 0.035],
      ],
      black,
      elbow,
      0.8,
      12,
    );
    for (let i = 0; i < 4; i++) {
      const z = 0.212 + 0.021 * i;
      tube(
        [
          [0.734, -0.105, z],
          [0.763, -0.129, z],
          [0.755, -0.16, z],
          [0.737, -0.163, z],
        ],
        0.011,
        rubber,
        elbow,
      );
    }
    tube(
      [
        [0.692, -0.119, 0.21],
        [0.706, -0.151, 0.199],
        [0.729, -0.162, 0.214],
      ],
      0.013,
      rubber,
      elbow,
    );

    // Ducted propeller, yoke and grip, tow line and streamlined battery pod.
    const y = -0.323,
      z = 0.244;
    const rotor = bone("Rotor", body, v(0.841, y, z), (t) => [8 * t, 0, 0]);
    const profile = [
      [0.143, 0.788],
      [0.151, 0.776],
      [0.164, 0.776],
      [0.176, 0.788],
      [0.179, 0.89],
      [0.17, 0.912],
      [0.153, 0.916],
      [0.144, 0.905],
      [0.143, 0.788],
    ];
    add(
      new T.LatheGeometry(
        profile.map(([r, x]) => new T.Vector2(r, x)),
        28,
      )
        .rotateZ(-PI / 2)
        .translate(0, y, z),
      black,
    );
    for (const x of [0.8, 0.884]) {
      add(
        new T.TorusGeometry(0.178, 0.005, 6, 28)
          .rotateY(PI / 2)
          .translate(x, y, z),
        x === 0.8 ? amber : seam,
      );
    }
    for (let i = 0; i < 4; i++) {
      const a = (i * PI) / 2;
      add(
        new T.SphereGeometry(1, 10, 6)
          .scale(0.011, 0.064, 0.03)
          .rotateY(0.53)
          .translate(0, 0.076, 0)
          .rotateX(a)
          .translate(0.841, y, z),
        ceramic,
        rotor,
      );
      const b = a + 0.6;
      tube(
        [
          [0.935, y + 0.045 * cos(b), z + 0.045 * sin(b)],
          [0.899, y + 0.156 * cos(b), z + 0.156 * sin(b)],
        ],
        0.008,
        slate,
      );
    }
    barrel(0.863, y, z, 0.113, 0.034, metal, rotor);
    ellipsoid([0.806, y, z], [0.026, 0.034, 0.034], slate, rotor);
    for (const s of [-1, 1]) {
      tube(
        [
          [0.743, -0.132, z + 0.076 * s],
          [0.814, -0.129, z + 0.084 * s],
          [0.851, -0.177, z + 0.082 * s],
        ],
        0.012,
        ceramic,
      );
      tube(
        [
          [0.884, y - 0.102, z + 0.123 * s],
          [0.61, -0.335, z + 0.067 * s],
          [0.223, -0.234, 0.137],
          [-0.106, -0.132, 0.087],
        ],
        0.0056,
        black,
      );
    }
    tube(
      [
        [0.743, -0.132, z - 0.077],
        [0.743, -0.132, z + 0.077],
      ],
      0.017,
      rubber,
    );
    const pod = [
      [0.873, 0.022],
      [0.927, 0.055],
      [0.983, 0.082],
      [1.038, 0.094],
      [1.32, 0.095],
      [1.374, 0.086],
      [1.413, 0.059],
      [1.432, 0.032],
      [1.436, 0.001],
    ];
    loft(
      pod.map(([x, r]) => [x, y, z, r, r]),
      (p) => (p.x > 1.36 ? amber : slate),
      body,
      1,
      24,
    );
    barrel(1.055, y, z, 0.034, 0.099, black);
    barrel(1.316, y, z, 0.031, 0.099, black);
    barrel(1.097, y, z, 0.017, 0.096, amber);
    for (const s of [-1, 1]) {
      tube(
        [
          [1.14, y, z + 0.094 * s],
          [1.255, y, z + 0.095 * s],
        ],
        0.007,
        reflective,
      );
      tube(
        [
          [1.14, y - 0.018, z + 0.092 * s],
          [1.217, y - 0.018, z + 0.093 * s],
        ],
        0.003,
        amber,
      );
    }
    tube(
      [
        [1.05, y + 0.094, z],
        [1.087, y + 0.131, z],
        [1.273, y + 0.131, z],
        [1.317, y + 0.094, z],
      ],
      0.01,
      rubber,
    );
  }
  // Neoprene torso and rigid buoyancy jacket with waist buckle.
  loft(
    [
      [-0.323, -0.014, 0, 0.026, 0.072],
      [-0.293, -0.012, 0, 0.087, 0.134],
      [-0.22, -0.01, 0, 0.124, 0.171],
      [-0.138, -0.012, 0, 0.112, 0.147],
      [-0.062, -0.01, 0, 0.101, 0.139],
      [0.055, -0.005, 0, 0.124, 0.157],
      [0.16, -0.003, 0, 0.141, 0.182],
      [0.225, 0.004, 0, 0.122, 0.199],
      [0.263, 0.007, 0, 0.101, 0.186],
      [0.298, 0.014, 0, 0.078, 0.099],
      [0.346, 0.029, 0, 0.07, 0.07],
    ],
    suit,
  );
  loft(
    [
      [-0.178, 0.08, 0, 0.06, 0.144],
      [-0.119, 0.067, 0, 0.112, 0.196],
      [0.028, 0.051, 0, 0.128, 0.213],
      [0.165, 0.052, 0, 0.128, 0.202],
      [0.237, 0.072, 0, 0.092, 0.158],
      [0.255, 0.093, 0, 0.055, 0.113],
    ],
    black,
    body,
    0.69,
  );
  loft(
    [
      [-0.148, -0.007, 0, 0.12, 0.17],
      [-0.146, -0.007, 0, 0.129, 0.179],
      [-0.072, -0.007, 0, 0.128, 0.185],
      [-0.069, -0.007, 0, 0.115, 0.162],
    ],
    rubber,
    body,
    0.72,
  );
  loft(
    [
      [-0.14, -0.132, 0, 0.012, 0.05],
      [-0.133, -0.132, 0, 0.016, 0.057],
      [-0.088, -0.132, 0, 0.015, 0.057],
      [-0.081, -0.132, 0, 0.01, 0.049],
    ],
    metal,
    body,
    0.3,
    12,
  );
  for (const s of [-1, 1]) {
    tube(
      [
        [-0.123, -0.108, 0.087 * s],
        [-0.053, -0.119, 0.092 * s],
        [0.111, -0.125, 0.105 * s],
        [0.259, -0.054, 0.133 * s],
        [0.292, 0.038, 0.139 * s],
        [0.246, 0.112, 0.133 * s],
      ],
      0.027,
      black,
    );
    tube(
      [
        [0.038, -0.131, 0.106 * s],
        [0.16, -0.115, 0.137 * s],
        [0.27, -0.036, 0.15 * s],
      ],
      0.009,
      amber,
    );
    tube(
      [
        [-0.141, 0.061, 0.161 * s],
        [-0.037, 0.044, 0.206 * s],
        [0.144, 0.049, 0.203 * s],
        [0.212, 0.064, 0.173 * s],
      ],
      0.012,
      seam,
    );
    tube(
      [
        [-0.094, 0.009, 0.201 * s],
        [0.017, 0.006, 0.214 * s],
        [0.039, 0.014, 0.213 * s],
      ],
      0.009,
      amber,
    );
  }
  if (armored) armor();
  // Aluminium cylinder, rubber boot, retaining bands and first-stage valve.
  const tankY = 0.222;
  barrel(-0.032, tankY, 0, 0.53, 0.093, metal);
  for (const s of [-1, 1])
    ellipsoid([-0.032 + s * 0.265, tankY, 0], [0.071, 0.093, 0.093], metal);
  barrel(-0.289, tankY, 0, 0.081, 0.099, black);
  barrel(-0.302, tankY, 0, 0.009, 0.1, seam);
  for (const x of [-0.141, 0.095]) {
    barrel(x, tankY, 0, 0.045, 0.099, rubber);
    barrel(x + 0.012, tankY, 0, 0.004, 0.1, seam);
    ellipsoid([x, tankY, 0.099], [0.023, 0.024, 0.007], metal);
  }
  barrel(0.184, tankY, 0, 0.051, 0.094, amber);
  barrel(0.222, tankY, 0, 0.016, 0.094, black);
  barrel(0.307, tankY, 0, 0.055, 0.031, metal);
  barrel(0.337, tankY, 0, 0.036, 0.027, black);
  tube(
    [
      [0.317, tankY, -0.055],
      [0.317, tankY, 0.055],
    ],
    0.016,
    metal,
  );
  ellipsoid([0.317, tankY, 0.051], [0.024, 0.024, 0.017], black);

  // Integrated hood, exposed cheek, low-volume two-lens mask and regulator.
  loft(
    [
      [0.301, 0.029, 0, 0.055, 0.065],
      [0.332, 0.042, 0, 0.093, 0.077],
      [0.393, 0.047, 0, 0.132, 0.105],
      [0.451, 0.056, 0, 0.134, 0.112],
      [0.49, 0.051, 0, 0.117, 0.102],
      [0.522, 0.038, 0, 0.079, 0.084],
      [0.531, 0.033, 0, 0.044, 0.045],
    ],
    black,
    head,
  );
  ellipsoid([0.481, 0.025, 0], [0.074, 0.095, 0.086], 0xbd805f, head);
  for (const s of [-1, 1]) {
    tube(
      [
        [0.356, 0.088, 0.061 * s],
        [0.389, 0.096, 0.092 * s],
        [0.465, 0.087, 0.112 * s],
        [0.516, 0.074, 0.094 * s],
      ],
      0.014,
      rubber,
      head,
    );
    tube(
      [
        [0.365, 0.126, 0.055 * s],
        [0.408, 0.152, 0.069 * s],
        [0.468, 0.16, 0.056 * s],
        [0.506, 0.133, 0.052 * s],
      ],
      0.003,
      seam,
      head,
    );
    const rim = [0.497, 0.529, 0.556, 0.565].map((x, i) => [
      x,
      0.063,
      0.049 * s,
      [0.047, 0.054, 0.051, 0.042][i],
      [0.044, 0.056, 0.053, 0.045][i],
    ]);
    loft(rim, rubber, head, 0.69);
    loft(
      [
        [0.555, 0.064, 0.049 * s, 0.041, 0.045],
        [0.562, 0.064, 0.049 * s, 0.046, 0.048],
        [0.568, 0.064, 0.049 * s, 0.04, 0.043],
      ],
      amber,
      head,
      0.65,
    );
    loft(
      [
        [0.566, 0.064, 0.049 * s, 0.04, 0.044],
        [0.573, 0.064, 0.049 * s, 0.039, 0.043],
        [0.58, 0.064, 0.049 * s, 0.029, 0.035],
        [0.583, 0.064, 0.049 * s, 0.001, 0.001],
      ],
      (p) =>
        new T.Color(0x062439).lerp(
          new T.Color(0x76dce7),
          smoothstep(p.y, 0.056, 0.106),
        ),
      head,
      0.68,
    );
  }
  ellipsoid([0.547, 0.022, 0], [0.034, 0.043, 0.028], rubber, head);
  barrel(0.563, -0.016, 0, 0.061, 0.048, rubber, head);
  barrel(0.596, -0.016, 0, 0.011, 0.042, metal, head);
  barrel(0.604, -0.016, 0, 0.012, 0.037, black, head);
  barrel(0.611, -0.016, 0, 0.004, 0.02, amber, head);
  tube(
    [
      [0.314, 0.221, 0.042],
      [0.315, 0.202, 0.176],
      [0.415, 0.093, 0.222],
      [0.546, 0.007, 0.159],
      [0.572, -0.018, 0.046],
    ],
    0.011,
    rubber,
    (p) => [body, head, smoothstep(p.x, 0.335, 0.54)],
  );
  tube(
    [
      [0.318, 0.214, -0.036],
      [0.314, 0.213, -0.175],
      [0.269, 0.075, -0.243],
      [0.151, -0.12, -0.187],
      [0.122, -0.169, -0.124],
    ],
    0.014,
    black,
  );
  tube(
    [
      [0.339, 0.222, -0.028],
      [0.344, 0.186, -0.197],
      [0.191, 0.062, -0.232],
      [-0.084, -0.014, -0.212],
      [-0.085, -0.123, -0.148],
      [0.081, -0.132, -0.138],
    ],
    0.008,
    amber,
  );
  for (const s of [-1, 1]) {
    const side = s === 1 ? "L" : "R";
    const grip = dpv && s === 1;
    const shoulder = bone(
      "Shoulder" + side,
      body,
      v(0.228, 0, 0.184 * s),
      (t) =>
        grip
          ? [0, 0, 0]
          : [0.038 * cos(t), 0.027 * s * sin(t), 0.053 * s * sin(t)],
    );
    const elbow = bone(
      "Elbow" + side,
      shoulder,
      grip ? v(0.454, -0.106, 0.227) : v(0.106, -0.223, 0.235 * s),
      (t) =>
        grip
          ? [0, 0, 0]
          : [
              0.043 * s * sin(t),
              0.032 * s * cos(t),
              0.092 * s * cos(t) - (dpv ? 0.54 : 0),
            ],
    );
    if (grip) scooter(shoulder, elbow);
    else {
      const arm = (p) => [body, shoulder, smoothstep(-p.y, -0.014, 0.08)];
      loft(
        [
          [0.302, 0.018, 0.17 * s, 0.024, 0.024],
          [0.27, 0.011, 0.188 * s, 0.063, 0.064],
          [0.225, -0.021, 0.201 * s, 0.081, 0.081],
          [0.188, -0.081, 0.219 * s, 0.072, 0.07],
          [0.154, -0.128, 0.223 * s, 0.064, 0.062],
          [0.116, -0.192, 0.229 * s, 0.053, 0.051],
          [0.091, -0.23, 0.237 * s, 0.045, 0.048],
          [0.074, -0.241, 0.237 * s, 0.026, 0.026],
        ],
        suit,
        arm,
      );
      tube(
        [
          [0.252, 0.023, 0.255 * s],
          [0.211, -0.046, 0.28 * s],
          [0.167, -0.109, 0.281 * s],
          [0.124, -0.183, 0.275 * s],
        ],
        0.012,
        amber,
        arm,
      );
      tube(
        [
          [0.264, 0.017, 0.247 * s],
          [0.222, -0.054, 0.271 * s],
          [0.177, -0.117, 0.274 * s],
        ],
        0.004,
        reflective,
        arm,
      );
      loft(
        [
          [0.068, -0.236, 0.235 * s, 0.025, 0.031],
          [0.105, -0.229, 0.234 * s, 0.052, 0.049],
          [0.155, -0.241, 0.219 * s, 0.055, 0.053],
          [0.225, -0.249, 0.191 * s, 0.046, 0.046],
          [0.322, -0.241, 0.142 * s, 0.033, 0.036],
          [0.36, -0.238, 0.119 * s, 0.03, 0.035],
        ],
        (p) => (p.x > 0.283 ? rubber : slate),
        elbow,
      );
      tube(
        [
          [0.136, -0.235, 0.274 * s],
          [0.209, -0.254, 0.239 * s],
          [0.302, -0.239, 0.186 * s],
        ],
        0.005,
        seam,
        elbow,
      );
      if (s === 1) {
        barrel(0.311, -0.242, 0.156, 0.041, 0.043, rubber, elbow);
        ellipsoid([0.309, -0.237, 0.197], [0.026, 0.026, 0.01], metal, elbow);
        ellipsoid(
          [0.309, -0.237, 0.204],
          [0.021, 0.021, 0.006],
          0x10556b,
          elbow,
        );
      }
      loft(
        [
          [0.339, -0.237, 0.131 * s, 0.028, 0.034],
          [0.381, -0.237, 0.105 * s, 0.034, 0.045],
          [0.412, -0.244, 0.087 * s, 0.028, 0.042],
        ],
        rubber,
        elbow,
        0.68,
      );
      for (let k = 0; k < 4; k++) {
        const z = (0.059 + k * 0.018) * s;
        tube(
          [
            [0.4, -0.244, z],
            [0.439, -0.254, z - 0.012 * s],
            [0.458 - 0.007 * Math.abs(k - 1), -0.275, z - 0.017 * s],
          ],
          0.011,
          rubber,
          elbow,
        );
      }
      tube(
        [
          [0.375, -0.246, 0.077 * s],
          [0.394, -0.268, 0.049 * s],
          [0.41, -0.28, 0.046 * s],
        ],
        0.014,
        rubber,
        elbow,
      );

      if (armored) {
        loft(
          [
            [0.15, -0.093, 0.237 * s, 0.026, 0.032],
            [0.174, -0.067, 0.241 * s, 0.051, 0.05],
            [0.229, -0.003, 0.228 * s, 0.068, 0.066],
            [0.268, 0.038, 0.209 * s, 0.045, 0.045],
            [0.29, 0.047, 0.209 * s, 0.021, 0.017],
          ],
          ceramic,
          shoulder,
          0.68,
          12,
        );
        loft(
          [
            [0.156, -0.268, 0.231 * s, 0.026, 0.045],
            [0.175, -0.264, 0.226 * s, 0.043, 0.05],
            [0.26, -0.266, 0.189 * s, 0.032, 0.044],
            [0.276, -0.265, 0.18 * s, 0.021, 0.031],
          ],
          ceramic,
          elbow,
          0.71,
          12,
        );
        tube(
          [
            [0.179, -0.039, 0.292 * s],
            [0.209, 0.008, 0.291 * s],
            [0.223, 0.022, 0.286 * s],
          ],
          0.005,
          amber,
          shoulder,
        );
        if (s === (dpv ? -1 : 1)) harpoon(elbow, s);
      }
    }
    // Kicks alternate with a delayed knee fold and a flexible blade tip.
    const hip = bone("Hip" + side, body, v(-0.231, -0.015, 0.091 * s), (t) => [
      0,
      0.045 * s,
      0.208 * s * sin(t) * kick,
    ]);
    const knee = bone("Knee" + side, hip, v(-0.644, -0.026, 0.111 * s), (t) => [
      0,
      0,
      (-0.224 - 0.202 * s * sin(t - 1.04)) * kick,
    ]);
    const ankle = bone(
      "Ankle" + side,
      knee,
      v(-1.04, 0.013, 0.126 * s),
      (t) => [0.036 * s, -0.035 * s, (0.24 + 0.135 * s * sin(t - 1.67)) * kick],
    );
    const blade = bone("Blade" + side, ankle, v(-1.25, 0, 0.126 * s), (t) => [
      0,
      0,
      0.152 * s * sin(t - 2.23) * kick,
    ]);
    const leg = (p) =>
      p.x > -0.414
        ? [body, hip, smoothstep(-p.x, 0.21, 0.36)]
        : p.x > -0.855
          ? [hip, knee, smoothstep(-p.x, 0.576, 0.711)]
          : [knee, ankle, smoothstep(-p.x, 0.993, 1.079)];
    loft(
      [
        [-0.199, -0.007, 0.083 * s, 0.097, 0.083],
        [-0.281, -0.017, 0.095 * s, 0.112, 0.091],
        [-0.386, -0.009, 0.101 * s, 0.096, 0.087],
        [-0.51, -0.015, 0.105 * s, 0.082, 0.071],
        [-0.593, -0.021, 0.11 * s, 0.064, 0.06],
        [-0.644, -0.026, 0.111 * s, 0.061, 0.055],
        [-0.691, -0.02, 0.113 * s, 0.054, 0.052],
        [-0.773, -0.003, 0.115 * s, 0.065, 0.057],
        [-0.854, 0.006, 0.119 * s, 0.059, 0.053],
        [-0.982, 0.011, 0.123 * s, 0.037, 0.039],
        [-1.056, 0.012, 0.126 * s, 0.042, 0.041],
      ],
      (p) => (p.x < -0.94 ? rubber : suit),
      leg,
    );
    loft(
      [
        [-0.546, -0.056, 0.11 * s, 0.043, 0.048],
        [-0.62, -0.064, 0.11 * s, 0.039, 0.056],
        [-0.65, -0.066, 0.11 * s, 0.035, 0.057],
        [-0.702, -0.045, 0.111 * s, 0.032, 0.049],
      ],
      rubber,
      leg,
      0.8,
    );
    tube(
      [
        [-0.231, 0.012, 0.18 * s],
        [-0.35, 0.007, 0.188 * s],
        [-0.47, -0.02, 0.181 * s],
        [-0.588, -0.057, 0.162 * s],
      ],
      0.007,
      seam,
      leg,
    );
    tube(
      [
        [-0.708, -0.037, 0.16 * s],
        [-0.784, -0.024, 0.169 * s],
        [-0.934, 0.01, 0.161 * s],
      ],
      0.009,
      amber,
      leg,
    );
    if (armored)
      loft(
        [
          [-0.574, -0.084, 0.11 * s, 0.01, 0.037],
          [-0.6, -0.089, 0.11 * s, 0.02, 0.056],
          [-0.659, -0.092, 0.11 * s, 0.02, 0.054],
          [-0.692, -0.064, 0.11 * s, 0.01, 0.038],
        ],
        ceramic,
        leg,
        0.59,
        12,
      );
    const fin = (p) => [ankle, blade, smoothstep(-p.x, 1.192, 1.346)];
    loft(
      [
        [-0.998, 0.006, 0.126 * s, 0.033, 0.047],
        [-1.053, 0.009, 0.126 * s, 0.057, 0.052],
        [-1.129, -0.004, 0.126 * s, 0.046, 0.061],
        [-1.216, -0.016, 0.126 * s, 0.032, 0.066],
        [-1.236, -0.02, 0.126 * s, 0.012, 0.05],
      ],
      black,
      ankle,
      0.68,
    );
    loft(
      [
        [-1.067, -0.031, 0.126 * s, 0.014, 0.052],
        [-1.181, -0.039, 0.126 * s, 0.019, 0.082],
        [-1.291, -0.042, 0.126 * s, 0.013, 0.094],
        [-1.403, -0.045, 0.126 * s, 0.01, 0.111],
        [-1.542, -0.048, 0.126 * s, 0.008, 0.127],
        [-1.557, -0.048, 0.126 * s, 0.001, 0.121],
      ],
      slate,
      fin,
      0.49,
    );
    for (const edge of [-1, 1]) {
      tube(
        [
          [-1.104, -0.018, 0.126 * s + 0.051 * edge],
          [-1.246, -0.027, 0.126 * s + 0.083 * edge],
          [-1.387, -0.032, 0.126 * s + 0.104 * edge],
          [-1.54, -0.042, 0.126 * s + 0.118 * edge],
        ],
        0.01,
        amber,
        fin,
      );
      tube(
        [
          [-1.223, -0.027, 0.126 * s + 0.033 * edge],
          [-1.33, -0.029, 0.126 * s + 0.036 * edge],
          [-1.51, -0.039, 0.126 * s + 0.043 * edge],
        ],
        0.006,
        seam,
        fin,
      );
    }
  }
  const geometry = mergeGeometries(parts);
  const mesh = new T.SkinnedMesh(
    geometry,
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }),
  );
  mesh.name = dpv ? "DPVDiver" : armored ? "ArmoredDiver" : "ScubaDiver";
  const diver = new T.Scene();
  diver.add(mesh, body);
  diver.updateMatrixWorld(true);
  mesh.bind(new T.Skeleton(bones));
  const duration = dpv ? 3.4 : 2.1;
  const times = Array.from({ length: 41 }, (_, i) => (duration * i) / 40);
  const tracks = Array.from(
    animated,
    ([joint, motion]) =>
      new T.QuaternionKeyframeTrack(
        joint.name + ".quaternion",
        times,
        times.flatMap((time) =>
          new T.Quaternion()
            .setFromEuler(new T.Euler(...motion((2 * PI * time) / duration)))
            .toArray(),
        ),
      ),
  );
  console.log(
    mesh.name,
    geometry.index.count / 3,
    "triangles,",
    bones.length,
    "joints",
  );
  return { diver, clips: [new T.AnimationClip("Swim", duration, tracks)] };
}
