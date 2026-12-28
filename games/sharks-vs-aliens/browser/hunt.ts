import * as T from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";

const interval = 5,
  capacity = 20;
export const diverIds = ["diver", "armored", "dpv"] as const;
type DiverId = (typeof diverIds)[number];
export function isDiver(id: string): id is DiverId {
  return diverIds.some((kind) => id === kind);
}
type DiverModel = { root: T.Object3D; clip: T.AnimationClip };
const water = new T.Plane(new T.Vector3(0, 0, 1), 0);

const bloodFragment = `
  varying float opacity;
  varying float seed;
  void main(){
    vec2 uv=gl_PointCoord-.5;
    float d=length(uv);
    float swirl=sin(uv.x*13.+seed*9.)*sin(uv.y*11.-seed*3.);
    float density=1.-smoothstep(.035,.49,d+.052*swirl);
    gl_FragColor=vec4(mix(vec3(.37,.009,.05),vec3(.98,.043,.081),.54+seed*.4),density*opacity);
  }`;

// One draw per expanding plume. Large translucent wisps and small, faster
// droplets diffuse together before the slot is returned to the pool.
function bloodCloud() {
  const data = [];
  for (let i = 0; i < 180; i++) {
    const angle = i * 2.39996;
    const r = Math.sqrt((i + 0.5) / 180);
    data.push(Math.cos(angle) * r, Math.sin(angle) * r, Math.sin(17 * i));
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(data, 3));
  const uniforms = { age: { value: 0 }, pixels: { value: 1 } };
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms,
    vertexShader: `
    uniform float age;
    uniform float pixels;
    varying float opacity;
    varying float seed;
    void main(){
      seed=position.z;
      float mist=step(-.66,seed);
      float drift=1.-exp(-age*1.65);
      vec3 p=position*vec3(1.,.72,.32)*(.17+drift*(2.37-mist*.72));
      p.x+=.22*sin(position.y*9.+age*2.)*drift-.15*age;
      p.y+=.36*age+.19*sin(position.x*11.+age)*drift;
      p.z+=.31;
      vec4 view=modelViewMatrix*vec4(p,1.);
      gl_Position=projectionMatrix*view;
      gl_PointSize=clamp(pixels/max(.1,-view.z)*mix(.09,.48+.38*age,mist),2.,128.);
      opacity=(1.-smoothstep(.28,3.35,age))*(1.-mist*.71);
    }`,
    fragmentShader: bloodFragment,
  });
  const points = new T.Points(geo, material);
  points.name = "BloodCloud";
  points.frustumCulled = false;
  points.visible = false;
  return { points, uniforms };
}

// One ring for every swimmer. Samples stay in the water after their source
// turns or disappears. The shader handles diffusion on the hunt's clock.
const traceRate = 15;
function bloodTrails() {
  const lifetime = 7;
  const slots = capacity * (lifetime * traceRate + 1);
  const geometry = new T.BufferGeometry();
  const position = new T.BufferAttribute(new Float32Array(slots * 3), 3);
  const birth = new T.BufferAttribute(new Float32Array(slots), 1);
  geometry.setAttribute("position", position.setUsage(T.DynamicDrawUsage));
  geometry.setAttribute("birth", birth.setUsage(T.DynamicDrawUsage));
  const time = { value: 0 },
    pixels = { value: 1 };
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time, pixels, lifetime: { value: lifetime } },
    vertexShader: `
      attribute float birth;
      uniform float time, pixels, lifetime;
      varying float seed, opacity;
      void main(){
        float age=time-birth;
        if(age>=lifetime){
          gl_Position=vec4(2.,2.,2.,1.);
          return;
        }
        float id=float(gl_VertexID);
        seed=sin(id*17.73);
        float mist=step(-.6,seed);
        float spread=.035+age*.07;
        vec3 p=position;
        p.x+=spread*sin(id*3.1+age*.8)-age*.11;
        p.y+=spread*cos(id*1.53+age*.64)+age*(.07+.05*seed);
        vec4 view=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*view;
        float size=mix(.075+.016*age,.175+age*.135,mist);
        gl_PointSize=clamp(size*pixels/max(.1,-view.z),2.5,96.);
        opacity=(1.-smoothstep(.15,lifetime,age))*mix(.98,.8/(1.+age*.39),mist);
      }`,
    fragmentShader: bloodFragment,
  });
  const points = new T.Points(geometry, material);
  points.name = "BloodTrails";
  points.frustumCulled = false;
  points.visible = false;
  let next = 0,
    last = 0;
  function clear() {
    points.visible = false;
    next = last = time.value = 0;
    geometry.setDrawRange(0, 0);
  }
  return {
    points,
    clear,
    advance(dt: number, scale: number) {
      time.value += dt;
      pixels.value = scale;
      if (points.visible && time.value - last >= lifetime) clear();
    },
    emit(at: T.Vector3, axis: number, lag: number) {
      position.setXYZ(next, at.x - 0.28 * axis, at.y - 0.06, 0.16);
      birth.setX(next, time.value - lag);
      position.needsUpdate = birth.needsUpdate = true;
      last = time.value;
      points.visible = true;
      geometry.drawRange.count = Math.min(slots, geometry.drawRange.count + 1);
      next = (next + 1) % slots;
    },
  };
}

