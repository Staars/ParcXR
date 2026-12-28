import * as T from "three";

const { sin, cos, PI, exp, sqrt, abs } = Math;
const { smoothstep, clamp, lerp } = T.MathUtils;
const tau = 2 * PI;
const color = (hex) => new T.Color(hex);

// +X is the snout. The spine starts behind the jaw so eyes, teeth and
// nostrils stay rigid while the rest of the skin bends with the wave.
export function makeEel(electric) {
  const root = new T.Scene(),
    bones = [];
  const hinge = 0.95,
    mouth = -0.028,
    end = -1.52;
  const count = 21,
    step = (hinge - end) / count;
  for (let i = 0; i <= count; i++) {
    const bone = new T.Bone();
    bone.name = "Spine" + i;
    bone.position.x = i === 0 ? hinge : -step;
    (i === 0 ? root : bones[i - 1]).add(bone);
    bones.push(bone);
  }
  const jaw = new T.Bone();
  jaw.name = "Mandible";
  jaw.position.y = mouth;
  bones[0].add(jaw);
  bones.push(jaw);
  const pos = [],
    rgb = [],
    index = [],
    joints = [],
    weights = [];
  function point(x, y, z, c, lower = false) {
    const b = lower ? count + 1 : clamp((hinge - x) / step, 0, count);
    const i = Math.floor(b);
    joints.push(i, Math.ceil(b), 0, 0);
    weights.push(1 - b + i, b - i, 0, 0);
    pos.push(x, y, z);
    rgb.push(...c.toArray());
  }
  function rings(rows, sides, vertex) {
    const start = pos.length / 3;
    for (let i = 0; i <= rows; i++)
      for (let j = 0; j < sides; j++) {
        vertex(i / rows, (tau * j) / sides);
        if (!i) continue;
        const a = start + i * sides + j,
          b = start + i * sides + ((j + 1) % sides);
        index.push(a, b, a - sides, b, b - sides, a - sides);
      }
  }
  const random = T.MathUtils.seededRandom;
  random(3789);
  const dots = Array.from({ length: 275 }, () => [
    end + random() * 3.05,
    random() * 0.54 - 0.27,
    0.011 + random() * 0.034,
  ]);
  function skin(x, y) {
    const d = y + 0.011 * sin(8 * x);
    if (electric) {
      const shade = color(0x171738).lerp(
        color(0x545584),
        smoothstep(d, -0.06, 0.14),
      );
      shade.lerp(color(0xff9a35), smoothstep(-d, 0.065, 0.114));
      const edge = 0.016 * sin(14 * x) + 0.004 * sin(44 * x);
      return shade.lerp(
        color(0x36efff),
        0.86 * exp(-(((d - edge) / 0.011) ** 2)),
      );
    }
    const shade = color(0xffdd85).lerp(
      color(0xb78b34),
      smoothstep(y, -0.16, 0.19),
    );
    let nearest = 2;
    for (const [u, v, r] of dots)
      if (abs(x - u) < 0.08)
        nearest = Math.min(nearest, Math.hypot(x - u, y - v) / r);
    nearest += 0.13 * sin(150 * y + 4 * sin(84 * x));
    return shade
      .lerp(color(0x351e24), 1 - smoothstep(nearest, 0.72, 1.08))
      .multiplyScalar(0.82 + 0.25 * random());
  }
  const radius = electric ? 0.124 : 0.17;
  const beam = electric ? 0.122 : 0.138;
  // Fold the cross-section down to a narrow ribbon at the tip. Only
  // the moray has the tall, continuous dorsal crest.
  rings(228, 56, (u, a) => {
    const x = lerp(end, hinge, u),
      h = cos(a);
    const taper = sqrt(1 - (1 - u) ** (electric ? 2.45 : 1.75));
    const width = taper * (0.6 + 0.4 * u);
    const fin =
      (h > 0 ? (electric ? 0 : 0.086) : electric ? 0.082 : 0.052) *
      smoothstep(u, 0, 0.12) *
      (1 - smoothstep(x, h > 0 ? 0.51 : 0.32, 0.93));
    const wave = 0.009 * sin(x * 19);
    const crest = Math.pow(abs(h), 100) * fin;
    const y = h * (taper * radius + crest * (0.95 + 0.05 * sin(93 * x)));
    const c = skin(x, y);
    if (crest > 0.01)
      c.lerp(color(electric ? 0x48deff : 0xfebf49), 0.5 + 0.45 * cos(x * 74));
    point(x, y, beam * width * sin(a) + wave * crest * 8, c);
  });
  // Separate upper and lower oral surfaces with a recessed pink palate.
  const length = electric ? 0.415 : 0.52;
  function faceWidth(u) {
    return beam * sqrt(1 - u ** (electric ? 4 : 2.5)) * (1 - 0.23 * u);
  }
  for (const side of [1, -1]) {
    const lower = side === -1;
    rings(52, 48, (u, a) => {
      const x = hinge + length * u * (lower ? 0.971 : 1);
      const z = faceWidth(u) * sin(a);
      const outer = cos(a) * side >= -1e-5;
      const height =
        (radius - side * mouth) *
        sqrt(1 - u ** (electric ? 5 : 3)) *
        (1 - (electric ? 0.15 : 0.37) * u);
      const y = mouth + 0.024 * u + cos(a) * (outer ? height : 0.009);
      point(x, y, z, outer ? skin(x, y) : color(0x772432), lower);
    });
  }
  function oval(x, y, z, w, h, d, c) {
    rings(10, 18, (u, a) => {
      const r = sin(PI * u);
      point(
        x - w * cos(PI * u),
        y + h * r * cos(a),
        z + d * r * sin(a),
        color(c),
      );
    });
  }
  for (const s of [-1, 1]) {
    const x = hinge + length * 0.56,
      y = 0.058,
      z = s * 0.094;
    oval(x, y, z, 0.054, 0.047, 0.024, 0x23171a);
    oval(
      x + 0.003,
      y,
      z + s * 0.012,
      0.039,
      0.037,
      0.021,
      electric ? 0x2dffff : 0xffae0f,
    );
    oval(x + 0.01, y, z + s * 0.025, 0.021, 0.027, 0.014, 0x080918);
    oval(x + 0.019, y + 0.012, z + s * 0.036, 0.008, 0.008, 0.006, 0xffffff);
    oval(
      hinge + 0.907 * length,
      0.046,
      s * 0.056,
      0.015,
      0.013,
      0.011,
      0x1d1922,
    );
    oval(0.825, 0, s * (beam - 0.005), 0.018, 0.063, 0.008, 0x22161c);
    if (electric) {
      oval(0.735, -0.025, s * 0.142, 0.114, 0.046, 0.039, 0x42488f);
      for (let i = 0; i < 30; i++) {
        const x = 0.8 - 0.066 * i,
          u = (x - end) / (hinge - end),
          y = 0.014 * sin(i * 0.7) + 0.042;
        const z =
          beam *
          (0.6 + 0.4 * u) *
          sqrt(1 - (1 - u) ** 2.45 - (y / radius) ** 2);
        oval(x, y, s * z, 0.011, 0.008, 0.008, 0x88ffff);
      }
    } else {
      for (let i = 0; i < 12; i++)
        for (const sign of [-1, 1]) {
          const u = 0.18 + i * 0.068 + (sign < 0 ? 0.024 : 0),
            x = hinge + length * u;
          const h = (0.032 + 0.02 * random()) * (i === 10 ? 1.52 : 1);
          rings(5, 8, (t, a) => {
            const r = 0.009 * (1 - t);
            point(
              x + r * cos(a) - 0.018 * t * t,
              mouth + 0.024 * u + sign * (0.01 - t * h),
              s * faceWidth(u) * 0.72 + r * sin(a),
              color(0xfff9d1),
              sign < 0,
            );
          });
        }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setIndex(index);
  geometry.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geometry.setAttribute(
    "color",
    new T.Uint8BufferAttribute(
      rgb.map((v) => Math.round(clamp(v, 0, 1) * 255)),
      3,
      true,
    ),
  );
  geometry.setAttribute("skinIndex", new T.Uint16BufferAttribute(joints, 4));
  geometry.setAttribute("skinWeight", new T.Float32BufferAttribute(weights, 4));
  geometry.computeVertexNormals();
  const mesh = new T.SkinnedMesh(
    geometry,
    new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.43,
      side: T.DoubleSide,
    }),
  );
  mesh.name = electric ? "ElectricEel" : "Moray";
  root.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new T.Skeleton(bones));
  function motion(name, duration) {
    const times = Array.from({ length: 49 }, (_, i) => (duration * i) / 48);
    const tracks = bones.map(
      (bone, i) =>
        new T.QuaternionKeyframeTrack(
          bone.name + ".quaternion",
          times,
          times.flatMap((time) => {
            const phase = (tau * time) / duration;
            const snap =
              name === "Snap"
                ? smoothstep(time / duration, 0.08, 0.42) *
                  (1 - smoothstep(time / duration, 0.42, 0.55))
                : 0;
            // Use differences of absolute joint angles to avoid a tail drift.
            const bend = (n) => (0.105 + n * 0.027) * sin(phase - n * 0.43);
            const q =
              bone === jaw
                ? new T.Euler(
                    0,
                    0,
                    electric ? -0.05 : -0.19 - 0.08 * cos(phase) - 0.55 * snap,
                  )
                : new T.Euler(
                    i === 0 ? 0.08 * cos(phase) : 0,
                    bend(i) - (i ? bend(i - 1) : 0),
                    i === 0
                      ? 0.033 * sin(phase) + 0.19 * snap
                      : 0.015 * sin(phase - 0.37 * i),
                  );
            return new T.Quaternion().setFromEuler(q).toArray();
          }),
        ),
    );
    return new T.AnimationClip(name, duration, tracks);
  }
  const clips = [motion("Swim", electric ? 1.86 : 2.45)];
  if (electric) {
    // A stylised halo of branching discharges contracts back into the head.
    const arcs = new T.Group();
    arcs.name = "Arcs";
    arcs.position.x = 1.09;
    root.add(arcs);
    const glow = new T.MeshStandardMaterial({
      emissive: 0x5cdfff,
      color: 0xb8ffff,
    });
    for (let j = 0; j < 7; j++) {
      const a = (tau * j) / 7;
      const path = Array.from({ length: 14 }, (_, k) => {
        const r = 0.078 + 0.315 * sin((PI * k) / 13) + 0.083 * (random() - 0.5);
        return new T.Vector3(
          (k / 13 - 0.66) * 1.08,
          r * cos(a) + 0.11 * (random() - 0.5),
          r * sin(a),
        );
      });
      arcs.add(
        new T.Mesh(
          new T.TubeGeometry(new T.CatmullRomCurve3(path), 39, 0.006, 4),
          glow,
        ),
      );
    }
    const clip = motion("Shock", 1.4);
    clip.tracks.push(
      new T.VectorKeyframeTrack(
        "Arcs.scale",
        [0, 0.4, 0.48, 0.61, 0.68, 0.89, 1.05, 1.4],
        [0.001, 0.001, 1, 0.61, 1, 0.87, 0.001, 0.001].flatMap((v) => [
          v,
          v,
          v,
        ]),
      ),
    );
    arcs.scale.setScalar(0.001);
    clips.push(clip);
  } else clips.push(motion("Snap", 1.25));
  return { root, clips };
}
