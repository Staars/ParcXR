import * as T from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { bubbles, halo, makeReef, makeCleft } from "./reef.ts";

export const sequences = {
  divers: "Diver deployment",
  launch: "Submarine launch",
  ambush: "Moray ambush",
  blackout: "Electric eel strike",
};
export type Sequence = keyof typeof sequences;
export type AssetSource = (id: string) => {
  root: T.Group;
  actions: Map<string, T.AnimationAction>;
};
export const duration = 12;
const { sin, cos, PI } = Math;
const { lerp, smoothstep, clamp } = T.MathUtils;
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);

function airlock(parent: T.Object3D, radius: number) {
  const gate = new T.Group();
  gate.scale.setScalar(radius);
  parent.add(gate);
  const dark = new T.MeshStandardMaterial({ color: 0x122238, metalness: 0.35 });
  const casing = new T.MeshStandardMaterial({
    color: 0x687889,
    metalness: 0.45,
    roughness: 0.3,
  });
  const signal = new T.MeshBasicMaterial({ color: 0xff9a18 });
  function add(geo: T.BufferGeometry, material: T.Material, z: number) {
    const part = new T.Mesh(geo, material);
    part.position.z = z;
    gate.add(part);
    return part;
  }
  add(
    new T.CylinderGeometry(1.11, 1.19, 1.38, 48, 1, true).rotateX(PI / 2),
    dark,
    -0.68,
  );
  add(
    new T.CylinderGeometry(0.955, 0.955, 0.49, 48, 1, true).rotateX(PI / 2),
    new T.MeshStandardMaterial({ color: 0x2a4268, side: T.DoubleSide }),
    -0.24,
  );
  add(
    new T.CircleGeometry(1.13, 48),
    new T.MeshBasicMaterial({ color: 0x020817 }),
    -0.33,
  );
  for (const z of [-1.16, -0.95, -0.75, -0.56, -0.39, -0.18, 0.012])
    add(new T.TorusGeometry(1.11 - 0.06 * z, 0.046, 8, 56), casing, z);
  add(new T.TorusGeometry(1.02, 0.1, 12, 56), dark, 0.03);
  add(new T.TorusGeometry(0.943, 0.016, 8, 56), signal, 0.085);
  const shutters = [1, -1].map((side) => {
    const mesh = add(
      new T.CircleGeometry(0.955, 36, -PI / 2, PI),
      casing,
      0.005,
    );
    if (side < 0) mesh.rotation.z = PI;
    const seam = new T.Mesh(new T.BoxGeometry(0.061, 1.86, 0.04), dark);
    seam.position.x = 0.046;
    mesh.add(seam);
    const stripe = new T.Mesh(new T.BoxGeometry(0.044, 1.86, 0.05), signal);
    stripe.position.x = 0.135;
    mesh.add(stripe);
    return mesh;
  });
  const lamp = new T.PointLight(0x56faff, 4, 3);
  lamp.position.z = 0.53;
  gate.add(lamp);
  for (let i = 0; i < 16; i++) {
    const a = (PI * i) / 8;
    const pin = add(
      new T.BoxGeometry(0.044, 0.17, 0.047),
      i % 4 ? casing : signal,
      0.139,
    );
    pin.position.set(1.03 * cos(a), 1.03 * sin(a), 0.139);
    pin.rotation.z = a;
    if (i % 4 === 0)
      halo(gate, 0x55ffff, 0.74, pin.position.x, pin.position.y, 0.19);
  }
  return (t: number, opening: number) => {
    shutters[0].position.x = 0.96 * opening;
    shutters[1].position.x = -0.96 * opening;
    for (const door of shutters) door.scale.x = 1 - opening * 0.999;
    signal.color.set(opening > 0.94 ? 0x51ffff : 0xff9918);
    lamp.intensity = radius ** 2 * opening * (3 + 0.55 * sin(11 * t));
  };
}

function headlights(parent: T.Object3D) {
  const cones = new T.Group();
  parent.add(cones);
  const shape = new T.ConeGeometry(0.68, 4.2, 32, 1, true)
    .translate(0, -2.1, 0)
    .rotateZ(PI / 2);
  const light = new T.ShaderMaterial({
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
    vertexShader: `
      varying float strength;
      void main(){
        strength=pow(1.-clamp(position.x/4.2,0.,1.),2.);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying float strength;
      void main(){gl_FragColor=vec4(.54,.96,1.,.15*strength);}`,
  });
  for (const s of [-1, 1]) {
    const shaft = new T.Mesh(shape, light);
    shaft.position.set(1.19, -0.54, s * 0.568);
    shaft.rotation.set(0, -s * 0.134, -0.16);
    cones.add(shaft);
    halo(cones, 0x9fffff, 1.64, 1.24, -0.54, s * 0.568);
  }
  return cones;
}

