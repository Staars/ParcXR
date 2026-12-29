import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { halo } from "./reef.ts";

const { sin, cos, PI } = Math;
const { lerp, smoothstep, damp } = T.MathUtils;
const gold = new T.Color(0xffc45c);
const v = (x: number, y: number, z = 0) => new T.Vector3(x, y, z);

function tube(points: T.Vector3[], radius: number, taper = 1, segments = 40, sides = 10) {
  const curve = new T.CatmullRomCurve3(points);
  const geometry = new T.TubeGeometry(curve, segments, radius, sides);
  const p = geometry.attributes.position, centre = v(0, 0);
  for (let i = 0; i <= segments; i++) {
    curve.getPointAt(i / segments, centre);
    const scale = lerp(1, taper, i / segments);
    for (let j = 0; j <= sides; j++) {
      const k = i * (sides + 1) + j;
      p.setXYZ(k, lerp(centre.x, p.getX(k), scale), lerp(centre.y, p.getY(k), scale), lerp(centre.z, p.getZ(k), scale));
    }
  }
  return geometry;
}
function lathe(profile: [radius: number, height: number][], sides = 28) {
  return new T.LatheGeometry(profile.map(([r, y]) => new T.Vector2(r, y)), sides);
}
function ring(radius: number, thickness: number, y: number) {
  return new T.TorusGeometry(radius, thickness, 8, 36).rotateX(PI / 2).translate(0, y, 0);
}
// Volutes finish each scroll like the capital of a column.
function volute(x: number, y: number, side: number, size: number) {
  return Array.from({ length: 22 }, (_, i) => {
    const a = i * 0.46, r = size * (1 - i / 24);
    return v(x + side * (r * cos(a) - size), y + r * sin(a));
  });
}

