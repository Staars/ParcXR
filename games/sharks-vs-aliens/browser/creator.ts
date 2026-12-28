import * as T from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";

const { smoothstep, lerp } = T.MathUtils;

export function makeStudio(source: T.Group) {
  const scene = new T.Scene();
  scene.background = new T.Color(0x08051a);
  const camera = new T.PerspectiveCamera(42, 1, 0.03, 50);
  const steel = new T.MeshStandardMaterial({ color: 0x26304d, metalness: 0.5 });
  const skin = new T.MeshStandardMaterial({ color: 0x8646be, roughness: 0.38 });
  const black = new T.MeshStandardMaterial({ color: 0x120e24 });
  const neon = (color: number) => new T.MeshBasicMaterial({ color });
  const pink = neon(0xff297e), cyan = neon(0x56faff), yellow = neon(0xffdf55);
  const cube = new T.BoxGeometry(), sphere = new T.SphereGeometry(1, 32, 24);

  function part(parent: T.Object3D, geometry: T.BufferGeometry, material: T.Material,
    x: number, y: number, z: number, w: number, h: number, d: number) {
    const mesh = new T.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    parent.add(mesh);
    return mesh;
  }
  function panel(w: number, h: number, x: number, y: number, z: number) {
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = Math.round(1024 * h / w);
    const ctx = canvas.getContext("2d")!;
    const map = new T.CanvasTexture(canvas);
    map.colorSpace = T.SRGBColorSpace;
    const mesh = part(scene, new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map }), x, y, z, 1, 1, 1);
    return { ctx, map, mesh };
  }
  scene.add(new T.HemisphereLight(0xffeeff, 0x5454ff, 1.5));
  function lamp(color: number, x: number, y: number, z: number, power: number) {
    const light = new T.PointLight(color, power, 12);
    light.position.set(x,y,z);
    scene.add(light);
    return light;
  }
  lamp(0xff2178, -2, 4, -1, 48);
  lamp(0x42caff, 2, 3, 3, 46);
  part(scene, cube, steel, 0, -0.18, 0, 20, 0.3, 12);
  for (let i = -10; i <= 10; i++) {
    part(scene, cube, i % 3 ? steel : pink, i * 0.85, 2, -3, 0.09, 8, 0.08);
  }

  // The livestream camera catches the host shouting into his workstation.
  const head = new T.Group();
  scene.add(head);
  head.position.set(0, 2.45, 0);
  part(head, sphere, skin, 0, 0.17, 0, 0.89, 0.94, 0.74);
  part(head, sphere, skin, 0, -0.34, 0.12, 0.65, 0.56, 0.59);
  const blond = new T.MeshStandardMaterial({ color: 0xffdc69, emissive: 0x603410 });
  const tips = new T.MeshStandardMaterial({ color: 0xfff2bd, emissive: 0x714820 });
  part(head, sphere, blond, 0, 0.82, -0.04, 0.89, 0.47, 0.78);
  // Overlapping swept locks, with light tips above the darker roots.
  for (let i = -5; i <= 5; i++) {
    const lock = part(head, sphere, i % 2 ? blond : tips, i * 0.138 - 0.1,
      1.01 - 0.015 * i * i, 0.44 - 0.014 * i * i, 0.2, 0.49, 0.26);
    lock.rotation.z = 0.65 + 0.06 * i;
    lock.rotation.x = -0.3;
  }
  const mouth = part(head, sphere, black, 0, -0.43, 0.67, 0.39, 0.23, 0.102);
  part(mouth, sphere, pink, 0, -0.62, 0.66, 0.57, 0.25, 0.14);
  const tooth = new T.ConeGeometry(1, 1, 8);
  const enamel = neon(0xfff0cc);
  for (let i = -4; i <= 4; i++) {
    const x = i * 0.19;
    part(mouth, tooth, enamel, x, 0.62 - 0.4 * x * x, 0.62 - x * x * 0.32,
      0.096, 0.56, 0.22).rotation.z = Math.PI;
    part(mouth, tooth, enamel, x, -0.78 + 0.42 * x * x, 0.64 - x * x * 0.32,
      0.083, 0.36, 0.18);
  }
  const monitor = new T.Group();
  scene.add(monitor);
  monitor.position.set(2.32, 2.06, 1.76);
  monitor.rotation.y = 0.89;
  part(monitor, cube, steel, 0, 0, 0, 2.36, 1.52, 0.13);
  part(monitor, cube, cyan, 0, 0, -0.074, 2.29, 1.44, 0.025);
  part(monitor, cube, black, 0, 0, 0.09, 2.19, 1.36, 0.07);
  part(monitor, cube, steel, 0, -1.05, 0.14, 0.17, 0.96, 0.16);
  part(monitor, cube, steel, 0, -1.49, 0, 0.87, 0.08, 0.49);
  for (let i = -4; i <= 4; i++)
    part(monitor, cube, steel, i * 0.13, -0.38, 0.13, 0.04, 0.21, 0.02);
  part(monitor, cube, pink, 0, 0.1, 0.14, 0.28, 0.24, 0.04).rotation.z = Math.PI / 4;
  part(monitor, cube, black, 0, 0.82, 0, 0.44, 0.17, 0.16);
  part(monitor, sphere, pink, 0, 0.82, 0.08, 0.044, 0.044, 0.04);
  part(scene, sphere, black, 0, 0.72, 0, 0.91, 1.04, 0.64);
  part(scene, cube, pink, 0, 1.44, 0.36, 1.22, 0.08, 0.36);
  const hands: T.Mesh[] = [];
  for (const side of [-1, 1]) {
    const eye = part(head, sphere, black, side * 0.38, 0.12, 0.599, 0.4, 0.23, 0.165);
    eye.rotation.z = side * 0.42;
    part(eye, sphere, yellow, 0, 0, 0.54, 0.8, 0.66, 0.57);
    part(eye, sphere, black, 0, 0, 1, 0.13, 0.55, 0.12);
    part(head, sphere, skin, side * 0.84, 0.28, 0, 0.59, 0.15, 0.19).rotation.z = side * 0.5;
    part(head, sphere, steel, side * 0.91, 0.06, 0.16, 0.18, 0.4, 0.39);
    part(head, sphere, pink, side * 1.03, 0.06, 0.2, 0.09, 0.27, 0.28);
    part(scene, sphere, skin, side * 0.84, 0.95, 0.68, 0.2, 0.22, 0.76).rotation.x = 0.39;
    const hand = part(scene, sphere, skin, side * 0.68, 0.72, 1.36, 0.29, 0.17, 0.34);
    hands.push(hand);
    for (let i = -1; i <= 1; i++)
      part(hand, sphere, skin, i * 0.63, -0.25, 0.81, 0.27, 0.54, 0.8);
  }
  part(scene, cube, steel, 0, 0.35, 1.6, 4.5, 0.35, 1.56);
  for (let i = -7; i <= 7; i++)
    part(scene, cube, cyan, i * 0.155, 0.54, 1.68, 0.13, 0.04, 0.12);
  const live = panel(1.86, 0.33, -0.28, 1.2, 2.03);
  live.ctx.fillStyle = "#d70e55";
  live.ctx.fillRect(0,0,1024,180);
  live.ctx.fillStyle = "white";
  live.ctx.font = "bold 86px monospace";
  live.ctx.fillText("● LIVE   WeCube", 80, 120);

  const screen = panel(4.8, 2.7, 5, 2, 0);
  const bezel = part(scene, cube, steel, 5, 2, -0.11, 5.04, 2.94, 0.18);
  const preview = clone(source);
  preview.traverse((obj) => {
    if (obj instanceof T.Mesh)
      obj.material = new T.MeshBasicMaterial({ color: 0x54f7ef, wireframe: true });
  });
  preview.position.set(6.26, 2.36, 0.7);
  preview.scale.setScalar(1.02);
  scene.add(preview);

  // The moving build plane clips each skinned mesh in world space.
  const bed = 0.4;
  lamp(0xbdefff, 10, 4, 3, 42);
  lamp(0xff3388, 14, 3, -1, 25);
  part(scene, cube, steel, 12, 0.18, 0, 6, 0.42, 2);
  const plane = new T.Plane(new T.Vector3(0, -1, 0), bed);
  const carriage = new T.Group();
  scene.add(carriage);
  part(carriage, cube, steel, 0, 0.16, 0, 5.8, 0.18, 0.28);
  part(carriage, cube, cyan, 0, 0, 0, 5.5, 0.025, 1.3);
  const glow = lamp(0x18eaff, 12, 1, 0.7, 8);
  const copies: T.Object3D[] = [];
  for (const side of [-1, 1]) {
    part(scene, cube, steel, 12 + side * 2.82, 2, 0, 0.21, 4, 0.38);
    part(scene, cube, pink, 12 + side * 2.82, 2, 0.2, 0.04, 4, 0.03);
  }
  for (let i = -1; i <= 1; i++) {
    const copy = clone(source);
    copy.visible = true;
    copy.rotation.set(0, Math.PI, Math.PI / 2);
    copy.scale.setScalar(1.55);
    copy.traverse((obj) => {
      if (obj instanceof T.Mesh) {
        obj.material = obj.material.clone();
        obj.material.clippingPlanes = [plane];
      }
    });
    copy.updateMatrixWorld(true);
    copy.traverse((obj) => {
      if (obj instanceof T.SkinnedMesh) obj.skeleton.update();
    });
    const bounds = new T.Box3().setFromObject(copy, true);

    copy.position.set(12 + i * 1.65, bed - bounds.min.y, 0);
    copies.push(copy);
    scene.add(copy);
    part(carriage, new T.ConeGeometry(0.13, 0.21, 12), yellow, i * 1.65, 0.1, 0, 1, 1, 1).rotation.z = Math.PI;
  }
  const label = panel(4.4, 0.45, 12, 3.91, 0);
  label.ctx.fillStyle = "#021829";
  label.ctx.fillRect(0,0,1024,110);
  label.ctx.fillStyle = "#70ffec";
  label.ctx.font = "bold 74px monospace";
  label.ctx.fillText("3D PRINT   × 03", 158, 80);

  return (t: number, aspect: number, renderer: T.WebGLRenderer) => {
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    const wide = Math.max(1, 1.65 / aspect);
    screen.mesh.visible = bezel.visible = t >= 3.6;
    if (t < 3.6) {
      const lean = smoothstep(t, 0.64, 1.28) - 0.63 * smoothstep(t, 2.92, 3.6);
      const shout = smoothstep(t, 0.55, 0.92) * (1 - smoothstep(t, 3.15, 3.54));
      const syllable = 0.5 + 0.5 * Math.sin(14 * t + 0.9 * Math.sin(t * 5));
      mouth.scale.y = 0.096 + shout * (0.13 + 0.115 * syllable);
      mouth.position.y = -0.39 - 0.079 * shout;
      head.rotation.set(0.1 + 0.14 * lean + 0.06 * syllable, 0.46 + 0.37 * lean,
        0.08 * Math.sin(t * 4));
      head.position.set(0.43 * lean, 2.37 + 0.08 * syllable, 0.42 * lean);
      hands.forEach((hand, i) => hand.position.y = 0.75 + 0.1 * Math.sin(16 * t + i * Math.PI));
      camera.position.set(1.24 - t * 0.33, 2.65, (6.6 - 0.56 * t) * wide + 0.6);
      camera.lookAt(0.95, 2.26, 0.46);
    } else if (t < 8) {
      const ctx = screen.ctx;
      ctx.fillStyle = "#071227";
      ctx.fillRect(0, 0, 1024, 576);
      function line(str: string, y: number, color: string) {
        ctx.fillStyle = color;
        ctx.font = "bold 44px monospace";
        ctx.fillText(str, 46, y);
      }
      line("WeCube / VIBE CODING", 78, "#ff488a");
      const prompt = "Make alien divers.\nInvade Atlantis.";
      const typed = prompt.slice(0, Math.floor((t - 3.6) * 17));
      typed.split("\n").forEach((row, i) => line(row, 184 + 57 * i, "#ffffff"));
      ["diver = build()", "fleet = clone(diver, 3)", "print3D(fleet)"].forEach((row, i) => {
        line(row.slice(0, Math.max(0, Math.floor((t - 5.45 - 0.49 * i) * 46))), 345 + i * 60, "#64f3da");
      });
      if (t > 7) line("✓ SENT TO PRINTER", 540, "#ffcb55");
      screen.map.needsUpdate = true;
      preview.visible = t > 5.45;
      preview.rotation.set(0, t * 2, Math.PI / 2);
      camera.position.set(4.36 + 0.16 * (t - 3.6), 2.17, 4.25 * wide);
      camera.lookAt(5, 2, 0);
    } else {
      const rise = smoothstep(t, 8, 11.95);
      carriage.position.set(12, bed + rise * 3.5, 0);
      carriage.visible = rise < 1;
      plane.constant = carriage.position.y;
      glow.position.y = plane.constant;
      glow.intensity = 8 * (1 - smoothstep(t, 11.7, 12.25));
      copies.forEach((copy, i) => {
        copy.position.z = smoothstep(t, 12 + i * 0.16, 13.4) * 2.6;
      });
      camera.position.set(13.45 - (t - 8) * 0.36, 2.56, 5.97 * wide);
      camera.lookAt(12, 2.02, 0);
    }
    const clipping = renderer.localClippingEnabled;
    renderer.localClippingEnabled = true;
    renderer.render(scene, camera);
    renderer.localClippingEnabled = clipping;
  };
}
