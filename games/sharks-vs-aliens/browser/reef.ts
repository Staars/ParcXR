import * as T from "three";
import { environment } from "./room.ts";

const { sin, cos, PI } = Math;
const random = T.MathUtils.seededRandom;

function glowTexture() {
  const data = new Uint8Array(64 * 64 * 4);
  for (let i = 0; i < 4096; i++) {
    const r = Math.hypot((i % 64) - 31.5, Math.floor(i / 64) - 31.5) / 32;
    data.set([255, 255, 255, 255 * Math.max(0, 1 - r) ** 3], i * 4);
  }
  const map = new T.DataTexture(data, 64, 64);
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

const glow = glowTexture();
export function halo(
  parent: T.Object3D,
  color: number,
  size: number,
  x: number,
  y: number,
  z: number,
) {
  const sprite = new T.Sprite(
    new T.SpriteMaterial({
      map: glow,
      color,
      blending: T.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    }),
  );
  sprite.scale.setScalar(size);
  sprite.position.set(x, y, z);
  parent.add(sprite);
  return sprite;
}

// Bubble streams follow the emitter but trail away from the vessel.
// Analytic positions make backward seeks identical to forward playback.
export function bubbles(parent: T.Object3D, count: number, spread: number) {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute(
    "position",
    new T.Float32BufferAttribute(
      Array.from({ length: count * 3 }, () => random()),
      3,
    ),
  );
  const uniforms = {
    time: { value: 0 },
    spread: { value: spread },
    drift: { value: new T.Vector3() },
  };
  const stream = new T.Points(
    geometry,
    new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `
      uniform float time,spread;
      uniform vec3 drift;
      varying float lift;
      void main(){
        float t=fract(position.x+time*(.42+.18*position.y));
        vec3 p=vec3(sin(position.z*83.+8.*t),0.,cos(position.z*73.+t*9.));
        p*=spread*(.1+t*.41)*position.y;
        p+=drift*t;
        p.y+=spread*t*(1.+position.z);
        vec4 v=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*v;
        gl_PointSize=clamp((16.+48.*position.y)*spread/max(.4,-v.z),1.,20.);
        lift=smoothstep(0.,.09,t)*(1.-smoothstep(.42,1.,t));
      }`,
      fragmentShader: `
      varying float lift;
      void main(){
        float d=length(gl_PointCoord-.5);
        float edge=1.-smoothstep(.03,.13,abs(d-.38));
        float highlight=1.-smoothstep(.035,.18,length(gl_PointCoord-vec2(.32,.23)));
        gl_FragColor=vec4(.55,.89,1.,lift*(.29*edge+.7*highlight));
      }`,
    }),
  );
  stream.frustumCulled = false;
  parent.add(stream);
  return (time: number, position: T.Vector3, dx = 0, dz = 0) => {
    stream.visible = time >= 0;
    stream.position.copy(position);
    uniforms.time.value = time;
    uniforms.drift.value.set(dx, 0, dz);
  };
}

// Bands of refracted light travel over the sand. detail shrinks the pattern for smaller scenes.
export function sandMaterial(uniforms: ReturnType<typeof environment>["uniforms"], detail = 1) {
  const sand = new T.MeshStandardMaterial({ color: 0x316676, roughness: 0.8 });
  sand.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { detail: { value: detail } });
    shader.vertexShader =
      "varying vec3 seabed; uniform float detail;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n seabed=position*detail;",
      );
    shader.fragmentShader =
      "varying vec3 seabed; uniform sampler2D water; uniform float clockTime;\n" +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
      vec2 uv=seabed.xz*.069;
      vec2 pattern=texture2D(water,uv+.009*clockTime).rg;
      vec2 refraction=texture2D(water,1.22*uv-.005*clockTime+.032*pattern.g).rg;
      float ripple=sin(seabed.z*10.+seabed.x*5.+sin(2.5*seabed.x));
      outgoingLight*=.22+.16*pattern.g+.08*ripple+.51*pattern.r*refraction.g+.8*pattern.g*refraction.r;
      #include <opaque_fragment>`,
      );
  };
  return sand;
}

