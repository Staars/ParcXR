import * as T from "three";

export function makeAtlantis(): T.Group {
  const city = new T.Group();
  const stone = new T.MeshStandardMaterial({ color: 0x648995, roughness: 0.8 });
  const bronze = new T.MeshStandardMaterial({
    color: 0xda9850,
    metalness: 0.48,
  });
  const dome = new T.MeshStandardMaterial({
    color: 0x198f98,
    metalness: 0.35,
    roughness: 0.24,
  });
  const light = new T.MeshBasicMaterial({ color: 0x76fff3 });
  const gold = new T.MeshBasicMaterial({ color: 0xffcf76 });
  const column = new T.CylinderGeometry(0.82, 1, 1, 12);
  const drum = new T.CylinderGeometry(1, 1, 1, 32);
  const roof = new T.SphereGeometry(1, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  const spire = new T.ConeGeometry(1, 1, 8);
  const block = new T.BoxGeometry();

  const batches = new Map<T.BufferGeometry, Map<T.Material, T.Object3D[]>>();

  function place(
    geometry: T.BufferGeometry,
    material: T.Material,
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth = width,
  ) {
    const mesh = new T.Object3D();
    mesh.position.set(x, y, z);
    mesh.scale.set(width, height, depth);
    if (!batches.has(geometry)) batches.set(geometry, new Map());
    const materials = batches.get(geometry)!;
    if (!materials.has(material)) materials.set(material, []);
    materials.get(material)!.push(mesh);
    return mesh;
  }

  function temple(x: number, z: number, radius: number, height: number) {
    const floor = height - radius * 1.25;
    place(column, stone, x, (floor - 2) / 2, z, radius * 1.23, floor + 2);
    place(drum, bronze, x, floor, z, radius * 1.09, radius * 0.16);
    place(drum, light, x, floor + radius * 0.12, z, radius, radius * 0.04);
    place(drum, dome, x, floor + radius * 0.65, z, radius * 0.65, radius * 1.3);
    for (let i = 0; i < 16; i++) {
      const angle = (i * Math.PI) / 8;
      const px = x + radius * Math.sin(angle);
      const pz = z + radius * Math.cos(angle);
      place(
        column,
        stone,
        px,
        floor + radius * 0.65,
        pz,
        radius * 0.105,
        radius * 1.3,
      );
      place(
        block,
        gold,
        (px - x) * 0.68 + x,
        floor + radius * 0.68,
        (pz - z) * 0.68 + z,
        radius * 0.065,
        radius * 0.73,
        radius * 0.04,
      ).rotation.y = angle;
    }
    place(drum, bronze, x, height, z, radius * 1.16, radius * 0.18);
    place(roof, dome, x, height, z, radius, radius * 0.75);
    place(
      spire,
      bronze,
      x,
      height + radius * 0.88,
      z,
      radius * 0.18,
      radius * 0.55,
    );
    place(
      spire,
      light,
      x,
      height + radius * 1.24,
      z,
      radius * 0.06,
      radius * 0.39,
    );
  }

  temple(0, 0, 2.45, 3.45);
  for (const side of [-1, 1]) {
    temple(side * 4.7, -2, 1.15, 4.8);
    temple(side * 7.6, 0, 1.6, 2.4);
    temple(side * 11, -3, 0.95, 4);
    temple(side * 13, 1, 1.3, 1.4);
    temple(side * 3.65, 3.2, 0.75, 1.6);
    for (let i = 0; i < 15; i++) {
      const x = side * (i + 0.5);
      const h = 2.6 + 3.8 * (0.5 + 0.5 * Math.sin(i * 7.8 + side));
      place(column, stone, x, h / 2 - 2, -6, 0.58, h);
      place(spire, bronze, x, h - 1, -6, 0.44, 2);
      place(drum, light, x, h - 2, -6, 0.5, 0.1);
    }
  }
  for (let i = 0; i < 12; i++) {
    place(
      block,
      stone,
      0,
      -0.75 - i * 0.1,
      2.6 + i * 0.34,
      3.4 + i * 0.2,
      0.2,
      0.36,
    );
  }
  // Share each column, window and roof across the skyline.
  for (const [geometry, materials] of batches) {
    for (const [material, transforms] of materials) {
      const instances = new T.InstancedMesh(
        geometry,
        material,
        transforms.length,
      );
      transforms.forEach((transform, index) => {
        transform.updateMatrix();
        instances.setMatrixAt(index, transform.matrix);
      });
      city.add(instances);
    }
  }
  return city;
}