// Both armor pips stay legible in the wide game camera. Batch them into
// a single overlay draw instead of adding a sprite or DOM node per diver.
function armorPips() {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute(
    "position",
    new T.BufferAttribute(new Float32Array(capacity * 3), 3),
  );
  geometry.setAttribute(
    "state",
    new T.BufferAttribute(new Float32Array(capacity * 3), 3),
  );
  const points = new T.Points(
    geometry,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      vertexShader: `
      attribute vec3 state;
      varying vec3 status;
      void main(){
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=22.+state.y*12.;
        status=state;
      }`,
      fragmentShader: `
      varying vec3 status;
      void main(){
        vec2 p=gl_PointCoord-.5;
        float x=abs(abs(p.x)-.232);
        if(x>.226||abs(p.y)>.132)discard;
        vec3 col=vec3(.024,.075,.105);
        if(x<.186&&abs(p.y)<.084){
          col=mix(vec3(1.,.61,.28),vec3(.26,.96,.84),status.z);
          if(status.x<2.)col=p.x<0.?vec3(1.,.77,.33):vec3(.25,.33,.41);
        }
        gl_FragColor=vec4(mix(col,vec3(1.),status.y),.95);
      }`,
    }),
  );
  points.name = "Armor";
  points.frustumCulled = false;
  points.renderOrder = 5;
  points.visible = false;
  return points;
}

type Swimmer = {
  kind: DiverId;
  health: number;
  flash: number;
  stunned: number;
  sparks: T.Group;
  nextTrace: number;
  root: T.Object3D;
  mixer: T.AnimationMixer;
  age: number;
  phase: number;
  speed: number;
  lane: number;
};

export class Hunt {
  readonly group = new T.Group();
  private pool: Swimmer[] = [];
  private sparkShape = new T.OctahedronGeometry(0.081);
  private sparkColor = new T.MeshBasicMaterial({ color: 0xffdc54 });
  private trap?: T.Object3D;
  private captive?: Swimmer;
  private strikeStart = new T.Vector3();
  private strikeEnd = new T.Vector3();
  ambushTime = 0;
  get seabed() {
    return -this.height * 0.39;
  }
  arm(shark: T.Object3D) {
    this.trap = shark;
    shark.position.set(this.width * 0.18, this.seabed + 0.31, 0);
    for (const s of this.pool) if (s.root.visible) this.pose(s);
  }
  place(ray: T.Ray) {
    if (!this.trap || this.captive) return;
    const point = ray.intersectPlane(water, new T.Vector3());
    if (point) this.trap.position.x = T.MathUtils.clamp(point.x, -0.39 * this.width, 0.39 * this.width);
  }
  private ambush(dt: number, pixels: number) {
    const shark = this.trap!;
    const bed = this.seabed + 0.31;
    const jawX = shark.position.x + 1.28;
    if (!this.captive) {
      shark.position.y = bed;
      this.captive = this.pool.find(s => s.root.visible &&
        Math.abs(s.root.position.x - jawX) < 0.91);
      if (!this.captive) return;
      this.strikeStart.copy(this.captive.root.position);
      this.strikeEnd.set(jawX, bed + 0.13, 0);
    }
    const prey = this.captive;
    this.ambushTime = Math.min(1, this.ambushTime + dt);
    const t = this.ambushTime;
    const pull = T.MathUtils.smoothstep(t, 0.4, 0.94);
    const leap = T.MathUtils.smoothstep(t, 0, 0.4) * (1 - pull);
    shark.position.y = bed + (this.strikeStart.y - bed - 0.13) * leap;
    prey.root.position.lerpVectors(this.strikeStart, this.strikeEnd, pull);
    prey.root.rotation.z = 0.64 * Math.sin(Math.PI * pull);
    if (t >= 1) {
      this.captive = undefined;
      this.ambushTime = 0;
      this.bite(this.strikeEnd, pixels);
    }
  }
  private clouds = [bloodCloud(), bloodCloud()];
  private trails = bloodTrails();
  private tracePosition = new T.Vector3();
  private nextCloud = 0;
  private models: Record<DiverId, DiverModel>;
  private pips = armorPips();
  private sequence = 0;
  private width = 0;
  private height = 0;
  private elapsed = 0;
  caught = 0;
  count = 0;

