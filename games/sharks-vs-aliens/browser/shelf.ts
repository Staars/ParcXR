import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Place } from "./level-sim.ts";
import { environment } from "./room.ts";
import { cleftWall, corals, roughStone, sandMaterial, shafts, shoal } from "./reef.ts";

const { sin, cos, PI, abs, max, hypot } = Math;
const { smoothstep } = T.MathUtils;
const random = T.MathUtils.seededRandom;
type Water = ReturnType<typeof environment>["uniforms"];

// Moving light nets on rock, coral and marble, matching the pattern on the animals.
export function caustics<M extends T.MeshStandardMaterial>(material: M, uniforms: Water, sway = false) {
  material.customProgramCacheKey = () => "shelf" + sway;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      "varying vec3 lightPos; uniform float clockTime;\n" +
      shader.vertexShader
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          ${sway ? `
          vec3 foot=instanceMatrix[3].xyz;
          float bend=position.y*position.y;
          transformed.x+=bend*(.34*sin(clockTime*1.1+foot.x*2.3+foot.z*1.7)+.12*sin(clockTime*2.7+foot.x*9.));
          transformed.z+=bend*.2*cos(clockTime*.9+foot.z*3.1+foot.x);` : ""}`,
        )
        .replace(
          "#include <project_vertex>",
          `#include <project_vertex>
          vec4 placed=vec4(transformed,1.);
          #ifdef USE_INSTANCING
          placed=instanceMatrix*placed;
          #endif
          lightPos=(modelMatrix*placed).xyz;`,
        );
    shader.fragmentShader =
      "varying vec3 lightPos; uniform sampler2D water; uniform float clockTime;\n" +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
        vec3 worldN=inverseTransformDirection(normal,viewMatrix);
        vec2 uv=(lightPos.xz+lightPos.y*vec2(.57,.72))*.31;
        float t=clockTime*.018;
        vec2 pattern=texture2D(water,uv+t).rg;
        vec2 glints=texture2D(water,uv*1.32-t+.07*pattern.y).rg;
        float sun=max(0.,.2+.8*worldN.y);
        outgoingLight*=.62+sun*(.5*pattern.y+.9*glints.y*pattern.y+1.3*glints.x*pattern.y+.9*pattern.x*glints.y);
        #include <opaque_fragment>`,
      );
  };
  return material;
}

// A pierced mound. Local +Z leads out of the hole.
const hole = 0.105;
const mound = [
  [0, -3.1, 0x000106],
  [0.84, -2.9, 0x00040a],
  [1, -0.7, 0x06131d],
  [1.05, 0, 0x1c3d4c],
  [1.24, 0.2, 0x2f6474],
  [1.62, 0.06, 0x2c5b6b],
  [2.05, -0.5, 0x1b4252],
  [2.5, -1.4, 0x1c475a],
  [2.95, -2.7, 0x173c4c],
  [3.3, -4.2, 0x173c4c],
  [3.6, -6.4, 0x12303d],
] as const;

export type Den = { mouth: T.Vector3; outward: T.Vector3 };

