import * as T from "three";

const up = new T.Vector3(0, 1, 0);
const { clamp, damp } = T.MathUtils;

export class Steering {
  private path?: T.CubicBezierCurve3;
  private distance = 0;
  private length = 0;
  private speed = 0;
  private cruise = 0;
  private exit = new T.Vector3();
  private bend = 0;
  private rotation = new T.Euler(0, 0, 0, "YZX");
  private marker = new T.Mesh(
    new T.RingGeometry(0.094, 0.106, 36),
    new T.MeshBasicMaterial({
      color: 0xbaffef,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    }),
  );
  private joints: T.Object3D[];
  private lag = 0;
  private tangent = new T.Vector3();
  private plane = new T.Plane();

  private attack?: {
    heading: T.Vector3;
    path: T.CubicBezierCurve3;
    turn: number;
    initial: T.Euler;
    duration: number;
  };
  private shark: T.Group;
  constructor(shark: T.Group, scene: T.Scene) {
    this.shark = shark;
    this.joints = ["Spine1", "Spine2", "Spine3", "Spine4"].map((name) =>
      shark.getObjectByName(name)!,
    );
    this.marker.renderOrder = 10;
    scene.add(this.marker);
    this.reset();
  }

  reset(centre = true) {
    this.unpose();
    if (centre) {
      this.shark.position.set(0, 0, 0);
      this.rotation.set(0, 0, 0);
      this.shark.quaternion.identity();
    }
    this.attack = undefined;
    this.marker.visible = false;
    this.path = undefined;
    this.speed = this.bend = 0;
  }

  // Resolve a click in a plane through the orbit centre for all camera angles.
  private resolve(ray: T.Ray, camera: T.Camera, planar = false) {
    this.plane.set(camera.getWorldDirection(this.plane.normal), 0);
    const end = this.marker.position;
    if (!ray.intersectPlane(this.plane, end)) return;
    // Give edge targets extra depth. The marker stays on the clicked pixel
    // while the wider framing leaves room for the head and fins.
    const screen = end.clone().project(camera);
    const edge = Math.max(Math.abs(screen.x), Math.abs(screen.y));
    const extra = planar ? 0 : T.MathUtils.smoothstep(edge, 0.14, 0.85) * 2.1;
    end.addScaledVector(ray.direction, extra);
    return extra;
  }
  swimTo(ray: T.Ray, camera: T.Camera, planar = false) {
    const extra = this.resolve(ray, camera, planar);
    if (extra === undefined) return;
    const start = this.shark.position.clone(),
      end = this.marker.position;
    this.marker.material.color.set(0xbaffef);
    this.attack = undefined;
    const delta = end.clone().sub(start);
    const d = delta.length();
    if (d < 0.05) {
      this.path = undefined;
      this.marker.visible = false;
      this.speed = 0;
      return;
    }
    const heading = new T.Vector3(1, 0, 0).applyQuaternion(
      this.shark.quaternion,
    );
    const exit = this.exit
      .copy(delta)
      .addScaledVector(ray.direction, -extra)
      .setY(0);
    if (exit.lengthSq() < 0.02) exit.copy(heading).setY(0);
    exit.normalize();
    const lateral = heading.clone().cross(up).normalize();
    const turn = Math.max(0, -heading.dot(exit));
    // Give a reversal room in depth so the tangent never flips at a cusp.
    const handle = Math.min(1.25, d * 0.39);
    const a = start.clone().addScaledVector(heading, handle);
    const b = end
      .clone()
      .addScaledVector(exit, -handle)
      .addScaledVector(
        lateral,
        (exit.dot(lateral) > 0 ? 1 : -1) * turn * handle * 1.52,
      );
    this.path = new T.CubicBezierCurve3(start, a, b, end.clone());
    this.distance = 0;
    this.length = this.path.getLength();
    this.cruise = Math.min(
      planar ? 6.6 : 3.2,
      this.length / (0.54 + 0.7 * turn),
    );
    this.marker.visible = true;
    this.marker.material.opacity = 1;
  }
  // Aim the jaw at the pointer. The run-in and bite share one trajectory,
  // sampled from clip time so that scrubbing and replay give identical poses.
  engage(
    ray: T.Ray,
    camera: T.Camera,
    bitePoint: T.Vector3,
    runIn: number,
    contact: number,
    intercept?: T.Vector3,
  ) {
    const extra = this.resolve(ray, camera);
    if (extra === undefined) return;
    this.reset(false);
    const target = this.marker.position;
    // A close strike needs room to turn. Move further down the same ray
    // and approach from the other side when the marker is under the head.
    if (intercept) target.copy(intercept);
    else
      target.addScaledVector(
        ray.direction,
        Math.max(0, 1.45 * bitePoint.length() - extra),
      );
    const start = this.shark.position.clone();
    const initial = this.rotation.clone();
    const forward = new T.Vector3(1, 0, 0).applyQuaternion(
      this.shark.quaternion,
    );
    const heading = new T.Vector3(1, 0, 0)
      .applyQuaternion(camera.quaternion)
      .setY(0)
      .normalize();
    const side = target.clone().sub(start).dot(heading);
    if (
      Math.abs(side) < 0.59 * bitePoint.length()
        ? forward.dot(heading) > 0
        : side < 0
    )
      heading.negate();
    const yaw = Math.atan2(-heading.z, heading.x);
    const diff = yaw - initial.y;
    const turn = Math.atan2(Math.sin(diff), Math.cos(diff));
    const offset = bitePoint.clone().applyAxisAngle(up, yaw);
    const end = target.clone().sub(offset);
    const handle = offset.length();
    const approach = intercept
      ? Math.max(handle, end.distanceTo(start) * 0.33)
      : handle;
    const a = start.clone().addScaledVector(forward, approach * 0.26);
    const b = end.clone().addScaledVector(heading, -approach * 0.85);
    b.y -= handle * 0.16;
    b.addScaledVector(
      heading.clone().cross(up),
      0.46 * handle * Math.sin(turn * 0.5),
    );
    const path = new T.CubicBezierCurve3(start, a, b, end);
    this.attack = { heading, path, turn, initial, duration: runIn + contact };
    this.marker.material.color.set(0xffad6b);
    this.marker.visible = true;
    return target.clone();
  }
  strike(time: number, camera: T.Camera) {
    if (!this.attack) return;
    const { heading, path, turn, initial, duration } = this.attack;
    const t = clamp(time / duration, 0, 1);
    const rotate = T.MathUtils.smoothstep(t, 0, 0.76);
    const follow = T.MathUtils.smoothstep(time, duration, duration + 0.54);
    path.getPoint(t * (0.67 + 0.33 * t), this.shark.position);
    this.shark.position.addScaledVector(heading, 0.18 * follow);
    this.rotation.set(
      initial.x * (1 - rotate) - 0.075 * turn * Math.sin(rotate * Math.PI),
      initial.y + turn * rotate,
      initial.z * (1 - rotate) + 0.057 * Math.sin(t * Math.PI),
    );
    this.shark.quaternion.setFromEuler(this.rotation);
    this.bend = turn * Math.sin(rotate * Math.PI);
    this.marker.quaternion.copy(camera.quaternion);
    this.marker.scale.setScalar(
      (1.7 - 0.85 * t + follow * 2) *
        Math.max(1, camera.position.distanceTo(this.marker.position) / 6),
    );
    this.marker.material.opacity = 1 - follow;
    this.marker.visible = follow < 1;
  }
  get tempo() {
    return 1 + Math.min(0.86, this.speed * 0.39);
  }