  constructor(scene: T.Scene, models: Record<DiverId, DiverModel>) {
    this.models = models;
    this.group.add(this.pips, this.trails.points);
    this.group.visible = false;
    for (const { points } of this.clouds) this.group.add(points);
    scene.add(this.group);
  }

  get running() {
    return this.group.visible;
  }
  get remaining() {
    return interval - this.elapsed;
  }
  get full() {
    return this.count === capacity;
  }

  fit(height: number) {
    this.height = height;
    for (const s of this.pool) if (s.root.visible) this.pose(s);
    this.updatePips();
  }

  start(width: number, height: number) {
    this.stop();
    this.width = width;
    this.height = height;
    this.group.visible = true;
    this.spawn();
  }
  stop() {
    this.trap = this.captive = undefined;
    this.ambushTime = 0;
    this.group.visible = false;
    this.pips.visible = false;
    this.trails.clear();
    this.sequence = this.elapsed = this.caught = this.count = 0;
    for (const { root } of this.pool) root.visible = false;
    for (const { points } of this.clouds) points.visible = false;
  }
  private spawn() {
    if (this.full) return;
    const i = this.sequence++;
    const kind = diverIds[i % diverIds.length];
    const model = this.models[kind];
    let diver = this.pool.find((s) => !s.root.visible && s.kind === kind);
    if (!diver) {
      // Share geometry and material, give each swimmer its own skeleton.
      const root = clone(model.root);
      const mixer = new T.AnimationMixer(root);
      mixer.clipAction(model.clip).play();
      const sparks = new T.Group();
      for (let i = 0; i < 3; i++) {
        const angle = i * 2 * Math.PI / 3;
        const spark = new T.Mesh(this.sparkShape, this.sparkColor);
        spark.position.set(0.32 * Math.cos(angle), 0, 0.32 * Math.sin(angle));
        spark.scale.y = 1.65;
        sparks.add(spark);
      }
      sparks.visible = false;
      root.add(sparks);
      diver = {
        root,
        sparks,
        mixer,
        kind,
        health: 1,
        flash: 0,
        stunned: 0,
        nextTrace: Infinity,
        age: 0,
        phase: 0,
        speed: 0,
        lane: 0,
      };
      this.pool.push(diver);
      this.group.add(root);
    }
    diver.age = 0;
    diver.health = kind === "diver" ? 1 : 2;
    diver.flash = 0;
    diver.stunned = 0;
    diver.nextTrace = Infinity;
    diver.lane = (((0.709 + i * 0.618034) % 1) - 0.5) * 0.67;
    diver.phase = (i === 0 ? 2.45 : 1.93) + (i % 2) * Math.PI;
    diver.speed = kind === "dpv" ? 0.11 : 0.055;
    diver.root.visible = true;
    diver.mixer.setTime((i * 0.837) % model.clip.duration);
    this.count++;
    this.pose(diver);
  }

