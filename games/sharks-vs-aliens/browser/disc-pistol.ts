import * as T from "three";

const { smoothstep, clamp, lerp } = T.MathUtils;
const water = new T.Plane(new T.Vector3(0, 0, 1), 0);
const flight = 0.52,
  ripple = 0.23;
const open = 0.38,
  feed = 0.23,
  spacing = 0.072,
  close = 0.35;
type Disc = T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;

// The disc keeps its original color. One reusable marker per slot marks the
// point where it crosses the swimmers' plane, with no collision callbacks.
class Shot {
  readonly disc: Disc;
  readonly ring: T.Mesh<T.RingGeometry, T.MeshBasicMaterial>;
  readonly start = new T.Vector3();
  readonly end = new T.Vector3();
  private depth = 1;
  private age = Infinity;

  constructor(scene: T.Scene, source: Disc, ring: T.RingGeometry) {
    this.disc = source.clone();
    this.ring = new T.Mesh(
      ring,
      new T.MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
      }),
    );
    this.ring.renderOrder = 4;
    this.disc.visible = this.ring.visible = false;
    scene.add(this.disc, this.ring);
  }
  clear() {
    this.disc.visible = this.ring.visible = false;
    this.age = Infinity;
  }
  launch(
    source: Disc,
    origin: T.Vector3,
    destination: T.Vector3,
    camera: T.PerspectiveCamera,
  ) {
    this.disc.material = source.material;
    this.ring.material.color.copy(source.material.color);
    this.start.copy(origin);
    this.end.copy(destination);
    this.depth =
      (camera.position.z - origin.z) / (camera.position.z - destination.z);
    this.age = 0;
    this.advance(0, camera);
  }
  advance(dt: number, camera: T.PerspectiveCamera) {
    if (this.age === Infinity) return;
    this.age += dt;
    if (this.age >= flight + ripple) return this.clear();
    const t = Math.min(1, this.age / flight);
    this.disc.visible = t < 1;
    this.ring.visible = t === 1;
    // Perspective-correct interpolation keeps the throw readable over the
    // large depth change between a handheld toy and the swimmers.
    const u = (t * this.depth) / (1 - t + t * this.depth);
    this.disc.position.lerpVectors(this.start, this.end, u);
    this.disc.rotation.set(
      0.16 + 0.48 * t + 0.08 * Math.sin(13 * t),
      t * 21,
      0.19 * Math.sin(8 * t),
    );
    const distance = camera.position.z - this.disc.position.z;
    this.disc.scale.setScalar(Math.max(1, distance * 0.53));
    if (this.ring.visible) {
      const f = (this.age - flight) / ripple;
      this.ring.position.copy(this.end);
      this.ring.scale.setScalar(distance * (0.013 + 0.027 * f));
      this.ring.material.opacity = 1 - f;
    }
  }
}

export class DiscPistol {
  readonly model: T.Group;
  readonly shots: Shot[];
  private camera: T.PerspectiveCamera;
  private lid: T.Object3D;
  private muzzle: T.Vector3;
  private origin = new T.Vector3();
  private destination = new T.Vector3();
  private slots: Disc[];
  private stack: Disc[];
  private base: number;
  private pitch: number;
  private reloadTime = 0;
  private firstEmpty = 0;
  private drop = 0;
  private aim = new T.Vector2();
  private shotIndex = 0;
  count: number;
  reloading = false;

  constructor(scene: T.Scene, camera: T.PerspectiveCamera, asset: T.Group) {
    this.camera = camera;
    this.model = asset.clone();
    this.model.name = "Held pistol";
    camera.add(this.model);
    this.lid = this.model.getObjectByName("Lid")!;
    this.muzzle = new T.Vector3().fromArray(
      this.model.getObjectByName("Shell")!.userData.muzzle,
    );
    this.slots = this.model.getObjectByName("Discs")!.children as Disc[];
    this.base = this.slots[0].position.y;
    this.pitch = this.slots[1].position.y - this.base;
    this.stack = this.slots.slice();
    this.count = this.capacity;
    const ring = new T.RingGeometry(0.9, 1, 40);
    this.shots = this.slots.map((d) => new Shot(scene, d, ring));
    this.reset();
  }