function bolts(parent: T.Object3D) {
  // Match a narrow white core to a wider additive glow in a single mesh.
  const length = 28,
    lines = 5;
  const vertices = new T.Float32BufferAttribute(
    new Float32Array(length * lines * 4 * 3),
    3,
  );
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", vertices);
  const colors = [],
    index = [];
  for (let line = 0; line < lines; line++) {
    for (let i = 0; i < length; i++) {
      const n = (line * length + i) * 4;
      for (const a of [0, 1, 1, 0])
        colors.push(a * 0.61, 0.41 + a * 0.52, 1, a);
      if (i)
        for (let k = n; k < n + 3; k++)
          index.push(k - 4, k, k + 1, k - 4, k + 1, k - 3);
    }
  }
  geo.setIndex(index);
  geo.setAttribute("color", new T.Float32BufferAttribute(colors, 4));
  const arcs = new T.Mesh(
    geo,
    new T.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      side: T.DoubleSide,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  arcs.frustumCulled = false;
  parent.add(arcs);
  return (time: number, from: T.Vector3, to: T.Vector3) => {
    arcs.visible = time >= 0 && time < 2.2;
    if (!arcs.visible) return;
    for (let j = 0; j < lines; j++) {
      const phase = (j * 2 * PI) / lines;
      for (let i = 0; i < length; i++) {
        const f = i / (length - 1),
          envelope = sin(f * PI);
        const noise = sin(i * 137.1 + j * 231 + Math.floor(time * 17) * 83.42);
        const angle = phase + 1.6 * f + time * 2;
        const radius = envelope * (0.61 + 0.185 * noise);
        const x = lerp(from.x, to.x, f) + 0.029 * noise * envelope;
        const y =
          lerp(from.y, to.y, f) + radius * sin(angle) + 0.14 * noise * envelope;
        const z = lerp(from.z, to.z, f) + radius * cos(angle);
        const n = (j * length + i) * 4;
        for (const [k, d] of [-0.049, -0.005, 0.005, 0.049].entries())
          vertices.setXYZ(n + k, x, y + d, z);
      }
    }
    vertices.needsUpdate = true;
  };
}

type Actor = { model: T.Object3D; animate: (t: number) => void };
type Cast = (id: string, action: string, scale?: number) => Actor;
type Frame = (t: number) => void;
type Lens = (eye: T.Vector3, aim: T.Vector3, roll?: number) => void;

function deployment(
  group: T.Group,
  cast: Cast,
  lens: Lens,
  station: boolean,
): Frame {
  const source = cast(
    station ? "station" : "carrier",
    station ? "Scan" : "Cruise",
    station ? 0.88 : 1,
  );
  source.model.position.set(
    station ? 0 : -1.6,
    station ? 0.03 : 0,
    station ? -4.1 : -1.85,
  );
  const gate = airlock(group, station ? 1.67 : 1.04);
  const wake = bubbles(group, 85, 1.4);
  const crew = (
    station ? ["scout", "scout"] : ["diver", "armored", "diver"]
  ).map((id, i) => {
    const actor = cast(id, station ? "Cruise" : "Swim", station ? 0.83 : 1);
    if (station) headlights(actor.model);
    const trail = bubbles(group, 52, station ? 0.84 : 0.46);
    const start = station ? 1.9 + i * 3 : 1.9 + i * 1.94;
    const side = station ? (i === 0 ? 1 : -1) : [1, -1, 0.27][i];
    // Leave the tube straight before banking out into open water.
    const path = new T.CatmullRomCurve3([
      v(0, 0, station ? -1.57 : -0.78),
      v(0, 0, 1.05),
      v(0.26 * side, 0.06, 2.52),
      v(2.7 * side, i === 0 ? 1 : -0.32, 4.4),
      v(7.7 * side, 1.2 - 0.81 * i, 6.12 + i * 0.57),
      v(9.75 * side, 2.82 - 1.6 * i, 6.7 + i * 0.95),
    ]);
    return (t: number) => {
      const dt = t - start;
      const f = clamp(dt / (station ? 10.3 : 10), 0, 1);
      const model = actor.model;
      model.visible = dt >= 0;
      actor.animate(f * 10 + 0.56 * i);
      model.position.copy(path.getPoint(f));
      const d = path.getTangent(f);
      model.rotation.set(
        0.3 * side * sin(PI * f),
        Math.atan2(-d.z, d.x),
        Math.asin(d.y),
        "YZX",
      );
      const pos = model.localToWorld(
        station ? v(-1.3, 0, 0.68) : v(0.32, 0.08, 0.08),
      );
      trail(dt - 0.45, pos, -0.89 * d.x, -0.89 * d.z);
    };
  });
  return (t) => {
    source.animate(t);
    const open = smoothstep(t, 0.65, 1.9) * (1 - smoothstep(t, 8.95, 10.25));
    gate(t, open);
    wake(t > 0.92 && t < 9.5 ? t : -1, v(-0.6, 0.6, 0.16));
    crew.forEach((update) => update(t));
    if (t < 2.3) {
      lens(
        v(
          lerp(6, 3, t / 2.3),
          lerp(2.8, 0.43, t / 2.3),
          lerp(10, 6.3, t / 2.3),
        ),
        v(lerp(-1.3, 0, t / 2.3), 0.12, -0.97),
        0.046 - 0.02 * t,
      );
    } else if (t < 6.45) {
      const f = (t - 2.3) / 4.15;
      lens(
        v(-3.6 + f * 2.7, 0.32 + f * 0.79, (station ? 7.46 : 5.82) + f * 3.8),
        v(0.19 + 0.76 * f, 0.09, 1.37 + 1.23 * f),
        -0.04 + 0.076 * f,
      );
    } else {
      const f = (t - 6.45) / 5.55;
      lens(
        v(3.96 - 6 * f, 1.86 + 0.84 * f, 12 + 5 * f),
        v(station ? 0.62 : 0.35, 0.4, 3.8 + 3 * f),
        0.026 * sin(3 * f),
      );
    }
  };
}

function ambush(group: T.Group, cast: Cast, lens: Lens): Frame {
  const diver = cast("diver", "Swim");
  const moray = cast("moray", "Snap", 1.56);
  const prey = diver.model,
    eel = moray.model;
  const fin = prey.getObjectByName("BladeL")!,
    jaw = eel.getObjectByName("Spine0")!;
  const splash = bubbles(group, 110, 1.47),
    breath = bubbles(group, 37, 0.58);
  const contact = 5.8;
  const entrance = v(-2.87, -0.58, -0.93);
  const escape = bubbles(group, 63, 0.95);
  function swim(t: number) {
    diver.animate(Math.min(t, contact) + 0.38 * Math.max(0, t - contact));
    const turn = smoothstep(t, 6.16, 9.3);
    prey.rotation.set(
      0.16 * sin(2 * t),
      -0.055 - 0.24 * turn,
      0.043 * sin(1.8 * t) +
        0.64 * smoothstep(t, 5.79, 7) -
        0.36 * turn +
        0.086 * sin(5 * t) * turn,
      "YZX",
    );
    const approach = smoothstep(t, 0, contact);
    prey.position.set(
      -2.14 + 3.78 * approach,
      1.05 - 0.71 * approach,
      0.98 - 0.91 * approach,
    );
  }
  // The actual flipper pose at contact defines the line out of the hole.
  swim(contact);
  const catchPoint = fin.getWorldPosition(v());
  const axis = catchPoint.clone().sub(entrance);
  const reach = axis.length();
  axis.normalize();
  const normal = v(axis.x, 0, axis.z).normalize();
  makeCleft(group, entrance, normal);
  // Attenuate the light on the skin as it crosses the lip into shadow.
  for (const actor of [eel, prey])
    actor.traverse((obj) => {
      if (!(obj instanceof T.SkinnedMesh)) return;
      const material = obj.material as T.MeshStandardMaterial;
      const lights = material.onBeforeCompile;
      material.customProgramCacheKey = () => "cleft";
      material.onBeforeCompile = (shader, renderer) => {
        lights.call(material, shader, renderer);
        shader.uniforms.mouth = { value: entrance };
        shader.uniforms.outward = { value: normal };
        shader.fragmentShader =
          "uniform vec3 mouth; uniform vec3 outward;\n" +
          shader.fragmentShader.replace(
            "#include <opaque_fragment>",
            `
        float distanceFromLip=dot(lightPos-mouth,outward);
        outgoingLight*=.008+.992*smoothstep(-.77,.57,distanceFromLip);
        #include <opaque_fragment>`,
          );
      };
    });
  return (t) => {
    const pull = smoothstep(t, 6.51, 11.31);
    swim(t);
    moray.animate(
      0.02 + smoothstep(t, 3.9, 5.99) * 0.682 + 0.54 * smoothstep(t, 6, 12),
    );
    if (t > 6) eel.getObjectByName("Mandible")!.rotation.z = -0.12;
    eel.rotation.set(
      0,
      Math.atan2(-normal.z, normal.x),
      Math.asin(axis.y),
      "YZX",
    );
    eel.position.set(0, 0, 0);
    const bite = jaw.localToWorld(v(0.348, -0.065, 0));
    const ankle = fin.getWorldPosition(v());
    // First peek out, then lunge. Use the same axis in reverse to pull
    // both bodies through the opening, past the back wall of the tunnel.
    const peek = lerp(-1.78, 0.76, smoothstep(t, 0.86, 2.96));
    const distance =
      lerp(peek, reach, smoothstep(t, 3.21, contact)) - (reach + 3.92) * pull;
    const target = entrance.clone().addScaledVector(axis, distance);
    if (t < contact) target.lerp(ankle, smoothstep(t, 5.36, contact));
    else prey.position.add(target.clone().sub(ankle));
    eel.position.copy(target).sub(bite);
    eel.visible = distance > -1.87;
    prey.visible = distance > -3.73;
    const head = prey.localToWorld(v(0.44, 0.07, 0.07));
    breath(head.clone().sub(entrance).dot(normal) > 0 ? t : -1, head, -0.36);
    escape(
      t > 8.34 ? t - 8.34 : -1,
      entrance.clone().addScaledVector(axis, 0.33),
      0.16,
    );
    splash(
      t >= contact && t < contact + 2.7 ? t - contact : -1,
      fin.getWorldPosition(v()),
      0.4,
    );
    if (t < 3.48)
      lens(
        v(2.42 - 0.24 * t, 0.79 - 0.16 * t, 5.14 - 0.21 * t),
        v(-1.7 + 0.3 * t, 0.12, 0),
        -0.039,
      );
    else if (t < 7.22) {
      const f = smoothstep(t, 3.48, 6.28);
      lens(
        v(-0.53 + 1.56 * f, 0.11 + 0.48 * f, 4.77 - 2.76 * f),
        v(-0.92 + 1.46 * f, 0.23 + 0.24 * f, 0.19),
        0.064 - 0.1 * f,
      );
    } else {
      const settle = smoothstep(t, 7.22, 11.93);
      lens(
        v(2.18 - 1.6 * settle, 0.59 - 0.75 * settle, 5.69 - 3.16 * settle),
        v(-0.39, 0.38, 0).lerp(entrance, smoothstep(t, 7.22, 10.06)),
        0.032 * sin(PI * settle),
      );
    }
  };
}

function blackout(group: T.Group, cast: Cast, lens: Lens): Frame {
  const electric = cast("electric", "Shock", 1.44),
    scout = cast("scout", "Cruise", 0.87);
  const eel = electric.model,
    sub = scout.model;
  const lights = headlights(sub);
  const current = bolts(group);
  const lamp = new T.PointLight(0x51ccff, 0, 6);
  group.add(lamp);
  const spark = halo(group, 0x52bbff, 3.3, 0, 0, 0);
  const exhaust = bubbles(group, 53, 0.81);
  const warning = halo(sub, 0xff4b17, 1.62, -0.72, 1.28, 0);
  const visor = sub.getObjectByName("scout_glass") as T.Mesh;
  const normal = visor.material;
  const dead = new T.MeshStandardMaterial({
    color: 0x101b2a,
    roughness: 0.33,
    metalness: 0.61,
  });
  const lamps = sub.getObjectByName("scout_lamps")!;
  return (t) => {
    const arrive = smoothstep(t, 0, 5.57),
      stun = smoothstep(t, 5.39, 7.44);
    const fall = smoothstep(t, 7.28, 12);
    const charge = clamp(t - 5.22, 0, 2.2);
    electric.animate(t < 5.22 ? (0.39 * t) / 5.22 : 0.39 + 0.56 * charge);
    eel.position.set(
      -5.8 + 2.87 * arrive - 0.49 * fall,
      0.21 + 0.16 * cos(t * 1.3),
      0,
    );
    eel.rotation.z = 0.114 - 0.28 * fall;
    scout.animate(Math.min(t, 5.8));
    sub.position.set(
      6.6 - 4.39 * arrive - 0.51 * stun,
      0.51 + 0.11 * sin(t) - 1.96 * fall,
      0,
    );
    const shake = sin(24 * t) * sin((charge * PI) / 2.2);
    sub.rotation.set(
      0.04 * sin(3 * t) + 0.09 * shake,
      PI + 0.39 + 0.18 * stun,
      0.21 * shake - 0.63 * fall,
    );
    const tip = eel.localToWorld(v(1.35, 0.03, 0));
    const hull = sub.localToWorld(v(1.47, 0, -0.32));
    current(t - 5.22, tip, hull);
    spark.position.copy(hull);
    lamp.position.copy(hull).z += 0.52;
    spark.material.opacity =
      sin((charge * PI) / 2.2) * (0.89 + 0.11 * sin(21 * t));
    lamp.intensity = spark.material.opacity * 14;
    const online = t < 5.68 || (t < 6.31 && cos(t * 14) > 0.46);
    lights.visible = lamps.visible = online;
    visor.material = online ? normal : dead;
    warning.material.opacity = t > 6.36 ? 0.47 + 0.44 * sin(8 * t) : 0;
    exhaust(t < 6.45 ? t : -1, sub.localToWorld(v(-1, 0, -0.74)), 1.8);
    if (t < 3.27)
      lens(
        v(3.4 - 0.58 * t, 0.11, 4.26),
        v(sub.position.x - 0.48, 0.41, 0.06),
        -0.055,
      );
    else if (t < 7.72) {
      const close = smoothstep(t, 3.27, 7.72);
      lens(
        v(1.76 - 2.34 * close, 0.42 + 0.45 * close, 7.51 - 2.88 * close),
        v(0.19, 0.39, 0.09),
        0.052 - 0.091 * close + 0.012 * shake,
      );
    } else
      lens(
        v(1.1 + 2.51 * fall, 0.49, 6.11),
        v(0.71 + 0.84 * fall, 0.41 - 1.77 * fall, 0.07),
        -0.044 - 0.114 * fall,
      );
  };
}

// A single, monoscopic camera can render either to the browser or a 16:9
// render target sampled by a virtual screen. The host owns the playback clock.
export function makeCutscenes(lookup: AssetSource) {
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(42, 16 / 9, 0.045, 100);
  const reef = makeReef(scene);
  const lens: Lens = (eye, aim, roll = 0) => {
    camera.position.copy(eye);
    camera.lookAt(aim);
    camera.rotateZ(roll);
  };
  const sets = new Map<Sequence, { group: T.Group; frame: Frame }>();
  function build(id: Sequence) {
    const group = new T.Group();
    group.name = id;
    scene.add(group);
    const cast: Cast = (name, action, scale = 1) => {
      const source = lookup(name);
      const model = clone(source.root);
      model.name = name;
      model.visible = true;
      model.position.setScalar(0);
      model.rotation.set(0, 0, 0);
      model.scale.setScalar(scale);
      model.traverse((obj) => {
        if (obj instanceof T.Mesh) obj.material = obj.material.clone();
      });
      reef.illuminate(model as T.Group);
      group.add(model);
      const mixer = new T.AnimationMixer(model);
      mixer.clipAction(source.actions.get(action)!.getClip()).play();
      return { model, animate: (t) => mixer.setTime(t) };
    };
    const frame =
      id === "ambush"
        ? ambush(group, cast, lens)
        : id === "blackout"
          ? blackout(group, cast, lens)
          : deployment(group, cast, lens, id === "launch");
    return { group, frame };
  }
  function pose(id: Sequence, time: number) {
    if (!sets.has(id)) sets.set(id, build(id));
    for (const [name, set] of sets) set.group.visible = id === name;
    const t = clamp(time, 0, duration);
    sets.get(id)!.frame(t);
    reef.advance(t, camera);
    return { scene, camera };
  }
  return {
    pose,
    render(
      id: Sequence,
      time: number,
      renderer: T.WebGLRenderer,
      target: T.WebGLRenderTarget | null = null,
    ) {
      pose(id, time);
      const previous = renderer.getRenderTarget(),
        xr = renderer.xr.enabled;
      try {
        renderer.xr.enabled = false;
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
      } finally {
        renderer.setRenderTarget(previous);
        renderer.xr.enabled = xr;
      }
    },
  };
}