export function roughStone(detail = 1) {
  const rock = new T.IcosahedronGeometry(1, detail);
  const surface = rock.attributes.position;
  for (let i = 0; i < surface.count; i++) {
    const x = surface.getX(i),
      y = surface.getY(i),
      z = surface.getZ(i);
    const relief =
      0.97 + 0.11 * sin(x * 17 + y * 9) + 0.09 * cos(z * 14 + y * 7);
    surface.setXYZ(i, x * relief, y * relief, z * relief);
  }
  rock.computeVertexNormals();
  return rock;
}

// Collects branching corals, then draws every twig in one call.
export function corals() {
  const obj = new T.Object3D();
  const branches: T.Matrix4[] = [],
    hues: T.Color[] = [];
  function branch(
    origin: T.Vector3,
    angle: number,
    h: number,
    n: number,
    color: T.Color,
  ) {
    const vector = new T.Vector3(
      sin(angle),
      cos(angle),
      0.47 * (random() - 0.5),
    ).multiplyScalar(h);
    obj.position.copy(origin).addScaledVector(vector, 0.5);
    obj.scale.set(h * 0.118, h * 1.14, h * 0.118);
    obj.quaternion.setFromUnitVectors(
      T.Object3D.DEFAULT_UP,
      vector.clone().normalize(),
    );
    obj.updateMatrix();
    branches.push(obj.matrix.clone());
    hues.push(color.clone().multiplyScalar(1.45 - 0.34 * n));
    if (n === 0) return;
    for (const s of [-1, 1]) {
      branch(
        origin.clone().addScaledVector(vector, 0.6 + 0.4 * random()),
        angle * 0.67 + s * (0.28 + random() * 0.75),
        h * (0.57 + random() * 0.35),
        n - 1,
        color,
      );
    }
  }
  function mesh(material: T.Material = new T.MeshStandardMaterial()) {
    const fans = new T.InstancedMesh(
      new T.CylinderGeometry(0.39, 1, 1, 5),
      material,
      branches.length,
    );
    branches.forEach((matrix, i) => {
      fans.setMatrixAt(i, matrix);
      fans.setColorAt(i, hues[i]);
    });
    return fans;
  }
  return { branch, mesh };
}