  get capacity() {
    return this.slots.length;
  }
  reset() {
    this.model.visible = this.reloading = false;
    this.drop = this.shotIndex = this.reloadTime = 0;
    this.count = this.capacity;
    this.stack = this.slots.slice();
    this.aim.set(0, 0);
    for (const shot of this.shots) shot.clear();
    this.advance(0, this.aim);
  }
  fire(ray: T.Ray) {
    if (
      !this.model.visible ||
      this.reloading ||
      !this.count ||
      !ray.intersectPlane(water, this.destination)
    )
      return false;
    this.model.localToWorld(this.origin.copy(this.muzzle));
    const bottom = this.stack.shift()!;
    this.shots[this.shotIndex++ % this.capacity].launch(
      bottom,
      this.origin,
      this.destination,
      this.camera,
    );
    bottom.visible = false;
    this.stack.push(bottom);
    this.count--;
    this.drop = 1;
    return true;
  }
  reload() {
    if (!this.model.visible || this.reloading || this.count === this.capacity)
      return false;
    this.firstEmpty = this.count;
    this.reloadTime = 0;
    this.reloading = true;
    return true;
  }
  advance(dt: number, pointer: T.Vector2) {
    for (const shot of this.shots) shot.advance(dt, this.camera);
    this.aim.lerp(pointer, 1 - Math.exp(-dt * 13));
    this.drop = Math.max(0, this.drop - dt / 0.14);
    let sideways = 0,
      angle = 0;
    if (this.reloading) {
      this.reloadTime += dt;
      const t = this.reloadTime;
      const last =
        open + spacing * (this.capacity - this.firstEmpty - 1) + feed;
      const finish = last + close;
      sideways = smoothstep(t, 0, 0.32) - smoothstep(t, last + 0.04, finish);
      angle =
        1.94 * (smoothstep(t, 0.07, open) - smoothstep(t, last, last + 0.26));
      if (t >= finish) {
        this.count = this.capacity;
        this.reloading = false;
      }
    }
    this.lid.rotation.z = angle;
    for (const [i, disc] of this.stack.entries()) {
      disc.visible = i < this.count;
      disc.position.y =
        this.base + this.pitch * (i + this.drop * (2 - this.drop));
      disc.scale.setScalar(1);
      if (!this.reloading || i < this.count) continue;
      const t = clamp(
        (this.reloadTime - open - (i - this.firstEmpty) * spacing) / feed,
        0,
        1,
      );
      disc.visible = t > 0;
      // Stagger the incoming discs above the open tube. Each lands on
      // its predecessor; already loaded discs never move during refill.
      const above = this.base + this.pitch * (this.capacity + 6);
      disc.position.y = lerp(above, disc.position.y, t * (0.35 + 0.65 * t));
      disc.scale.setScalar(smoothstep(t, 0, 0.22));
      if (t === 1) this.count++;
    }
    const a = this.camera.aspect;
    const depth = lerp(0.42, 0.54, sideways) / Math.min(1, a);
    const half = depth * Math.tan(T.MathUtils.degToRad(this.camera.fov * 0.5));
    const kick = Math.sin(Math.PI * this.drop);
    // Dip the held model out of the way when aiming into its corner.
    const dip =
      smoothstep(this.aim.x, 0.14, 0.53) * smoothstep(-this.aim.y, 0.06, 0.64);
    this.model.position.set(
      half * a * lerp(0.64 + 0.056 * this.aim.x, 0.26, sideways),
      half * lerp(-0.81 + 0.044 * this.aim.y - 0.39 * dip, -0.35, sideways),
      -depth + 0.008 * kick,
    );
    this.model.rotation.set(
      lerp(-0.08, 0, sideways),
      lerp(2.62 - 0.26 * this.aim.x, 3.04, sideways),
      lerp(0.13 + 0.19 * this.aim.y + 0.057 * kick, 0, sideways),
      "YZX",
    );
  }
}