  // Bounded lanes let uneaten divers turn and return without teleporting.
  // The same analytic trajectory predicts the intercept for a tapped diver.
  private position(s: Swimmer, age: number, out: T.Vector3) {
    const t = s.phase + s.speed * age;
    return out.set(
      0.421 * this.width * Math.sin(t),
      this.trap
        ? this.seabed + 1.85 + 0.68 * Math.sin(4 * t + s.phase)
        : s.lane * this.height + 0.35 * Math.sin(4 * t),
      0,
    );
  }
  private pose(s: Swimmer) {
    this.position(s, s.age, s.root.position);
    const t = s.phase + s.speed * s.age;
    s.root.rotation.y = Math.atan2(0.13 * Math.sin(t), Math.cos(t));
    s.root.rotation.z = 0.074 * Math.cos(4 * t) + 0.17 * s.flash;
    s.sparks.visible = s.stunned > 0;
    if (s.stunned > 0) {
      s.root.rotation.z += 0.45 + 0.09 * Math.sin(s.stunned * 12);
      s.sparks.position.set(0.44, 0.51, 0);
      s.sparks.rotation.y = 7 * s.stunned;
    }
  }
  private updatePips() {
    const geo = this.pips.geometry;
    const { position, state } = geo.attributes;
    let n = 0;
    for (const s of this.pool) {
      if (!s.root.visible || s.kind === "diver") continue;
      position.setXYZ(n, s.root.position.x, s.root.position.y + 0.56, 0);
      state.setXYZ(n, s.health, s.flash, s.kind === "dpv" ? 1 : 0);
      n++;
    }
    this.pips.visible = n > 0;
    geo.setDrawRange(0, n);
    position.needsUpdate = state.needsUpdate = true;
  }
  advance(dt: number, pixels: number) {
    this.trails.advance(dt, pixels);
    for (const s of this.pool) {
      if (!s.root.visible) continue;
      if (s === this.captive) continue;
      const moving = Math.max(0, dt - s.stunned);
      s.stunned = Math.max(0, s.stunned - dt);
      s.age += moving;
      s.flash = Math.max(0, s.flash - 2.2 * dt);
      s.mixer.update(moving);
      this.pose(s);
      while (s.nextTrace <= s.age) {
        this.position(s, s.nextTrace, this.tracePosition);
        this.trails.emit(
          this.tracePosition,
          Math.cos(s.root.rotation.y),
          s.age - s.nextTrace,
        );
        s.nextTrace += 1 / traceRate;
      }
    }
    if (this.trap) this.ambush(dt, pixels);
    for (const { points, uniforms } of this.clouds) {
      if (!points.visible) continue;
      uniforms.pixels.value = pixels;
      uniforms.age.value += dt;
      if (uniforms.age.value >= 3.35) points.visible = false;
    }
    this.elapsed += dt;
    if (this.elapsed >= interval - 1e-8) {
      this.elapsed = Math.max(0, this.elapsed - interval);
      this.spawn();
    }
    this.updatePips();
  }
  private nearest(point: T.Vector3, tolerance: number) {
    let best: Swimmer | undefined;
    let distance = tolerance;
    for (const s of this.pool) {
      if (!s.root.visible) continue;
      if (s === this.captive) continue;
      const dx = point.x - s.root.position.x;
      const dy = point.y - s.root.position.y;
      const axis = Math.cos(s.root.rotation.y);
      // The torso is the origin. Include the head and the trailing fins.
      const tail = -1.48 * axis;
      const nose = (s.kind === "dpv" ? 1.43 : 0.58) * axis;
      const x = T.MathUtils.clamp(
        dx,
        Math.min(tail, nose),
        Math.max(tail, nose),
      );
      const d = Math.hypot(dx - x, dy);
      if (d < distance) {
        best = s;
        distance = d;
      }
    }
    return best;
  }
  aim(ray: T.Ray, delay: number, tolerance: number) {
    const point = ray.intersectPlane(water, new T.Vector3());
    if (!point) return;
    const diver = this.nearest(point, tolerance);
    return diver ? this.position(diver, diver.age + Math.max(0, delay - diver.stunned), point) : point;
  }
  isStunned(ray: T.Ray, tolerance: number) {
    const point = ray.intersectPlane(water, new T.Vector3());
    return !!point && !!this.nearest(point, tolerance)?.stunned;
  }
  whip(point: T.Vector3) {
    const diver = this.nearest(point, 0.48);
    if (!diver) return false;
    diver.stunned = 4;
    this.pose(diver);
    return true;
  }
  bite(point: T.Vector3, pixels: number) {
    const diver = this.nearest(point, 0.48);
    if (!diver) return "miss";
    if (--diver.health > 0) {
      diver.flash = 1;
      this.trails.emit(diver.root.position, Math.cos(diver.root.rotation.y), 0);
      diver.nextTrace = diver.age + 1 / traceRate;
      this.updatePips();
      return "armor";
    }
    diver.root.visible = false;
    this.updatePips();
    this.count--;
    this.caught++;
    const cloud = this.clouds[this.nextCloud++ % this.clouds.length];
    cloud.points.position.copy(point);
    cloud.points.visible = true;
    cloud.uniforms.age.value = 0;
    cloud.uniforms.pixels.value = pixels;
    return "caught";
  }
}