// Soft shafts of light, fading with depth.
export function shafts(count: number) {
  return new T.InstancedMesh(
    new T.PlaneGeometry(1, 1),
    new T.ShaderMaterial({
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      vertexShader: `
      varying vec2 coord;
      void main(){
        coord=uv;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
      fragmentShader: `
      varying vec2 coord;
      void main(){
        float core=pow(max(0.,sin(3.14159*coord.x)),2.);
        gl_FragColor=vec4(.28,.82,1.,core*.15*smoothstep(.04,.9,coord.y));
      }`,
    }),
    count,
  );
}

export function shoal() {
  const obj = new T.Object3D();
  const fish = new T.InstancedMesh(
    new T.OctahedronGeometry(1),
    new T.MeshStandardMaterial({ color: 0x092535 }),
    160,
  );
  return {
    fish,
    swim(t: number) {
      for (let j = 0; j < fish.count; j += 2) {
        const i = j / 2;
        const x = sin(i * 4.77) * 5 + t * 0.86 - 6;
        const y = 2.86 + sin(i * 5.77) + 0.31 * sin(0.82 * t + i) + 0.12 * x;
        const z = -9 + cos(i * 13.77) * 3;
        obj.position.set(x, y, z);
        obj.rotation.set(0, 0.14 * cos(8 * t + i), 0.13);
        obj.scale.set(0.22, 0.069, 0.056);
        obj.updateMatrix();
        fish.setMatrixAt(j, obj.matrix);
        obj.position.set(x - 0.215, y - 0.017, z + 0.062 * sin(t * 8 + i));
        obj.scale.set(0.054, 0.068, 0.015);
        obj.updateMatrix();
        fish.setMatrixAt(j + 1, obj.matrix);
      }
      fish.instanceMatrix.needsUpdate = true;
    },
  };
}

export function makeReef(scene: T.Scene) {
  const water = environment(scene);
  scene.fog = new T.FogExp2(0x065374, 0.049);
  const height = (x: number, z: number) =>
    -3.68 +
    0.19 * sin(x * 0.93 + z) +
    0.23 * sin(0.46 * x - z * 0.48) +
    0.1 * cos(2.8 * z + x);
  const floor = new T.PlaneGeometry(90, 72, 160, 130).rotateX(-PI / 2);
  const p = floor.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)));
  floor.computeVertexNormals();
  scene.add(new T.Mesh(floor, sandMaterial(water.uniforms)));
  random(4462);
  const stones = new T.InstancedMesh(
    roughStone(),
    new T.MeshStandardMaterial({ flatShading: true }),
    480,
  );
  const obj = new T.Object3D();
  const { branch, mesh } = corals();
  for (let i = 0; i < stones.count; i++) {
    const close = i % 4 === 0;
    const x = (random() - 0.5) * (close ? 25 : 55);
    const z = close ? random() * 14 - 8 : -14 - random() * 17;
    const h = close
      ? 0.08 + random() ** 3 * 1.08
      : 0.56 + random() ** 3 * (5.2 + Math.min(5, Math.abs(x) * 0.52));
    obj.position.set(x, height(x, z), z);
    obj.rotation.set(random() * 0.48, random() * 7, random() * 0.62);
    obj.scale.set(0.32 + h * 0.61, h, 0.24 + h * 0.53);
    obj.updateMatrix();
    stones.setMatrixAt(i, obj.matrix);
    stones.setColorAt(
      i,
      new T.Color(i % 3 ? 0x123443 : 0x164758).multiplyScalar(
        0.4 + 0.5 * random(),
      ),
    );
    if (i % 8 === 0) {
      const base = obj.position.clone();
      base.y += h * 0.73;
      // Keep branches clear of the tunnel lip.
      if (Math.hypot(x + 2.87, z + 0.93) < 2.1) base.y -= 1.4;
      const tint = new T.Color(
        [0xff7850, 0x2fbfb0, 0xee496b, 0xffac45][Math.floor(random() * 4)],
      );
      for (let j = 0; j < 4; j++)
        branch(base, (j - 1.5) * 0.51, 0.17 + 0.53 * random(), 3, tint);
    }
  }
  scene.add(stones);
  scene.add(mesh());
  const beams = shafts(35);
  for (let i = 0; i < beams.count; i++) {
    obj.position.set(random() * 35 - 18, 6, -6 - 12 * random());
    obj.rotation.set(0, 0, -0.43 + 0.03 * random());
    obj.scale.set(0.55 + random() ** 2 * 5, 25, 1);
    obj.updateMatrix();
    beams.setMatrixAt(i, obj.matrix);
  }
  scene.add(beams);
  const { fish, swim } = shoal();
  scene.add(fish);
  let previous = 0;
  return {
    illuminate: water.illuminate,
    advance(t: number, camera: T.Camera) {
      water.update(t - previous, camera);
      previous = t;
      swim(t);
    },
  };
}

type Ring = readonly [radius: number, depth: number, color: number];

// Each ring continues the previous one, from the black recess out to the face of the rock.
export function cleftWall(rings: readonly Ring[]) {
  const pts = [],
    rgb = [],
    indices = [];
  const sides = 38;
  for (const [j, [radius, depth, color]] of rings.entries()) {
    for (let i = 0; i < sides; i++) {
      const a = (i * 2 * PI) / sides;
      const crag =
        0.073 * sin(7 * a + 0.5) + 0.058 * cos(4 * a) + 0.11 * sin(3 * a + 1);
      const r = radius * (1 + crag + 0.038 * sin(12 * a + j * 2));
      const z =
        depth +
        Math.min(1, radius) *
          (0.19 * cos(11 * a + 0.71 * j) + 0.12 * sin(5 * a + 2 * j));
      pts.push(1.34 * r * cos(a), r * sin(a), z);
      rgb.push(
        ...new T.Color(color)
          .multiplyScalar(0.82 + 0.24 * sin(i * 3.1 + j))
          .toArray(),
      );
      if (j) {
        const p = j * sides + i,
          q = j * sides + ((i + 1) % sides);
        indices.push(p - sides, p, q, p - sides, q, q - sides);
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(pts, 3));
  geo.setAttribute("color", new T.Float32BufferAttribute(rgb, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new T.Mesh(
    geo,
    new T.MeshStandardMaterial({
      flatShading: true,
      vertexColors: true,
      side: T.DoubleSide,
    }),
  );
}

// Attenuate the light on the skin as it crosses the lip into shadow. Later changes to
// mouth and outward move the shadow along.
export function shadeInCleft(
  actor: T.Object3D,
  mouth: T.Vector3,
  outward: T.Vector3,
  reach = 1,
) {
  actor.traverse((obj) => {
    if (!(obj instanceof T.SkinnedMesh)) return;
    const material = obj.material as T.MeshStandardMaterial;
    const lights = material.onBeforeCompile;
    material.customProgramCacheKey = () => "cleft";
    material.onBeforeCompile = (shader, renderer) => {
      lights.call(material, shader, renderer);
      shader.uniforms.mouth = { value: mouth };
      shader.uniforms.outward = { value: outward };
      shader.uniforms.reach = { value: reach };
      shader.fragmentShader =
        "uniform vec3 mouth; uniform vec3 outward; uniform float reach;\n" +
        shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          `
        float distanceFromLip=dot(lightPos-mouth,outward)/reach;
        outgoingLight*=.008+.992*smoothstep(-.77,.57,distanceFromLip);
        #include <opaque_fragment>`,
        );
    };
  });
}