  advance(dt: number, camera: T.Camera) {
    const { path, rotation } = this;
    let yawRate = 0,
      pitch = 0;
    if (path) {
      const remaining = this.length - this.distance;
      const braking = Math.sqrt(
        2 * Math.max(4.2, this.cruise * 1.4) * remaining,
      );
      this.speed = Math.min(braking, damp(this.speed, this.cruise, 4.2, dt));
      this.distance = Math.min(this.length, this.distance + this.speed * dt);
      const u = this.distance / this.length;
      path.getPointAt(u, this.shark.position);
      path.getTangentAt(u, this.tangent);
      this.tangent
        .lerp(this.exit, T.MathUtils.smoothstep(u, 0.53, 0.93))
        .normalize();
      const targetYaw = Math.atan2(-this.tangent.z, this.tangent.x);
      const diff = targetYaw - rotation.y;
      yawRate = clamp(
        5 * Math.atan2(Math.sin(diff), Math.cos(diff)),
        -2.8,
        2.8,
      );
      rotation.y += yawRate * dt;
      pitch = clamp(Math.asin(clamp(this.tangent.y, -1, 1)), -0.84, 0.84);
      this.marker.quaternion.copy(camera.quaternion);
      this.marker.scale.setScalar(
        (1 + 0.26 * Math.cos(this.distance * 6)) *
          Math.max(1, camera.position.distanceTo(this.marker.position) / 6),
      );
      this.marker.material.opacity = Math.min(1, remaining * 3.5);
      if (u === 1) {
        this.path = undefined;
        this.marker.visible = false;
      }
    } else {
      this.speed = damp(this.speed, 0, 5, dt);
    }
    this.bend = damp(this.bend, yawRate, 6, dt);
    rotation.x = damp(rotation.x, -this.bend * 0.115, 4, dt);
    rotation.z = damp(rotation.z, pitch, 5, dt);
    this.shark.quaternion.setFromEuler(rotation);
  }

  // The mixer writes the base pose first. Distribute turn lag down the spine.
  unpose() {
    if (this.lag) for (const joint of this.joints) joint.rotateY(-this.lag);
    this.lag = 0;
  }
  pose() {
    this.lag = -0.066 * this.bend;
    if (this.lag) for (const joint of this.joints) joint.rotateY(this.lag);
  }
}
