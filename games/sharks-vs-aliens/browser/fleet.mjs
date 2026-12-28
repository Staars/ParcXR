import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const { PI, sin, cos } = Math;
const ink = 0x142032,
  steel = 0x435972,
  trim = 0x96aab8,
  ivory = 0xdee5d8;
const gold = 0xffac20,
  orange = 0xff5d1d,
  cyan = 0x54faff,
  red = 0xff522d;
const glass = 0x115573,
  blue = 0x305b83;
const axis = {
  x: new T.Vector3(1, 0, 0),
  y: new T.Vector3(0, 1, 0),
  z: new T.Vector3(0, 0, 1),
};

// Each static assembly becomes one painted hull, one set of lamps and
// one pane material. Only articulated parts need separate draw calls.
export function makeFleet(id) {
  const root = new T.Scene(),
    body = new T.Group();
  body.name = id;
  root.add(body);
  const bins = new Map(),
    tracks = [];
  const station = id === "station",
    large = id === "carrier";
  const time = station ? 5 : 3;
  const materials = {
    hull: new T.MeshStandardMaterial({
      vertexColors: true,
      metalness: 0.27,
      roughness: 0.36,
    }),
    glass: new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.14,
      metalness: 0.3,
    }),
    lamps: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.2 }),
  };
  function part(geometry, c, x, y, z, parent = body) {
    const kind =
      c === glass ? "glass" : c === cyan || c === red ? "lamps" : "hull";
    if (!bins.has(parent)) bins.set(parent, { hull: [], glass: [], lamps: [] });
    const g = geometry.index
      ? geometry
      : geometry.setIndex(
          Array.from(
            { length: geometry.attributes.position.count },
            (_, i) => i,
          ),
        );
    g.translate(x, y, z);
    g.deleteAttribute("uv");
    const color = new T.Color(c),
      rgb = [];
    for (let i = 0; i < g.attributes.position.count; i++)
      rgb.push(...color.toArray());
    g.setAttribute("color", new T.Float32BufferAttribute(rgb, 3));
    bins.get(parent)[kind].push(g);
  }
  function oval(c, x, y, z, w, h, d, parent) {
    part(new T.SphereGeometry(1, 24, 16).scale(w, h, d), c, x, y, z, parent);
  }
  function box(c, x, y, z, w, h, d, angle = 0, parent) {
    part(
      new RoundedBoxGeometry(w, h, d, 1, Math.min(w, h, d) * 0.21).rotateX(
        angle,
      ),
      c,
      x,
      y,
      z,
      parent,
    );
  }
  function barrel(c, x, y, z, r, length, along = "y", parent) {
    const g = new T.CylinderGeometry(r, r, length, 24);
    if (along === "x") g.rotateZ(PI / 2);
    if (along === "z") g.rotateX(PI / 2);
    part(g, c, x, y, z, parent);
  }
  function rim(c, x, y, z, r, t, along = "y") {
    const g = new T.TorusGeometry(r, t, 6, 36);
    if (along === "x") g.rotateY(PI / 2);
    if (along === "y") g.rotateX(PI / 2);
    part(g, c, x, y, z);
  }
  function spin(name, x, y, z, along, revs) {
    const group = new T.Group();
    group.name = name;
    group.position.set(x, y, z);
    body.add(group);
    const times = Array.from(
      { length: Math.abs(revs) * 8 + 1 },
      (_, i) => (time * i) / (Math.abs(revs) * 8),
    );
    tracks.push(
      new T.QuaternionKeyframeTrack(
        name + ".quaternion",
        times,
        times.flatMap((t) =>
          new T.Quaternion()
            .setFromAxisAngle(axis[along], (2 * PI * revs * t) / time)
            .toArray(),
        ),
      ),
    );
    return group;
  }
  function thruster(x, y, z, s, r) {
    barrel(ink, x - 0.04, y, z, r, 0.49, "x");
    barrel(large ? steel : ivory, x + 0.03, y, z, r + 0.016, 0.37, "x");
    oval(large ? blue : gold, x + 0.24, y, z, 0.29, r + 0.006, r + 0.006);
    rim(orange, x + 0.19, y, z, r, 0.022, "x");
    rim(trim, x - 0.28, y, z, r, 0.035, "x");
    rim(cyan, x - 0.31, y, z, r * 0.84, 0.012, "x");
    const rotor = spin(
      s < 0 ? "Port" : "Starboard",
      x - 0.33,
      y,
      z,
      "x",
      s * 6,
    );
    barrel(trim, 0, 0, 0, r * 0.2, 0.125, "x", rotor);
    for (let i = 0; i < 6; i++) {
      const a = (i * PI) / 3;
      box(
        steel,
        0,
        r * 0.48 * cos(a),
        r * 0.48 * sin(a),
        0.048,
        r * 0.61,
        r * 0.18,
        a + 0.24,
        rotor,
      );
    }
  }
  function mast(x, y, z, h) {
    barrel(ink, x, y + h * 0.5, z, 0.042, h);
    barrel(trim, x, y + h * 0.71, z, 0.022, h * 0.72);
    barrel(red, x, y + h * 1.08, z, 0.035, 0.063);
  }
  function hatch(x, y, z, r) {
    barrel(ink, x, y, z, r, 0.085);
    barrel(steel, x, y + 0.05, z, r * 0.89, 0.066);
    rim(trim, x, y + 0.083, z, r * 0.71, 0.016);
    box(gold, x, y + 0.106, z, r * 0.82, 0.045, 0.055);
  }
  if (station) {
    // Three pressure domes and a central habitat on articulated-looking piles.
    barrel(ink, 0, -0.32, 0, 0.895, 1.66);
    barrel(ivory, 0, -0.26, 0, 0.93, 1.1);
    barrel(glass, 0, 0.26, 0, 0.949, 0.29);
    for (const y of [-0.88, -0.68, 0.076, 0.42]) {
      rim(y === -0.68 ? orange : steel, 0, y, 0, 0.947, 0.059);
    }
    for (let j = 0; j < 20; j++) {
      const a = (j * PI) / 10;
      barrel(trim, 0.957 * cos(a), 0.26, 0.957 * sin(a), 0.021, 0.285);
    }
    oval(ivory, 0, 0.45, 0, 0.96, 0.28, 0.96);
    barrel(blue, 0, 0.74, 0, 0.41, 0.19);
    rim(cyan, 0, 0.81, 0, 0.406, 0.018);
    const radar = spin("Scanner", 0, 0.86, 0, "y", 1);
    barrel(trim, 0, 0.11, 0, 0.041, 0.31, "y", radar);
    box(steel, 0, 0.275, 0, 0.92, 0.208, 0.11, 0, radar);
    box(cyan, 0, 0.275, 0.058, 0.81, 0.053, 0.025, 0, radar);
    mast(-0.54, 0.56, -0.1, 0.69);
    mast(-0.64, 0.56, 0.05, 0.46);
    for (let i = 0; i < 3; i++) {
      const a = PI / 6 + (2 * PI * i) / 3,
        x = 1.65 * cos(a),
        z = 1.65 * sin(a);
      part(
        new T.CylinderGeometry(0.276, 0.276, 1.45, 16)
          .rotateZ(-PI / 2)
          .rotateY(-a),
        steel,
        x * 0.6,
        -0.46,
        z * 0.6,
      );
      barrel(ink, x, -0.595, z, 0.5, 0.75);
      barrel(ivory, x, -0.44, z, 0.52, 0.45);
      oval(glass, x, -0.245, z, 0.506, 0.48, 0.506);
      rim(gold, x, -0.22, z, 0.506, 0.041);
      for (const y of [-0.82, -0.6])
        rim(y === -0.82 ? trim : orange, x, y, z, 0.508, 0.033);
      for (let j = 0; j < 6; j++) {
        const b = (PI * j) / 3;
        part(
          new T.TorusGeometry(0.506, 0.015, 5, 14, PI / 2).rotateY(b),
          trim,
          x,
          -0.244,
          z,
        );
        if (j % 2) continue;
        const u = x + 0.34 * cos(b),
          v = z + 0.34 * sin(b);
        barrel(steel, u, -1.078, v, 0.081, 0.56);
        barrel(gold, u, -1.01, v, 0.086, 0.2);
        barrel(ink, u, -1.331, v, 0.155, 0.091);
      }
      hatch(x, 0.237, z, 0.12);
    }
  } else {
    const r = large ? 0.56 : 0.66;
    if (large) {
      barrel(blue, 0, 0, 0, r, 3.8, "x");
      oval(blue, 1.9, 0, 0, 0.783, r, r);
      oval(steel, -1.9, 0, 0, 0.741, r, r);
      for (const x of [-1.89, -1.49, -0.15, 1.22, 1.85]) {
        rim(ink, x, 0, 0, r, 0.024, "x");
        rim(x > 1.8 || x < -1.8 ? orange : trim, x + 0.04, 0, 0, r, 0.017, "x");
      }
      box(steel, -0.34, 0.752, 0, 1.095, 0.69, 0.49);
      box(ink, -0.34, 1.058, 0, 1.115, 0.133, 0.508);
      box(glass, 0.216, 1.05, 0, 0.04, 0.084, 0.397);
      mast(-0.46, 1.12, -0.1, 0.464);
      mast(-0.75, 1.12, 0.08, 0.28);
      hatch(0.866, 0.546, 0, 0.23);
      box(steel, -2.14, 0.42, 0, 0.44, 0.964, 0.106);
      box(orange, -2.14, 0.86, 0, 0.448, 0.097, 0.113);
      box(blue, 1.23, -0.183, 0, 0.428, 0.109, 2.38);
      for (const s of [-1, 1]) {
        box(orange, 1.23, -0.18, 1.16 * s, 0.43, 0.117, 0.086);
        box(ivory, 0, -0.06, 0.551 * s, 3.71, 0.105, 0.044);
        box(steel, -1.78, -0.042, 0.55 * s, 0.61, 0.154, 0.62);
        for (let i = 0; i < 6; i++) {
          const x = 0.05 + 0.228 * i;
          barrel(ink, x, 0.149, 0.545 * s, 0.078, 0.054, "z");
          barrel(cyan, x, 0.149, 0.574 * s, 0.05, 0.019, "z");
        }
        for (let i = 0; i < 5; i++)
          box(ink, -1.33 + i * 0.126, 0.149, s * 0.54, 0.066, 0.19, 0.037);
        for (let i = 0; i < 4; i++)
          box(cyan, -0.7 + 0.235 * i, 1.05, s * 0.257, 0.148, 0.05, 0.015);
        thruster(-1.921, -0.042, s * 0.79, s, 0.268);
      }
      oval(ink, 2.552, 0.03, 0, 0.158, 0.27, 0.347);
      oval(glass, 2.605, 0.03, 0, 0.123, 0.23, 0.318);
    } else {
      oval(gold, -0.15, 0, 0, 1.257, r, r);
      barrel(ink, 0.52, 0, 0, 0.61, 0.255, "x");
      oval(glass, 0.573, 0, 0, 0.715, 0.606, 0.606);
      rim(trim, 0.65, 0, 0, 0.6, 0.046, "x");
      rim(orange, 0.436, 0, 0, 0.609, 0.024, "x");
      rim(steel, -0.814, 0, 0, 0.554, 0.044, "x");
      hatch(-0.131, 0.644, 0, 0.237);
      mast(-0.571, 0.57, 0, 0.351);
      for (const s of [-1, 1]) {
        box(steel, -0.366, -0.106, s * 0.59, 0.529, 0.194, 0.474);
        thruster(-0.451, -0.095, s * 0.776, s, 0.224);
        box(ink, -0.046, -0.754, s * 0.419, 1.745, 0.106, 0.133);
        for (const x of [-0.638, 0.58])
          box(trim, x, -0.571, s * 0.419, 0.112, 0.403, 0.118);
        barrel(ink, 0.746, -0.424, s * 0.444, 0.114, 0.312, "x");
        barrel(cyan, 0.91, -0.424, s * 0.444, 0.086, 0.023, "x");
        for (let i = 0; i < 4; i++)
          box(
            ink,
            -0.472 + 0.126 * i,
            0.22,
            s * 0.614,
            0.065,
            0.132,
            0.065,
            0.31 * s,
          );
        oval(s === 1 ? red : cyan, 0.101, 0.063, s * 0.65, 0.063, 0.039, 0.037);
      }
    }
  }
  for (const [parent, groups] of bins) {
    for (const [kind, parts] of Object.entries(groups)) {
      if (!parts.length) continue;
      const mesh = new T.Mesh(mergeGeometries(parts), materials[kind]);
      mesh.name = parent.name + "_" + kind;
      parent.add(mesh);
    }
  }
  body.scale.setScalar(station ? 3 : large ? 2.45 : 1.28);
  return {
    root,
    clips: [new T.AnimationClip(station ? "Scan" : "Cruise", time, tracks)],
  };
}