// A small gradient room gives the metal something to reflect under water.
function reflections(renderer: T.WebGLRenderer) {
  const room = new T.Scene();
  const shell = new T.Mesh(
    new T.SphereGeometry(8, 24, 16),
    new T.ShaderMaterial({
      side: T.BackSide,
      vertexShader: "varying vec3 d; void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: `varying vec3 d;
      void main(){
        vec3 n=normalize(d);
        vec3 c=mix(vec3(.01,.05,.09),vec3(.1,.46,.62),smoothstep(-.4,.9,n.y));
        c+=vec3(2.6,3.1,3.)*smoothstep(.86,.97,dot(n,normalize(vec3(-.5,.75,.45))));
        c+=vec3(.9,.55,.22)*smoothstep(.7,.95,dot(n,normalize(vec3(.75,-.1,.6))));
        gl_FragColor=vec4(c,1.);
      }`,
    }),
  );
  room.add(shell);
  const maker = new T.PMREMGenerator(renderer);
  const target = maker.fromScene(room, 0.02);
  maker.dispose();
  shell.geometry.dispose();
  shell.material.dispose();
  return target.texture;
}

// The origin is the point the divers reach. Five lamps ring the stem and a lyre-shaped
// stand leaves the view to the centre den open.
export function makeLantern(renderer: T.WebGLRenderer, count: number, drop: number) {
  const root = new T.Group();
  root.name = "Lantern";
  const envMap = reflections(renderer);
  const bronze = new T.MeshStandardMaterial({ color: 0xd9924a, metalness: 0.88, roughness: 0.34, envMap, envMapIntensity: 1.5 });
  const patina = new T.MeshStandardMaterial({ color: 0x1f9d97, metalness: 0.6, roughness: 0.3, envMap, envMapIntensity: 1.6 });
  const marble = new T.MeshStandardMaterial({ color: 0x7ea3ab, roughness: 0.75 });
  const metal: T.BufferGeometry[] = [], stone: T.BufferGeometry[] = [], domes: T.BufferGeometry[] = [];

  // Stem, core and crown.
  metal.push(
    lathe([[0, -0.2], [0.012, -0.19], [0.02, -0.165], [0.011, -0.15], [0.034, -0.12], [0.05, -0.09], [0.046, -0.066],
      [0.024, -0.05], [0.017, -0.03], [0.015, 0.05], [0.019, 0.075], [0.04, 0.09], [0.044, 0.1], [0, 0.101]]),
    lathe([[0.012, 0.145], [0.017, 0.152], [0.009, 0.165], [0.013, 0.176], [0.005, 0.195], [0, 0.235]], 16),
    ring(0.05, 0.0035, -0.09), ring(0.046, 0.0042, 0.102), ring(0.02, 0.003, -0.165),
  );
  domes.push(lathe([[0.041, 0.104], [0.04, 0.116], [0.033, 0.132], [0.02, 0.144], [0, 0.149]]));
  for (let i = 0; i < 10; i++) {
    const a = (i * PI) / 5;
    metal.push(tube([v(0.0415, 0.104), v(0.0405, 0.117), v(0.0335, 0.133), v(0.02, 0.1455), v(0.004, 0.1505)], 0.0016, 1, 10, 5).rotateY(a));
    metal.push(new T.CylinderGeometry(0.0028, 0.0028, 0.1, 6).translate(0.0165, 0.012, 0).rotateY(a));
  }

  // Lyre stand on two stepped plinths.
  for (const side of [-1, 1]) {
    metal.push(
      tube([v(side * 0.36, -drop + 0.1), v(side * 0.42, -0.66), v(side * 0.36, -0.4), v(side * 0.21, -0.25), v(side * 0.08, -0.2), v(0, -0.166)], 0.0175, 0.5, 60),
      tube(volute(side * 0.365, -0.375, side, 0.05), 0.0088, 0.3, 60, 8),
      tube(volute(side * 0.2, -0.242, -side, 0.034), 0.0066, 0.3, 50, 8),
      ring(0.03, 0.0075, 0).translate(side * 0.418, -0.655, 0),
      ring(0.026, 0.006, 0).translate(side * 0.417, -0.63, 0),
      lathe([[0.062, -drop + 0.06], [0.05, -drop + 0.09], [0.028, -drop + 0.12], [0.02, -drop + 0.16]]).translate(side * 0.365, 0, 0),
    );
    stone.push(
      new T.CylinderGeometry(0.13, 0.145, 0.07, 8).translate(side * 0.365, -drop - 0.0, 0),
      new T.CylinderGeometry(0.095, 0.105, 0.06, 8).translate(side * 0.365, -drop + 0.045, 0),
    );
  }

  // Curled arms, each ending in a cup, ribs and a cap around one flame.
  const reach = 0.158;
  const spots = Array.from({ length: count }, (_, i) => {
    const a = (i * 2 * PI) / count;
    const turn = PI / 2 - a;
    const local: T.BufferGeometry[] = [
      tube([v(0.03, -0.085), v(0.075, -0.125), v(0.125, -0.13), v(reach + 0.012, -0.1), v(reach, -0.062)], 0.0085, 0.6, 30, 8),
      tube(volute(0.088, -0.092, -1, 0.02), 0.0042, 0.35, 30, 6),
      lathe([[0, -0.068], [0.012, -0.066], [0.026, -0.052], [0.031, -0.041], [0.028, -0.039], [0, -0.041]], 20).translate(reach, 0, 0),
      lathe([[0.034, 0.041], [0.031, 0.049], [0.017, 0.058], [0.012, 0.068], [0.005, 0.073], [0.007, 0.079], [0, 0.092]], 20).translate(reach, 0, 0),
      ring(0.0315, 0.003, -0.04).translate(reach, 0, 0),
      ring(0.034, 0.0032, 0.042).translate(reach, 0, 0),
    ];
    for (let k = 0; k < 5; k++) {
      const b = (k * 2 * PI) / 5 + 0.6;
      local.push(tube([v(0.03, -0.04), v(0.041, -0.015), v(0.041, 0.015), v(0.033, 0.041)], 0.0021, 1, 10, 5).rotateY(b).translate(reach, 0, 0));
    }
    metal.push(...local.map((g) => g.rotateY(turn - PI)));
    return v(reach, 0).applyAxisAngle(v(0, 1), turn - PI);
  });
  const parts: [T.BufferGeometry[], T.Material][] = [[metal, bronze], [domes, patina], [stone, marble]];
  for (const [list, material] of parts) {
    root.add(new T.Mesh(mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)))!, material));
    for (const g of list) g.dispose();
  }

  // A flame and its glass share one instance per lamp. Color and scale carry the state.
  const still = new T.Object3D();
  const flameShape = lathe([[0, -0.03], [0.011, -0.022], [0.0155, -0.008], [0.012, 0.01], [0.005, 0.026], [0, 0.037]], 14);
  const flames = new T.InstancedMesh(flameShape, new T.MeshBasicMaterial({ fog: false }), count);
  const glass = new T.InstancedMesh(
    lathe([[0.026, -0.04], [0.036, -0.02], [0.0385, 0.002], [0.036, 0.024], [0.03, 0.041]], 24),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `
      varying vec3 n, eye, glow;
      void main(){
        vec4 p=modelViewMatrix*instanceMatrix*vec4(position,1.);
        n=normalMatrix*mat3(instanceMatrix)*normal;
        eye=-p.xyz;
        glow=instanceColor;
        gl_Position=projectionMatrix*p;
      }`,
      fragmentShader: `
      varying vec3 n, eye, glow;
      void main(){
        float facing=abs(dot(normalize(n),normalize(eye)));
        float rim=pow(1.-facing,2.2);
        float light=glow.r;
        vec3 col=mix(vec3(.16,.4,.48),vec3(1.,.72,.3),light);
        gl_FragColor=vec4(col+rim*vec3(.3),.1+.3*light*facing+.62*rim);
      }`,
    }),
    count,
  );
  root.add(flames, glass);
  const halos = spots.map((p) => halo(root, 0xffb648, 0.36, p.x, p.y, p.z));
  const flare = halo(root, 0xffd890, 0.01, 0, 0.02, 0);
  const light = new T.PointLight(0xffb95e, 1, 5, 1.6);
  light.position.set(0, 0.1, 0.16);
  root.add(light);
  spots.forEach((p, i) => {
    still.position.copy(p);
    still.updateMatrix();
    glass.setMatrixAt(i, still.matrix);
  });
  const power = spots.map(() => 1);
  const ink = new T.Color();
  let burst = 9;

  return {
    root,
    spots,
    reset() {
      power.fill(1);
      burst = 9;
    },
    // lit counts from the first lamp. Losing a light flares it once and leaves cold glass.
    advance(dt: number, time: number, lit: number) {
      burst += dt;
      let sum = 0;
      power.forEach((level, i) => {
        if (i >= lit && level === 1) {
          burst = 0;
          flare.position.copy(spots[i]);
        }
        power[i] = i < lit ? 1 : Math.min(0.999, damp(level, 0, 5, dt));
        const flicker = 1 + 0.07 * sin(time * 9 + i * 2.1) + 0.05 * sin(time * 23 + i * 5);
        const p = power[i] * flicker;
        sum += p;
        still.position.copy(spots[i]);
        still.position.y -= 0.004;
        still.scale.set(0.55 + 0.45 * p, 0.4 + 0.6 * p * flicker, 0.55 + 0.45 * p);
        still.updateMatrix();
        flames.setMatrixAt(i, still.matrix);
        flames.setColorAt(i, ink.set(0x10242c).lerp(gold, power[i]).multiplyScalar(1 + 0.9 * power[i]));
        glass.setColorAt(i, ink.setScalar(power[i]));
        halos[i].material.opacity = 0.62 * p;
        halos[i].scale.setScalar(0.3 + 0.06 * p);
      });
      still.scale.setScalar(1);
      flames.instanceMatrix.needsUpdate = true;
      flames.instanceColor!.needsUpdate = glass.instanceColor!.needsUpdate = true;
      const f = smoothstep(burst, 0, 0.1) * (1 - smoothstep(burst, 0.12, 0.8));
      flare.visible = f > 0.001;
      flare.scale.setScalar(0.3 + 1.5 * f);
      flare.material.opacity = f;
      light.intensity = 0.62 * sum + 3 * f;
    },
  };
}
