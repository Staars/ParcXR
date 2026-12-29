import * as T from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import type { AssetSource } from "./cutscenes.ts";
import { makeHouse } from "./house.ts";
import { makeLantern } from "./lantern.ts";
import type { Level, Snapshot, Vec } from "./level-sim.ts";
import { facing, makeMoray } from "./moray.ts";
import { armorPips, bloodCloud, bloodTrails, motes, traceRate } from "./particles.ts";
import { halo } from "./reef.ts";
import { makeShelf } from "./shelf.ts";

const { smoothstep, damp, lerp, clamp } = T.MathUtils;
const assetIds = { scuba: "diver", armored: "armored", dpv: "dpv" } as const;
type Kind = keyof typeof assetIds;
const dashTime = 1.3, biteTime = 1;
// Reload timing of the shared pistol, see Pistol in ../shared/actors.hpp.
const lidOpen = 0.38, discFeed = 0.23, discGap = 0.072;
const billboard = `
  varying vec2 at;
  void main(){at=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;

// Draws the simulation's snapshot with the finished models. It decides nothing about the rules.
export function makeLevelView(renderer: T.WebGLRenderer, level: Level, asset: AssetSource) {
  const place = level.place();
  const { size } = place;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(60, 1, 0.02, 90);
  camera.rotation.order = "YXZ";
  const shelf = makeShelf(scene, place);
  const house = makeHouse(scene, place, shelf);
  const { sky, key, rim } = shelf.lights;
  key.position.set(-1.4, 5, 2.4);
  key.intensity = 1.5;
  sky.intensity = 1.9;
  rim.intensity = 1.5;
  const lantern = makeLantern(renderer, level.snapshot().maxLights, place.lantern[1]);
  lantern.root.position.set(...place.lantern);
  lantern.root.rotation.y = Math.atan2(place.start[0] - place.lantern[0], place.start[2] - place.lantern[2]);
  scene.add(lantern.root);

  function cast(id: string) {
    const root = clone(asset(id).root) as T.Group;
    root.visible = true;
    root.position.setScalar(0);
    root.quaternion.identity();
    root.scale.setScalar(size);
    const skins: T.MeshStandardMaterial[] = [];
    root.traverse((node) => {
      if (!(node instanceof T.SkinnedMesh)) return;
      node.material = node.material.clone();
      node.frustumCulled = false;
      skins.push(node.material);
    });
    shelf.illuminate(root);
    scene.add(root);
    return { root, skins };
  }

  // Great white. Blending follows Rig::sample in ../quest/models.cpp.
  const shark = cast("shark");
  shark.root.rotation.order = "YZX";
  const mixer = new T.AnimationMixer(shark.root);
  const clips = asset("shark").actions;
  const [swim, dash, bite] = ["Swim", "Dash", "Bite"].map((name) => mixer.clipAction(clips.get(name)!.getClip()).play());
  const spine = [1, 2, 3, 4].map((i) => shark.root.getObjectByName("Spine" + i)!);
  const body = shark.root.getObjectByName("Body")!, sharkTail = shark.root.getObjectByName("Tail")!;
  const bitePoint = new T.Vector3().fromArray((shark.root.getObjectByProperty("isSkinnedMesh", true) as T.Mesh).userData.bitePoint);
  let lag = 0;
  function poseShark(s: Snapshot["shark"]) {
    shark.root.position.set(...s.at);
    shark.root.rotation.set(s.bank, s.yaw, s.tilt);
    const age = s.attack ? s.age : -1;
    const dashing = age >= 0 && age < dashTime, biting = age >= dashTime;
    const t = biting ? age - dashTime : age;
    const blend = dashing ? smoothstep(t, 0, 0.18) : biting ? 1 - smoothstep(t, 0.79, biteTime) : 0;
    for (const joint of spine) joint.rotateY(-lag);
    swim.time = s.clock % swim.getClip().duration;
    dash.time = clamp(age, 0, dashTime - 1e-4);
    bite.time = clamp(age - dashTime, 0, biteTime - 1e-4);
    swim.setEffectiveWeight(1 - blend);
    dash.setEffectiveWeight(dashing ? blend : 0);
    bite.setEffectiveWeight(biting ? blend : 0);
    mixer.update(0);
    lag = -0.066 * s.bend;
    for (const joint of spine) joint.rotateY(lag);
    shark.root.updateMatrixWorld(true);
  }

  // Fill and rim light lift the black suits off the dark water.
  function outline(skin: T.MeshStandardMaterial) {
    const lights = skin.onBeforeCompile;
    skin.customProgramCacheKey = () => "diver";
    skin.onBeforeCompile = (shader, gl) => {
      lights.call(skin, shader, gl);
      shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", `
        float facing=max(0.,dot(normal,normalize(vViewPosition)));
        // Close divers keep their dark suits.
        float lift=mix(.3,1.,smoothstep(1.4,3.6,length(vViewPosition)));
        outgoingLight+=lift*(diffuseColor.rgb*vec3(.75,.85,.85)+vec3(.018,.036,.042));
        outgoingLight+=lift*vec3(.42,.95,1.)*(.65*pow(1.-facing,2.2))*(.55+.45*normal.y);
        #include <opaque_fragment>`);
    };
  }

  // Divers come from one pool per kind. A caught diver keeps its body until the scene is done with it.
  type Actor = ReturnType<typeof cast> & {
    kind: Kind; busy: boolean; clock: number; mixer: T.AnimationMixer; length: number; exhale: number; trace: number;
  };
  const pool: Actor[] = [];
  function hire(kind: Kind) {
    let actor = pool.find((a) => a.kind === kind && !a.busy);
    if (!actor) {
      const parts = cast(assetIds[kind]);
      parts.skins.forEach(outline);
      const clip = asset(assetIds[kind]).actions.get("Swim")!.getClip();
      const own = new T.AnimationMixer(parts.root);
      own.clipAction(clip).play();
      actor = { ...parts, kind, busy: false, clock: 0, mixer: own, length: clip.duration, exhale: 0, trace: 0 };
      pool.push(actor);
    }
    actor.busy = actor.root.visible = true;
    actor.clock = pool.indexOf(actor) * 0.837;
    actor.exhale = 0.5 + Math.random();
    actor.root.scale.setScalar(size);
    for (const skin of actor.skins) tint(skin, 0, 0);
    return actor;
  }
  function release(actor: Actor) {
    actor.busy = actor.root.visible = false;
  }
  function tint(skin: T.MeshStandardMaterial, flash: number, slowed: number) {
    skin.color.setRGB(1 + 1.5 * flash - 0.45 * slowed, 1 + 0.1 * flash + 0.05 * slowed, 1 + 0.6 * slowed);
    skin.emissive.setRGB(0.012 + 0.3 * flash, 0.03 + 0.06 * flash + 0.05 * slowed, 0.04 + 0.05 * flash + 0.16 * slowed);
  }
  const slots: (Actor | undefined)[] = [];
  let past: Snapshot["divers"] = [];
  type Exit = { actor: Actor; how: "shark" | "eel" | "thief"; age: number; dir: T.Vector3; glow?: T.Sprite; offset: T.Vector3 };
  const exits: Exit[] = [];

  const moray = makeMoray(asset("moray"), shelf, size);
  scene.add(moray.root);

  // One draw each for blood, armor bars, bubbles and shadows. Chomp's particles are scaled to the level.
  const clouds = Array.from({ length: 4 }, bloodCloud);
  let nextCloud = 0;
  for (const { points } of clouds) {
    points.scale.setScalar(size * 0.9);
    scene.add(points);
  }
  const trails = bloodTrails(12);
  trails.points.scale.setScalar(size);
  const pips = armorPips(12);
  const specks = motes(900);
  scene.add(trails.points, pips, specks.points);
  const shadows = new T.InstancedMesh(
    new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -40,
      vertexShader: "varying vec2 at; void main(){at=position.xz;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}",
      fragmentShader: "varying vec2 at; void main(){float d=length(at);gl_FragColor=vec4(.0,.025,.045,.42*pow(max(0.,1.-d),1.4));}",
    }),
    13,
  );
  shadows.frustumCulled = false;
  scene.add(shadows);

  // Slow light coils around a diver hit by a disc.
  const coils = new T.InstancedMesh(
    new T.TorusGeometry(1, 0.035, 6, 44, 5.2),
    new T.MeshBasicMaterial({ transparent: true, blending: T.AdditiveBlending, depthWrite: false, fog: false }),
    24,
  );
  coils.frustumCulled = false;
  scene.add(coils);

  function dial(color: number, fragment: string) {
    const uniforms = { ink: { value: new T.Color(color) }, time: { value: 0 }, power: { value: 0 } };
    const mesh = new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new T.ShaderMaterial({
        uniforms, transparent: true, depthTest: false, depthWrite: false, blending: T.AdditiveBlending, vertexShader: billboard,
        fragmentShader: `uniform vec3 ink; uniform float time,power; varying vec2 at;
        void main(){float r=length(at),a=atan(at.y,at.x),v=0.;${fragment} gl_FragColor=vec4(ink,v*power);}`,
      }),
    );
    mesh.renderOrder = 6;
    scene.add(mesh);
    return { mesh, uniforms };
  }
  const target = dial(0xffa25c, `
    float arc=smoothstep(.18,.3,abs(sin(a*1.5+time*.9)));
    v=arc*(1.-smoothstep(.012,.035,abs(r-.86)))+.22*exp(-pow((r-.86)*9.,2.));
    float tick=1.-smoothstep(.02,.05,abs(sin(a*1.5+time*.9))/3.*r);
    v+=tick*(1.-smoothstep(.0,.02,abs(r-.74)-.05));`);
  const goal = dial(0x7dfff0, `
    float f=fract(time*.8);
    v=(1.-smoothstep(.012,.05,abs(r-.45)))*.8+(1.-smoothstep(.0,.06,abs(r-.45-.45*f)))*(1.-f)*.7+.5*exp(-r*r*60.);`);

  // The reach of the eel is a soft shell, brightest at its rim.
  const range = new T.Mesh(
    new T.SphereGeometry(place.eelRange, 40, 28),
    new T.ShaderMaterial({
      uniforms: { ...shelf.uniforms, power: { value: 0 } },
      transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
      vertexShader: "varying vec3 n,e,w; void main(){vec4 p=modelViewMatrix*vec4(position,1.);n=normalMatrix*normal;e=-p.xyz;w=position;gl_Position=projectionMatrix*p;}",
      fragmentShader: `varying vec3 n,e,w; uniform sampler2D water; uniform float clockTime,power;
      void main(){float d=abs(dot(normalize(n),normalize(e))), f=pow(1.-d,3.)*smoothstep(0.,.22,d);
        float flow=texture2D(water,w.xy*.8+clockTime*.02).g;
        gl_FragColor=vec4(.55,1.,.42,power*f*(.12+.4*flow));}`,
    }),
  );
  scene.add(range);

  // Plankton drifts along both routes and lights up in the reach of the eel.
  const routes = [0, 1].map((side) => level.route(side).map((p) => new T.Vector3(...p)));
  const perRoute = 120;
  const driftGeometry = new T.BufferGeometry();
  const driftAt = new T.BufferAttribute(new Float32Array(perRoute * 2 * 3), 3).setUsage(T.DynamicDrawUsage);
  driftGeometry.setAttribute("position", driftAt);
  driftGeometry.setAttribute("side", new T.Float32BufferAttribute(Array.from({ length: perRoute * 2 }, (_, i) => Number(i >= perRoute)), 1));
  const driftUniforms = { pixels: { value: 1 }, time: { value: 0 }, power: { value: new T.Vector2() }, den: { value: new T.Vector3() }, reach: { value: place.eelRange }, hunting: { value: 0 } };
  const drift = new T.Points(driftGeometry, new T.ShaderMaterial({
    uniforms: driftUniforms, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    vertexShader: `attribute float side; uniform float pixels,time,reach,hunting; uniform vec2 power; uniform vec3 den; varying vec4 ink;
      void main(){
        float id=float(gl_VertexID);
        vec4 p=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*p;
        gl_PointSize=clamp((.016+.012*sin(id*7.1))*pixels/max(.2,-p.z),1.5,22.);
        float near=hunting*(1.-smoothstep(reach*.86,reach,distance(position,den)));
        float blink=.5+.5*sin(time*(1.+.6*sin(id*3.3))+id*2.4);
        ink=vec4(mix(mix(vec3(.4,.9,1.),vec3(1.,.72,.4),.35),vec3(.6,1.,.3),near),mix(power.x,power.y,side)*(.25+.75*blink)*(1.+near));
      }`,
    fragmentShader: "varying vec4 ink; void main(){float a=pow(max(0.,1.-2.*length(gl_PointCoord-.5)),1.8);gl_FragColor=vec4(ink.rgb,ink.a*a);}",
  }));
  drift.frustumCulled = false;
  scene.add(drift);

  // Pistol, disc stack and shots follow draw.cpp.
  const pistol = asset("pistol").root.clone();
  pistol.visible = true;
  pistol.matrixAutoUpdate = false;
  scene.add(pistol);
  // The hand is drawn last, so a door frame beside the player never cuts through the toy.
  pistol.traverse((node) => node.layers.set(1));
  scene.traverse((node) => node instanceof T.Light && node.layers.enable(1));
  const lid = pistol.getObjectByName("Lid")!;
  const discs = [...pistol.getObjectByName("Discs")!.children] as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>[];
  const seats = discs.map((d) => d.position.y), seatGap = seats[1] - seats[0];
  const muzzle = new T.Vector3().fromArray(pistol.getObjectByName("Shell")!.userData.muzzle);
  let firstEmpty = 0;
  // The toy is drawn smaller and in the lower right corner. This changes only the picture.
  const corner = new T.Matrix4().set(0.62, 0, 0, 0.485, 0, 0.62, 0, -0.415, 0, 0, 1, 0, 0, 0, 0, 1);
  const lens = new T.Matrix4(), cornerLens = new T.Matrix4(), cornerBack = new T.Matrix4();
  const wake = 40;
  const wakeUniforms = {
    head: { value: discs.map(() => new T.Vector4(0, 0, 0, 0)) },
    dir: { value: discs.map(() => new T.Vector3(0, 0, -1)) },
    tint: { value: discs.map((d) => d.material.color.clone().lerp(new T.Color(0x9deaff), 0.35)) },
    fade: { value: discs.map(() => 0) },
    pixels: { value: 1 },
  };
  const wakeGeometry = new T.BufferGeometry();
  const wakeData = discs.flatMap((_, slot) => Array.from({ length: wake * 2 }, (_, i) => [slot, (Math.floor(i / 2) + 1) / wake, i % 2 ? 1 : -1]).flat());
  wakeGeometry.setAttribute("position", new T.Float32BufferAttribute(wakeData, 3));
  const wakes = new T.Points(wakeGeometry, new T.ShaderMaterial({
    uniforms: wakeUniforms, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    vertexShader: `uniform vec4 head[10]; uniform vec3 dir[10]; uniform vec3 tint[10]; uniform float fade[10]; uniform float pixels; varying vec4 ink;
      void main(){
        int k=int(position.x); float u=position.y, s=position.z, behind=u*.62, age=head[k].w;
        if(fade[k]<=0.||behind>age*9.){gl_Position=vec4(2.,2.,2.,1.);return;}
        vec3 x=dir[k], z=normalize(cross(x,vec3(0.,1.,0.))), y=cross(z,x);
        float a=s*(u*11.-age*17.)+.52*sin(u*23.+age*13.), r=(.013+u*.046)*s;
        vec3 p=head[k].xyz-x*behind+y*(r*sin(a)+.019*u)+z*(r*cos(a));
        vec4 v=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*v;
        gl_PointSize=clamp((.022+.022*u)*pixels/max(.1,-v.z),2.,40.);
        ink=vec4(tint[k]+.25,.5*(1.-u)*fade[k]);
      }`,
    fragmentShader: "varying vec4 ink; void main(){float a=pow(max(0.,1.-2.*length(gl_PointCoord-.5)),1.5);gl_FragColor=vec4(ink.rgb,ink.a*a);}",
  }));
  wakes.frustumCulled = false;
  scene.add(wakes);
  const shots = discs.map((disc) => {
    const mesh = new T.Mesh(disc.geometry, disc.material.clone());
    mesh.material.emissive.copy(disc.material.color).multiplyScalar(0.4);
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, live: false, from: new T.Vector3(), start: new T.Vector3(), shift: new T.Vector3(), age: 0 };
  });

  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), q = new T.Quaternion(), r = new T.Quaternion();
  const still = new T.Object3D(), ink = new T.Color(), xAxis = new T.Vector3(1, 0, 0), yAxis = new T.Vector3(0, 1, 0);

  function cloud(at: T.Vector3) {
    const { points, uniforms } = clouds[nextCloud++ % clouds.length];
    points.position.copy(at);
    points.visible = true;
    uniforms.age.value = 0;
  }
  function leave(slot: number, was: Snapshot["divers"][number], events: Snapshot["events"]) {
    const actor = slots[slot];
    slots[slot] = undefined;
    if (!actor) return;
    const caught = events.find((e) => (e.type === "caught" || e.type === "eelCaught") && a.set(...e.at).distanceTo(b.set(...was.at)) < 0.6);
    const how = !caught ? "thief" : caught.type === "caught" ? "shark" : "eel";
    const exit: Exit = { actor, how, age: 0, dir: new T.Vector3(...was.heading), offset: new T.Vector3() };
    if (how === "thief") {
      if (was.progress < 0.9) return release(actor);
      exit.glow = halo(scene, 0xffc45c, 0.34, 0, 0, 0);
    } else cloud(a.set(...caught!.at));
    exits.push(exit);
  }
  function finish(exit: Exit) {
    release(exit.actor);
    if (exit.glow) {
      scene.remove(exit.glow);
      exit.glow.material.dispose();
    }
  }

  return {
    scene,
    camera,
    place,
    // Restores the first frame, for example after leaving or a retry.
    clear() {
      for (const exit of exits.splice(0)) finish(exit);
      slots.forEach((actor) => actor && release(actor));
      slots.length = 0;
      past = [];
      for (const { points } of clouds) points.visible = false;
      trails.clear();
      specks.clear();
      lantern.reset();
      moray.reset();
      for (const shot of shots) shot.live = shot.mesh.visible = false;
      wakeUniforms.fade.value.fill(0);
    },
    draw(s: Snapshot, dt: number, time: number, dissolved: boolean) {
      const pixels = renderer.domElement.height / (2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)));
      shelf.advance(dt, camera);
      house.advance(dt, dissolved);
      specks.advance(dt, pixels);
      trails.advance(dt, pixels * size);
      const over = s.phase === "won" || s.phase === "lost";
      const editing = s.phase === "setup" || s.phase === "between";

      poseShark(s.shark);
      if (s.shark.attack && s.shark.age > 0 && s.shark.age < dashTime && dt > 0)
        specks.emit(2, sharkTail.getWorldPosition(a), 0xa8ecff, { bubble: true, size: 0.022, life: 1.2, spread: 0.07, rise: 0.14, speed: 0.1 });

      // Match actors to the snapshot. A slot that changed hands lost its diver this frame.
      s.divers.forEach((d, i) => {
        const was = past[i];
        if (was?.hp && (!d.hp || d.age < was.age)) leave(i, was, s.events);
        if (!d.hp) return;
        const actor = (slots[i] ??= hire(d.kind));
        const { root } = actor;
        const slow = d.slowed > 0 ? smoothstep(d.slowed, 0, 0.3) : 0;
        actor.clock += dt * (over ? 0.35 : 1 - 0.55 * slow) * (d.kind === "dpv" ? 1.15 : 1);
        actor.mixer.setTime(actor.clock);
        root.position.set(...d.at);
        facing(root.quaternion, a.set(...d.heading));
        root.quaternion.multiply(q.setFromAxisAngle(c.set(0, 0, 1), 0.16 * d.flash + 0.05 * Math.sin(actor.clock * 1.3)));
        for (const skin of actor.skins) tint(skin, d.flash, slow);
        actor.exhale -= dt;
        if (actor.exhale < 0) {
          actor.exhale = 1.3 + Math.random();
          specks.emit(6, root.localToWorld(a.set(0.55, 0.12, 0)), 0xb8f2ff, { bubble: true, size: 0.017, life: 1.9, spread: 0.02, rise: 0.24 });
        }
        if (d.kind !== "scuba" && d.hp === 1 && dt > 0) {
          actor.trace += dt;
          while (actor.trace > 1 / traceRate) {
            actor.trace -= 1 / traceRate;
            trails.emit(root.localToWorld(a.set(-0.25, -0.05, 0)).divideScalar(size), actor.trace);
          }
        }
      });
      past = s.divers;

      for (const e of s.events) {
        a.set(...e.at);
        if (e.type === "armor" || e.type === "stripped") {
          specks.emit(26, a, 0xffa348, { size: 0.026, life: 0.7, speed: 1.1, rise: -0.12 });
          specks.emit(12, a, 0xbdf4ff, { bubble: true, size: 0.022, life: 1.2, speed: 0.5, rise: 0.2 });
        }
        if (e.type === "discHit") {
          specks.emit(12, a, 0x8ff0ff, { size: 0.02, life: 0.45, speed: 0.8 });
          specks.emit(12, a, 0xc9f7ff, { bubble: true, size: 0.02, life: 1.1, speed: 0.45, rise: 0.2 });
        }
        if (e.type === "caught" || e.type === "eelCaught") specks.emit(34, a, 0xc9f7ff, { bubble: true, size: 0.025, life: 1.5, speed: 0.7, rise: 0.24, spread: 0.05 });
        if (e.type === "snap") specks.emit(14, a, 0xc9f7ff, { bubble: true, size: 0.02, life: 1, speed: 0.4, rise: 0.2 });
        if (e.type === "strike") specks.emit(22, a, 0xbfe9d9, { bubble: true, size: 0.022, life: 1.1, speed: 0.6, rise: 0.16, spread: 0.05 });
        if (e.type === "stolen") specks.emit(46, a.add(lantern.spots[Math.min(s.lights, 4)]), 0xffc25a, { size: 0.03, life: 1.5, speed: 0.7, rise: 0.1 });
      }

      // Caught divers stay in the jaws until the blood hides them. A thief escapes upwards with the light.
      body.localToWorld(b.copy(bitePoint));
      for (let i = exits.length; i--; ) {
        const exit = exits[i], { actor } = exit;
        const { root } = actor;
        exit.age += dt;
        const t = exit.age;
        actor.clock += dt * 2.2;
        actor.mixer.setTime(actor.clock);
        for (const skin of actor.skins) tint(skin, Math.max(0, 0.8 - t * 3), 0);
        if (exit.how === "shark") {
          if (t === dt) exit.offset.copy(root.position).sub(b);
          root.position.copy(b).add(exit.offset);
          root.rotateX(dt * 5);
          root.scale.setScalar(size * (1 - smoothstep(t, 0.2, 0.42)));
          if (t > 0.42) finish(exits.splice(i, 1)[0]);
        } else if (exit.how === "eel") {
          // Fins first into the den.
          facing(q, moray.outward);
          root.quaternion.slerp(q, 1 - Math.exp(-7 * dt));
          c.set(-0.9 * size, 0, 0).applyQuaternion(root.quaternion);
          const pull = smoothstep(t, 0.3, 1);
          a.copy(moray.tip).addScaledVector(moray.outward, -0.62 * pull).addScaledVector(c, -smoothstep(t, 0, 0.25));
          root.position.lerp(a, 1 - Math.exp(-16 * dt));
          root.scale.setScalar(size * (1 - 0.6 * pull));
          if (t > 1.05) finish(exits.splice(i, 1)[0]);
        } else {
          a.set(-0.55, 0.95, exit.dir.z * 0.3 - 0.35).normalize();
          exit.dir.lerp(a, 1 - Math.exp(-1.6 * dt)).normalize();
          root.position.addScaledVector(exit.dir, dt * (0.35 + 0.8 * smoothstep(t, 0, 0.9)));
          facing(root.quaternion, exit.dir);
          root.scale.setScalar(size * (1 - smoothstep(t, 1.3, 1.9)));
          root.localToWorld(exit.glow!.position.set(0.45, -0.12, 0));
          exit.glow!.material.opacity = 1 - smoothstep(t, 1.5, 1.95);
          if (dt > 0) specks.emit(1, exit.glow!.position, 0xffc25a, { size: 0.024, life: 1, speed: 0.08 });
          if (t > 1.95) finish(exits.splice(i, 1)[0]);
        }
      }

      for (const { points, uniforms } of clouds) {
        if (!points.visible) continue;
        points.quaternion.copy(camera.quaternion);
        uniforms.pixels.value = pixels * size * 0.9;
        uniforms.age.value += dt;
        if (uniforms.age.value >= 3.35) points.visible = false;
      }

      // Armor bars, shadows and coils.
      const { position, state } = pips.geometry.attributes;
      let bars = 0, coil = 0;
      const shade = (slot: number, x: number, z: number, yaw: number, w: number, d: number, y: number) => {
        still.position.set(x, 0.012, z);
        still.rotation.set(0, yaw, 0);
        const spread = 1 + 0.25 * y;
        still.scale.set(w * spread, 1, d * spread);
        still.updateMatrix();
        shadows.setMatrixAt(slot, still.matrix);
      };
      shade(0, s.shark.at[0], s.shark.at[2], s.shark.yaw, 0.58, 0.2, s.shark.at[1]);
      s.divers.forEach((d, i) => {
        shade(i + 1, d.at[0], d.at[2], Math.atan2(-d.heading[2], d.heading[0]), d.hp ? 0.32 : 0, 0.13, d.at[1]);
        if (!d.hp) return;
        if (d.kind !== "scuba") {
          position.setXYZ(bars, d.at[0], d.at[1] + 0.155, d.at[2]);
          state.setXYZW(bars++, d.hp, d.flash, d.kind === "dpv" ? 1 : 0, d.hp === 2 ? d.hits : 0);
        }
        const slow = smoothstep(d.slowed, 0, 0.4);
        if (slow <= 0) return;
        facing(q, a.set(...d.heading));
        for (const way of [-1, 1]) {
          still.position.set(...d.at).addScaledVector(a, (0.045 + 0.04 * Math.sin(time * 3 + way)) * way - 0.03);
          still.quaternion.copy(q).multiply(r.setFromAxisAngle(yAxis, Math.PI / 2 + 0.3 * way)).multiply(r.setFromAxisAngle(c.set(0, 0, 1), way * time * 5));
          still.scale.setScalar(0.115 + 0.012 * way);
          still.updateMatrix();
          coils.setMatrixAt(coil, still.matrix);
          coils.setColorAt(coil++, ink.set(way > 0 ? 0x59e8ff : 0x9a8bff).multiplyScalar(0.75 * slow));
        }
      });
      pips.visible = bars > 0;
      pips.geometry.setDrawRange(0, bars);
      position.needsUpdate = state.needsUpdate = true;
      shadows.instanceMatrix.needsUpdate = true;
      shadows.visible = !dissolved;
      coils.count = coil;
      coils.visible = coil > 0;
      coils.instanceMatrix.needsUpdate = true;
      if (coils.instanceColor) coils.instanceColor.needsUpdate = true;

      const aimed = s.divers[s.hovered];
      const face = (part: typeof target, at: Vec, on: boolean, scale: number) => {
        const { power, time: clock } = part.uniforms;
        power.value = damp(power.value, Number(on), 14, dt || 0.016);
        clock.value = time;
        if (on) part.mesh.position.set(...at);
        part.mesh.visible = power.value > 0.02;
        part.mesh.quaternion.copy(camera.quaternion);
        part.mesh.scale.setScalar(scale * (1.25 - 0.25 * power.value));
      };
      face(target, aimed?.at ?? [0, 0, 0], !!aimed?.hp, 0.2);
      face(goal, s.shark.goal, s.shark.busy && !s.shark.attack, 0.11);

      // The eel watches the nearest diver, or the player.
      a.copy(camera.position);
      let nearest = 1.6;
      for (const d of s.divers) {
        const far = d.hp ? b.set(...d.at).distanceTo(moray.mouth) : 9;
        if (far < nearest) {
          nearest = far;
          a.copy(b);
        }
      }
      moray.advance(s.eel, dt, a);
      const { mouth } = shelf.doors[s.eel.den];
      range.position.copy(mouth);
      const shell = range.material.uniforms.power;
      shell.value = damp(shell.value, Number(editing), 5, dt || 0.016);
      range.visible = shell.value > 0.02;

      const routeLight = [0, 1].map((side) => ((s.routesLeft >> side) & 1 ? (editing ? 0.95 : 0.34) : 0));
      driftUniforms.power.value.set(damp(driftUniforms.power.value.x, routeLight[0], 3, dt), damp(driftUniforms.power.value.y, routeLight[1], 3, dt));
      driftUniforms.pixels.value = pixels;
      driftUniforms.time.value = time;
      driftUniforms.den.value.copy(mouth);
      driftUniforms.hunting.value = shell.value;
      drift.visible = driftUniforms.power.value.lengthSq() > 0.001;
      routes.forEach((points, side) => {
        for (let i = 0; i < perRoute; i++) {
          const u = ((i + 0.6 * Math.sin(i * 9.1)) / perRoute + time * 0.018 + 1) % 1;
          const f = u * (points.length - 1.001), k = Math.floor(f);
          a.lerpVectors(points[k], points[k + 1], f - k);
          const w = i * 2.4 + time * 0.5, spread = 0.03 + 0.05 * (0.5 + 0.5 * Math.sin(i * 5.3));
          driftAt.setXYZ(side * perRoute + i, a.x + spread * Math.cos(w), a.y + spread * Math.sin(w * 1.1), a.z + spread * Math.sin(w));
        }
      });
      driftAt.needsUpdate = true;

      place.entrances.forEach((_, side) => {
        const coming = (s.routesLeft >> side) & 1;
        const next = s.phase === "wave" && s.nextRoute === side && s.nextSpawn < 3 ? 1 : 0;
        const outside = s.divers.some((d) => d.hp && d.route === side && d.progress < 0.24);
        house.announce(house.veils.findIndex((v) => (side === 0) === (v.at.z > 1)), editing ? 0.45 * coming : next || (outside ? 0.7 : 0), dt);
      });

      lantern.advance(dt, time, s.lights);

      const { count, reload, drop, bottom } = s.pistol;
      pistol.matrix.fromArray(s.pistol.matrix);
      pistol.matrixWorldNeedsUpdate = true;
      if (reload < lidOpen) firstEmpty = count;
      const last = lidOpen + discGap * (9 - firstEmpty) + discFeed;
      lid.rotation.z = reload < 0 ? 0 : 1.94 * (smoothstep(reload, 0.07, lidOpen) - smoothstep(reload, last, last + 0.26));
      for (let i = 0; i < 10; i++) {
        const disc = discs[(bottom + i) % 10];
        let y = seats[i] + seatGap * drop * (2 - drop), grow = 1;
        if (i >= count) {
          const t = clamp((reload - lidOpen - (i - firstEmpty) * discGap) / discFeed, 0, 1);
          disc.visible = reload >= 0 && t > 0;
          y = lerp(seats[0] + 16 * seatGap, y, t * (0.35 + 0.65 * t));
          grow = smoothstep(t, 0, 0.22);
        } else disc.visible = true;
        disc.position.y = y;
        disc.scale.setScalar(Math.max(0.01, grow));
      }

      lens.copy(camera.projectionMatrix);
      cornerLens.multiplyMatrices(corner, lens);
      s.pistol.shots.forEach((shot, i) => {
        const own = shots[i], head = wakeUniforms.head.value[i], dir = wakeUniforms.dir.value[i];
        a.set(...shot.at);
        if (shot.live && !own.live) {
          // Start at the drawn muzzle and join the true path within the first metre.
          own.from.copy(muzzle).applyMatrix4(pistol.matrix).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(cornerLens);
          own.from.applyMatrix4(cornerBack.copy(lens).invert()).applyMatrix4(camera.matrixWorld);
          own.shift.subVectors(own.from, a);
          own.start.copy(a);
          dir.setFromMatrixColumn(pistol.matrix, 0).normalize();
          own.age = 0;
          specks.emit(8, own.from, 0xc9f7ff, { bubble: true, size: 0.008, life: 0.5, speed: 0.5, along: dir });
        }
        a.addScaledVector(own.shift, 1 - smoothstep(a.distanceTo(own.start), 0, 1.1));
        if (own.live && !shot.live && !s.events.some((e) => e.type === "discHit" || e.type === "stripped"))
          specks.emit(9, b.set(head.x, head.y, head.z), 0xc9f7ff, { bubble: true, size: 0.014, life: 0.8, speed: 0.3, rise: 0.15 });
        own.live = own.mesh.visible = shot.live;
        const { fade } = wakeUniforms;
        fade.value[i] = shot.live ? 1 : Math.max(0, fade.value[i] - dt * 3.5);
        if (!shot.live) return;
        own.age += dt;
        if (a.distanceTo(own.from) > 0.05) dir.subVectors(a, own.from).normalize();
        head.set(a.x, a.y, a.z, a.distanceTo(own.from) / 9);
        facing(q, dir);
        own.mesh.position.copy(a);
        own.mesh.quaternion.copy(q)
          .multiply(r.setFromAxisAngle(xAxis, 0.24 * Math.sin(own.age * 22) + 0.35))
          .multiply(r.setFromAxisAngle(yAxis, 35 * own.age));
        // Grow a little with distance, so the toy disc stays readable.
        own.mesh.scale.setScalar(1 + 0.75 * a.distanceTo(camera.position));
      });
      wakeUniforms.pixels.value = pixels;
      wakes.visible = wakeUniforms.fade.value.some((f) => f > 0);

      renderer.render(scene, camera);
      camera.layers.set(1);
      camera.projectionMatrix.copy(cornerLens);
      const { background } = scene;
      scene.background = null;
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(scene, camera);
      renderer.autoClear = true;
      camera.projectionMatrix.copy(lens);
      scene.background = background;
      camera.layers.set(0);
    },
  };
}
