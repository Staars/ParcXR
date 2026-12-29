import * as T from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { armorPips, bloodCloud, bloodTrails, traceRate } from "./particles.ts";

const interval = 5,
  capacity = 20;
export const diverIds = ["diver", "armored", "dpv"] as const;
type DiverId = (typeof diverIds)[number];
export function isDiver(id: string): id is DiverId {
  return diverIds.some((kind) => id === kind);
}
type DiverModel = { root: T.Object3D; clip: T.AnimationClip };
const water = new T.Plane(new T.Vector3(0, 0, 1), 0);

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
  private trails = bloodTrails(capacity);
  private tracePosition = new T.Vector3();
  private nextCloud = 0;
  private models: Record<DiverId, DiverModel>;
  private pips = armorPips(capacity);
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
      state.setXYZW(n, s.health, s.flash, s.kind === "dpv" ? 1 : 0, 0);
      n++;
    }
    this.pips.visible = n > 0;
    geo.setDrawRange(0, n);
    position.needsUpdate = state.needsUpdate = true;
  }
  private trace(s: Swimmer, lag: number) {
    const at = this.tracePosition;
    at.set(at.x - 0.28 * Math.cos(s.root.rotation.y), at.y - 0.06, 0.16);
    this.trails.emit(at, lag);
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
        this.trace(s, s.age - s.nextTrace);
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
      this.tracePosition.copy(diver.root.position);
      this.trace(diver, 0);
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