// The reef the home stands on. Indoors, sand drifts, corals and dens grow through the floor.
export function makeShelf(scene: T.Scene, place: Place) {
  const room = environment(scene);
  const { uniforms } = room;
  scene.fog = new T.FogExp2(0x07587a, 0.075);
  const obj = new T.Object3D();
  const corners = place.rooms.flatMap((r) => r.corners);
  const [x0, x1] = [Math.min(...corners.map((c) => c[0])), max(...corners.map((c) => c[0]))];
  const [z0, z1] = [Math.min(...corners.map((c) => c[2])), max(...corners.map((c) => c[2]))];
  // Distance outside the bounds of the home, and the drifts inside it.
  const outside = (x: number, z: number) => hypot(max(x0 - x, 0, x - x1), max(z0 - z, 0, z - z1));
  // Drifts stay on their side of the walls.
  const bounds = place.rooms.map(({ corners: c }) => [0, 2].map((k) => [Math.min(...c.map((p) => p[k])), max(...c.map((p) => p[k]))]));
  const roomAt = (x: number, z: number) => {
    const away = bounds.map(([[a, b], [c, d]]) => max(a - x, x - b, c - z, z - d));
    return away.indexOf(Math.min(...away));
  };
  const drifts: [number, number, number, number][] = [
    ...corners.map(([x, , z], i): [number, number, number, number] => [x, z, 0.07 + 0.03 * sin(i * 5), 0.3]),
    ...place.dens.map(({ mouth, out }): [number, number, number, number] => [mouth[0] - out[0] * 0.1, mouth[2] - out[2] * 0.1, 0.16, 0.3]),
    [place.lantern[0], place.lantern[2], 0.05, 0.36],
  ];
  const indoors = (x: number, z: number) => {
    let h = -0.034 + 0.012 * sin(x * 7 + z * 5) + 0.008 * cos(z * 13 - x * 9);
    const here = roomAt(x, z);
    for (const [cx, cz, top, r] of drifts) if (roomAt(cx, cz) === here) h += top * Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (r * r));
    return h;
  };
  const height = (x: number, z: number) => {
    const d = outside(x, z);
    if (d === 0) return indoors(x, z);
    return -0.05 + 0.06 * sin(x * 2.1 + z * 1.3) * smoothstep(d, 0, 1) + 0.04 * cos(z * 3.1 - x * 1.4) * smoothstep(d, 0, 1)
      + 0.4 * smoothstep(d + 0.8 * sin(x * 0.7 + z), 1.2, 5) - 2.6 * smoothstep(d + 0.7 * sin(x * 0.8), 6, 12);
  };
  const sand = sandMaterial(uniforms, 2.6);
  sand.color.set(0x5b9aa0);
  function ground(w: number, d: number, cells: number, cellsZ: number, x: number, z: number, shape: (x: number, z: number) => number) {
    const g = new T.PlaneGeometry(w, d, cells, cellsZ).rotateX(-PI / 2).translate(x, 0, z);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, shape(p.getX(i), p.getZ(i)));
    g.computeVertexNormals();
    scene.add(new T.Mesh(g, sand));
  }
  ground(48, 48, 200, 200, 0.7, 0, (x, z) => (outside(x, z) < 0.01 ? -0.3 : height(x, z)));
  ground(x1 - x0 + 0.5, z1 - z0 + 0.5, 90, 130, (x0 + x1) / 2, (z0 + z1) / 2, (x, z) => (outside(x, z) > 0 ? height(x, z) : indoors(x, z)));

  random(9137);
  const stones: [T.Matrix4, T.Color][] = [];
  const crags: [T.Matrix4, T.Color][] = [];
  function rock(list: typeof stones, x: number, y: number, z: number, w: number, h: number, d: number, shade = 1, tilt = 0.25) {
    obj.position.set(x, y, z);
    obj.rotation.set((random() - 0.5) * tilt, random() * 6.3, (random() - 0.5) * tilt);
    obj.scale.set(w, h, d);
    obj.updateMatrix();
    const color = new T.Color(random() < 0.35 ? 0x3a7482 : 0x28596a).multiplyScalar(shade * (0.72 + 0.4 * random()));
    list.push([obj.matrix.clone(), color]);
  }
  const reef = corals();
  const tones = [0xff7850, 0x2fbfb0, 0xee496b, 0xffac45, 0xb06be0].map((c) => new T.Color(c));
  function thicket(x: number, y: number, z: number, size: number, tone: number, stems = 5) {
    const base = new T.Vector3(x, y, z);
    for (let j = 0; j < stems; j++) {
      base.set(x + (random() - 0.5) * size * 0.5, y, z + (random() - 0.5) * size * 0.4);
      reef.branch(base, (j / (stems - 1) - 0.5) * 1.5, size * (0.28 + 0.2 * random()), 3, tones[tone]);
    }
  }

  // Outcrops frame the window and the front door and hide the water where the divers come from.
  for (const { kind, a, b, beyond } of place.openings) {
    if (beyond >= 0) continue;
    const cx = (a[0] + b[0]) / 2, cz = a[2], s = Math.sign(cz);
    const wide = kind === "window" ? 1 : 0.8;
    for (const [dx, dz, y, w, h, d] of [
      [-1.5, 1.7, 0.4, 0.55, 1.0, 0.45], [-2.2, 2.4, 0.6, 0.8, 1.7, 0.7], [1.75, 2.1, 0.4, 0.5, 1.15, 0.45],
      [2.6, 2.9, 0.6, 0.9, 2.0, 0.8], [-0.7, 3.4, 0.2, 0.5, 0.55, 0.4], [0.9, 4.0, 0.2, 0.6, 0.8, 0.5], [0.1, 2.0, 0.02, 0.24, 0.16, 0.2],
    ])
      rock(crags, cx + dx * wide, y - 0.1, cz + s * dz, w, h, d, 0.95, 0.14);
    thicket(cx - 1.25 * wide, 0.55, cz + s * 1.5, 0.42, 2, 7);
    thicket(cx + 0.95 * wide, 0.22, cz + s * 1.6, 0.46, 0, 7);
    thicket(cx - 0.35, 0.02, cz + s * 1.9, 0.34, 3, 6);
    thicket(cx + 1.6 * wide, 0.95, cz + s * 1.9, 0.4, 4, 6);
  }

  // Each den is a pierced outcrop that climbs the wall from the sand.
  const doors: Den[] = place.dens.map(({ mouth, out }) => ({
    mouth: new T.Vector3(...mouth),
    outward: new T.Vector3(...out).normalize(),
  }));
  const dens = doors.map((d) => d.mouth);
  const forward = new T.Vector3(0, 0, 1);
  // Pushes a point that lies behind a wall of the den's room back into the masonry.
  function hold(p: T.Vector3, around: T.Vector3, margin: number) {
    const { corners: c } = place.rooms.find(({ corners }) =>
      [0, 2].every((k) => around.getComponent(k) > Math.min(...corners.map((p) => p[k])) && around.getComponent(k) < max(...corners.map((p) => p[k]))))!;
    p.x = T.MathUtils.clamp(p.x, Math.min(...c.map((q) => q[0])) + margin, max(...c.map((q) => q[0])) - margin);
    p.z = T.MathUtils.clamp(p.z, Math.min(...c.map((q) => q[2])) + margin, max(...c.map((q) => q[2])) - margin);
  }
  const piece = cleftWall(mound), mounds: T.BufferGeometry[] = [];
  const well = new T.CircleGeometry(1.25, 30);
  const wells = new T.InstancedMesh(well, new T.MeshBasicMaterial({ color: 0x00050a, fog: false }), dens.length);
  const corner = new T.Vector3();
  doors.forEach(({ mouth, outward }, i) => {
    obj.position.copy(mouth);
    obj.quaternion.setFromUnitVectors(forward, outward);
    obj.rotateZ(i * 2.2);
    // A shallow throat keeps the dark end in front of the wall.
    obj.scale.set(hole, hole, 0.55 * hole);
    obj.updateMatrix();
    const shape = piece.geometry.clone().applyMatrix4(obj.matrix), at = shape.attributes.position;
    for (let k = 0; k < at.count; k++) {
      hold(corner.fromBufferAttribute(at, k), mouth, -0.03);
      at.setXYZ(k, corner.x, corner.y, corner.z);
    }
    mounds.push(shape);
    obj.position.addScaledVector(outward, -0.9 * hole);
    obj.updateMatrix();
    wells.setMatrixAt(i, obj.matrix);
    // Boulders carry the mouth. They stay on this side of the wall.
    const back = new T.Vector3(outward.x, 0, outward.z).normalize();
    const flank = new T.Vector3(back.z, 0, -back.x);
    for (let k = 0; k < 17; k++) {
      const y = 0.05 + 0.82 * (k / 16), wide = 0.27 - 0.13 * (k / 16);
      const across = ((k % 3) - 1) * wide * (0.75 + 0.3 * random()), size = 0.115 + 0.05 * random() + 0.04 * (1 - k / 16);
      obj.position.copy(mouth).addScaledVector(back, -0.06 + 0.05 * random()).addScaledVector(flank, across);
      hold(obj.position, mouth, size - 0.05);
      rock(stones, obj.position.x, y, obj.position.z, size * 1.1, size * 1.15, size, 1, 0.7);
    }
    // Rubble covers the mound from behind the lip to the wall, so it looks solid from every side.
    const sides = at.count / mound.length;
    for (let ring = 6; ring < mound.length; ring++)
      for (let k = ring % 3; k < sides; k += 3) {
        const size = (ring === 6 ? 0.045 : 0.07) + 0.025 * random();
        corner.fromBufferAttribute(at, ring * sides + k);
        if (corner.y < 0.1 || abs((corner.x - mouth.x) * flank.x + (corner.z - mouth.z) * flank.z) > 0.31) continue;
        hold(corner, mouth, size - 0.08);
        rock(stones, corner.x, corner.y, corner.z, size * 1.15, size, size * 1.1, 1, 0.7);
      }
    for (const s of [-1, 1]) {
      obj.position.copy(mouth).addScaledVector(flank, s * 0.24).addScaledVector(back, 0.03);
      thicket(obj.position.x, 0.72 + 0.1 * s, obj.position.z, 0.17, s > 0 ? i : (i + 3) % 5, 5);
      obj.position.addScaledVector(flank, s * 0.1).addScaledVector(back, 0.1);
      thicket(obj.position.x, 0.06, obj.position.z, 0.24, (i + s + 5) % 5, 5);
    }
  });
  scene.add(new T.Mesh(mergeGeometries(mounds)!, caustics(piece.material as T.MeshStandardMaterial, uniforms)), wells);

  // Growth in the corners of the rooms.
  for (const [i, [x, , z]] of corners.entries()) {
    const others = place.rooms.find((r) => r.corners.includes(corners[i]))!.corners;
    const mx = others.reduce((s, c) => s + c[0], 0) / others.length, mz = others.reduce((s, c) => s + c[2], 0) / others.length;
    const ix = Math.sign(mx - x), iz = Math.sign(mz - z);
    if (dens.some((d) => hypot(d.x - x, d.z - z) < 0.5) || abs(z - 0.12) < 0.05) continue;
    for (let k = 0; k < 4; k++) {
      const s = 0.05 + 0.08 * random();
      rock(stones, x + ix * (0.1 + 0.28 * random()), 0.02, z + iz * (0.1 + 0.28 * random()), s * 1.3, s, s, 1.05, 0.8);
    }
    thicket(x + ix * 0.17, 0.07, z + iz * 0.17, 0.36, i % 5, 7);
    thicket(x + ix * 0.4, 0.02, z + iz * 0.14, 0.2, (i + 2) % 5, 5);
  }
  // Scattered stones outside.
  for (let i = 0; i < 130; i++) {
    const x = 0.7 + (random() - 0.5) * 15, z = (random() - 0.5) * 17;
    if (outside(x, z) < 0.35) continue;
    const size = 0.04 + 0.2 * random() ** 3;
    rock(stones, x, height(x, z) + size * 0.2, z, size * 1.5, size, size * 1.2, 1, 0.8);
    if (i % 5 === 0) thicket(x, height(x, z) + size * 0.6, z, 0.24 + 0.2 * random(), Math.floor(random() * 5), 4);
  }
  // Pinnacles rise from below the break as silhouettes in the haze.
  for (let i = 0; i < 64; i++) {
    const a = (i * 2 * PI) / 64 + 0.05 * random(), far = 7.2 + 7 * random();
    const x = 0.7 + far * sin(a), z = far * cos(a);
    const h = 1.1 + 2.6 * random() + 0.12 * far * random();
    rock(crags, x, height(x, z) + h * 0.35, z, 0.5 + 0.34 * h, h * 1.15, 0.5 + 0.3 * h, 0.75, 0.16);
  }
  for (const [list, detail] of [[stones, 3], [crags, 4]] as const) {
    const mesh = new T.InstancedMesh(roughStone(detail), caustics(new T.MeshStandardMaterial({ flatShading: true, roughness: 0.92 }), uniforms), list.length);
    list.forEach(([matrix, color], i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, color);
    });
    scene.add(mesh);
  }
  scene.add(reef.mesh(caustics(new T.MeshStandardMaterial({ roughness: 0.7 }), uniforms)));

  // Sea grass bends with the swell.
  const blade = new T.PlaneGeometry(0.055, 1, 1, 6).translate(0, 0.5, 0);
  const b = blade.attributes.position;
  for (let i = 0; i < b.count; i++) b.setX(i, b.getX(i) * (1 - b.getY(i) ** 2));
  blade.computeVertexNormals();
  const tufts: [number, number, number, number][] = [];
  for (const [x, z, n, r, h] of [
    [-1.05, -2.5, 26, 0.13, 0.42], [2.55, -0.3, 30, 0.14, 0.5], [2.56, -2.45, 24, 0.12, 0.36], [-1.1, -0.25, 22, 0.12, 0.3],
    [0.63, 2.8, 24, 0.1, 0.4], [0.64, 0.9, 16, 0.08, 0.24], [-0.65, 2.3, 18, 0.08, 0.3],
    [1.2, -4.3, 40, 0.3, 0.5], [2.9, -4.6, 40, 0.35, 0.6], [0.4, -5.6, 44, 0.5, 0.6], [2.2, -6.6, 44, 0.5, 0.6],
    [-0.8, 4.5, 40, 0.3, 0.5], [1.1, 4.7, 40, 0.3, 0.55], [-3, 0, 44, 0.5, 0.6], [4.2, 1.2, 44, 0.5, 0.6],
  ])
    for (let i = 0; i < n; i++) {
      const a = random() * 6.3, d = r * Math.sqrt(random());
      tufts.push([x + d * cos(a), z + d * sin(a), h * (0.55 + 0.6 * random()), a]);
    }
  const grass = new T.InstancedMesh(blade, caustics(new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: 0.8 }), uniforms, true), tufts.length);
  tufts.forEach(([x, z, h, a], i) => {
    obj.position.set(x, height(x, z) - 0.02, z);
    obj.rotation.set(0, a, 0);
    obj.scale.set(0.7 + 0.5 * h, h, 1);
    obj.updateMatrix();
    grass.setMatrixAt(i, obj.matrix);
    grass.setColorAt(i, new T.Color(0x3f9a6e).lerp(new T.Color(0x9bbf4a), random() * 0.7).multiplyScalar(0.7 + 0.5 * random()));
  });
  scene.add(grass);

  // Fallen colonnade of an Atlantean way station, in the style of the city.
  const shaft = new T.CylinderGeometry(0.86, 1, 1, 40, 1);
  const s = shaft.attributes.position;
  for (let i = 0; i < s.count; i++) {
    const a = Math.atan2(s.getZ(i), s.getX(i)), flute = 1 - 0.07 * (0.5 + 0.5 * cos(a * 14));
    s.setXYZ(i, s.getX(i) * flute, s.getY(i), s.getZ(i) * flute);
  }
  shaft.computeVertexNormals();
  const slab = new T.BoxGeometry(2.7, 0.24, 2.7);
  const columns: [number, number, number, number, number, number][] = [
    // x, z, radius, height, lean, capital
    [0.55, -6.9, 0.16, 1.9, 0.05, 1], [1.3, -7.6, 0.16, 1.15, -0.06, 0], [2.75, -7.4, 0.16, 2.2, 0.03, 1], [3.7, -6.7, 0.16, 0.8, 0.1, 0],
    [-1.0, 7.0, 0.16, 2.0, 0.04, 1], [0.9, 7.6, 0.16, 1.4, -0.05, 0],
  ];
  const marble = caustics(new T.MeshStandardMaterial({ color: 0x86b4bb, roughness: 0.8 }), uniforms);
  const ruin: T.BufferGeometry[] = [];
  function part(shape: T.BufferGeometry, matrix: T.Matrix4) {
    ruin.push((shape.index ? shape.toNonIndexed() : shape.clone()).applyMatrix4(matrix));
  }
  const stand = new T.Matrix4();
  for (const [x, z, radius, h, lean, capital] of columns) {
    obj.position.set(x, height(x, z) - 0.06, z);
    obj.rotation.set(lean * 0.6, 0.3, lean);
    obj.scale.setScalar(1);
    obj.updateMatrix();
    stand.copy(obj.matrix);
    const put = (shape: T.BufferGeometry, y: number, w: number, tall: number) =>
      part(shape, new T.Matrix4().makeScale(w, tall, w).setPosition(0, y, 0).premultiply(stand));
    put(slab, 0.05, radius, radius * 1.6);
    put(shaft, h / 2 + 0.05, radius, h);
    if (capital) {
      put(slab, h + 0.09, radius * 0.92, radius * 1.4);
      put(shaft, h + 0.03, radius * 1.22, 0.05);
    }
  }
  obj.position.set(2.0, height(2.0, -6.4) + 0.1, -6.4);
  obj.rotation.set(0, 0.5, PI / 2 - 0.04);
  obj.scale.set(0.15, 1.1, 0.15);
  obj.updateMatrix();
  part(shaft, obj.matrix);
  scene.add(new T.Mesh(mergeGeometries(ruin)!, marble));
  for (const g of ruin) g.dispose();

  const beams = shafts(26);
  for (let i = 0; i < beams.count; i++) {
    const s = i % 3 ? -1 : 1;
    obj.position.set(random() * 13 - 5.5, 2.7, s * (4.4 + 5 * random()));
    obj.rotation.set(0, 0, -0.43 + 0.05 * random());
    obj.scale.set(0.2 + random() ** 2 * 1.9, 9, 1);
    obj.updateMatrix();
    beams.setMatrixAt(i, obj.matrix);
  }
  beams.renderOrder = -0.5;
  scene.add(beams);

  const school = new T.Group();
  school.position.set(1.5, -0.3, -1.2);
  school.scale.setScalar(0.55);
  const { fish, swim } = shoal();
  fish.frustumCulled = false;
  school.add(fish);
  scene.add(school);

  return {
    uniforms,
    doors,
    height,
    illuminate: room.illuminate,
    lights: room.lights,
    advance(dt: number, camera: T.Camera) {
      room.update(dt, camera);
      // The school crosses the background, then returns from the far side.
      swim((uniforms.clockTime.value % 44) - 8);
    },
  };
}
export type Shelf = ReturnType<typeof makeShelf>;