// A rough opening in the left wall of the ravine.
export function makeCleft(
  parent: T.Group,
  centre: T.Vector3,
  normal: T.Vector3,
) {
  const wall = new T.Group();
  wall.name = "Cleft";
  wall.position.copy(centre);
  wall.rotation.y = Math.atan2(normal.x, normal.z);
  parent.add(wall);
  wall.updateMatrix();
  wall.add(
    cleftWall([
      [0, -1.45, 0x000106],
      [0.83, -1.28, 0x010509],
      [1, -0.38, 0x06121c],
      [1.06, 0, 0x193442],
      [1.23, 0.14, 0x285868],
      [1.61, 0.12, 0x275567],
      [2.28, -0.09, 0x12313e],
      [3.3, -0.24, 0x1b4255],
      [6, -0.83, 0x184256],
      [10, -1.81, 0x1c4451],
    ]),
  );
  const recess = new T.Mesh(
    new T.CircleGeometry(1.48, 48),
    new T.MeshBasicMaterial({ color: 0x01050a, fog: false }),
  );
  recess.scale.x = 1.35;
  recess.position.z = -0.66;
  wall.add(recess);
  const stone = new T.IcosahedronGeometry(1, 1);
  const cliffs = new T.InstancedMesh(
    stone,
    new T.MeshStandardMaterial({ flatShading: true }),
    110,
  );
  const obj = new T.Object3D();
  for (let i = 0; i < cliffs.count; i++) {
    const a = 2.39 * i;
    if (i < 64) {
      const size = 0.41 + 0.84 * Math.abs(sin(i * 47));
      const r = 2.21 + size + 2 * sin(17 * i) ** 2;
      obj.position.set(r * cos(a), r * sin(a), -0.38);
      obj.scale.set(size, 0.55 + size, 0.71 * size);
    } else {
      // The opposite outcrop leaves an open channel for the diver.
      obj.position.set(
        1.3 + 6 * cos(a),
        -3.1 + 1.62 * sin(a * 7),
        -6 + 0.76 * cos(a * 3),
      );
      obj.scale.set(1.46, 2.25 + 3.46 * sin(i * 7) ** 2, 1.63);
    }
    obj.rotation.set(0.19 * cos(a), a, 0.23 * sin(a));
    obj.updateMatrix();
    if (i < 64) obj.matrix.premultiply(wall.matrix);
    cliffs.setMatrixAt(i, obj.matrix);
    cliffs.setColorAt(i, new T.Color(i % 3 ? 0x153747 : 0x295160));
  }
  parent.add(cliffs);
}
