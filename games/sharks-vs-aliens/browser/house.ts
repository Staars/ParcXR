import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import land from "./land.svg?raw";
import type { Place, Vec } from "./level-sim.ts";
import type { Shelf } from "./shelf.ts";

const { smoothstep, damp } = T.MathUtils;
type Opening = Place["openings"][number];
const v3 = (p: Vec) => new T.Vector3(...p);

// Builds the home from the exported shell. Walls can dissolve into the reef around them.
export function makeHouse(scene: T.Scene, place: Place, shelf: Shelf) {
  const house = new T.Group();
  scene.add(house);
  const fade = { value: 0 };

  // ink colors the finish: 0 plaster, 1 oak boards, 2 ceiling, 3 painted wood, 4 framed map.
  const lists = new Map<number, T.BufferGeometry[]>();
  function add(kind: number, geometry: T.BufferGeometry, matrix: T.Matrix4, rims: (x: number, y: number) => number[]) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const p = g.attributes.position;
    const rim = new Float32Array(p.count * 4);
    for (let i = 0; i < p.count; i++) rim.set(rims(p.getX(i), p.getY(i)), i * 4);
    g.setAttribute("rim", new T.BufferAttribute(rim, 4));
    g.applyMatrix4(matrix);
    if (!lists.has(kind)) lists.set(kind, []);
    lists.get(kind)!.push(g);
  }
  const open = () => [9, 9, 9, 9];
  function box(m: T.Matrix4, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, kind = 3) {
    if (x1 - x0 < 1e-3 || y1 - y0 < 1e-3) return;
    const g = new T.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    add(kind, g, m, open);
  }
  // Wall space: X along the wall from b to a, Y up, Z into the room.
  function wallSpace(a: T.Vector3, b: T.Vector3) {
    const x = a.clone().sub(b).normalize(), y = new T.Vector3(0, 1, 0);
    return new T.Matrix4().makeBasis(x, y, new T.Vector3().crossVectors(x, y)).setPosition(b);
  }

  const holes: { o: Opening; m: T.Matrix4; width: number }[] = place.openings.map((o) => {
    const a = v3(o.a), b = v3(o.b);
    const m = wallSpace(a, b);
    return { o, m, width: a.distanceTo(b) };
  });

  place.rooms.forEach((room, r) => {
    const corners = room.corners.map(v3);
    const xs = corners.map((c) => c.x), zs = corners.map((c) => c.z);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const shape = new T.Shape(corners.map((c) => new T.Vector2(c.x, -c.z)));
    const level = (y: number, flip: boolean) => {
      const g = new T.ShapeGeometry(shape);
      if (flip) g.index!.array.reverse();
      return { g, m: new T.Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, y, 0) };
    };
    const edges = (x: number, y: number) => [x - x0, x1 - x, -y - z0, z1 + y];
    const floor = level(0, false), top = level(room.height, true);
    add(1, floor.g, floor.m, edges);
    add(2, top.g, top.m, edges);
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % corners.length];
      const m = wallSpace(a, b), length = a.distanceTo(b), back = m.clone().invert();
      const panel = new T.Shape([new T.Vector2(0, 0), new T.Vector2(length, 0), new T.Vector2(length, room.height), new T.Vector2(0, room.height)]);
      const gaps: [number, number][] = [];
      for (const { o } of holes) {
        if (o.room !== r && o.beyond !== r) continue;
        const p = v3(o.a).applyMatrix4(back), q = v3(o.b).applyMatrix4(back);
        if (Math.abs(p.z) > o.depth + 0.01 || p.x < -0.01 || p.x > length + 0.01 || q.x < -0.01 || q.x > length + 0.01) continue;
        const [l, w] = [Math.min(p.x, q.x), Math.max(p.x, q.x)];
        const low = Math.max(o.bottom, 0.0005);
        panel.holes.push(new T.Path([new T.Vector2(l, low), new T.Vector2(w, low), new T.Vector2(w, o.top), new T.Vector2(l, o.top)]));
        if (o.bottom === 0) gaps.push([l - 0.07, w + 0.07]);
      }
      const face = new T.ShapeGeometry(panel);
      add(0, face, m, (x, y) => [x, length - x, y, room.height - y]);
      let from = 0;
      for (const [l, w] of [...gaps.sort((p, q) => p[0] - q[0]), [length, length]]) {
        box(m, from, l, 0, 0.095, -0.002, 0.014);
        box(m, from, l, 0.095, 0.104, -0.002, 0.009);
        from = w;
      }
      box(m, 0, length, room.height - 0.05, room.height, -0.002, 0.035);
      box(m, 0, length, room.height - 0.075, room.height - 0.05, -0.002, 0.018);
    });
  });

  // Frames line every opening and carry trim on both faces.
  const veils: { light: T.ShaderMaterial; mesh: T.Mesh; at: T.Vector3 }[] = [];
  const glass: T.BufferGeometry[] = [];
  const haze = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { ...shelf.uniforms, fade },
    vertexShader: "varying vec2 at; void main(){at=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `varying vec2 at; uniform sampler2D water; uniform float clockTime, fade;
      void main(){
        float soft=pow(max(0.,1.-dot(at,at)),1.5), flow=texture2D(water,at*.22+clockTime*.006).g;
        gl_FragColor=vec4(vec3(.05,.34,.42)*(.7+.6*flow)*soft*max(0.,1.-2.*fade),1.);
      }`,
  });
  for (const { o, m, width } of holes) {
    const { bottom, top, depth } = o, lip = 0.018;
    box(m, -0.001, lip, bottom, top, -depth, 0);
    box(m, width - lip, width + 0.001, bottom, top, -depth, 0);
    box(m, 0, width, top - lip, top + 0.001, -depth, 0);
    for (const [z0, z1] of [[-0.001, 0.02], [-depth - 0.02, -depth + 0.001]]) {
      const low = o.kind === "window" ? bottom - 0.06 : 0;
      box(m, -0.065, 0.004, low, top + 0.065, z0, z1);
      box(m, width - 0.004, width + 0.065, low, top + 0.065, z0, z1);
      box(m, -0.085, width + 0.085, top - 0.004, top + 0.075, z0 - 0.004, z1 + 0.006);
    }
    if (!bottom) box(m, -0.04, width + 0.04, -0.02, 0.006, -depth - 0.02, 0.02, 1);
    if (o.kind === "window") {
      box(m, -0.12, width + 0.12, bottom - 0.03, bottom + 0.004, -depth - 0.03, 0.1);
      box(m, -0.09, width + 0.09, bottom - 0.075, bottom - 0.03, -0.001, 0.02);
      // Two casements stand open to the sea.
      for (const s of [0, 1]) {
        const hinge = m.clone().multiply(new T.Matrix4().makeTranslation(s * width, 0, -depth)).multiply(new T.Matrix4().makeRotationY(s ? -1.95 : 1.95));
        const w = (s ? -1 : 1) * width * 0.5;
        const [l, h] = [Math.min(0, w), Math.max(0, w)];
        box(hinge, l, l + 0.045, bottom + 0.02, top - 0.02, -0.018, 0.018);
        box(hinge, h - 0.045, h, bottom + 0.02, top - 0.02, -0.018, 0.018);
        box(hinge, l, h, bottom + 0.02, bottom + 0.07, -0.018, 0.018);
        box(hinge, l, h, top - 0.065, top - 0.02, -0.018, 0.018);
        box(hinge, l, h, (bottom + top) / 2 - 0.011, (bottom + top) / 2 + 0.011, -0.012, 0.012);
        glass.push(new T.PlaneGeometry(h - l, top - bottom - 0.08).translate((l + h) / 2, (bottom + top) / 2, 0).applyMatrix4(hinge));
      }
    } else if (o.beyond < 0) {
      // The front door is swung outwards. Raised panels and a brass knob finish the leaf.
      const hinge = m.clone().multiply(new T.Matrix4().makeTranslation(width, 0, -depth)).multiply(new T.Matrix4().makeRotationY(-1.75));
      box(hinge, -width, 0, 0.012, top - 0.01, -0.022, 0.022);
      for (const [y0, y1] of [[0.18, 0.86], [1.02, 1.86]])
        for (const x of [-width + 0.12, -width / 2 + 0.04])
          for (const z of [-0.03, 0.016]) box(hinge, x, x + width / 2 - 0.16, y0, y1, z, z + 0.014);
    }
    if (o.beyond >= 0) continue;
    // A shimmer in the frame announces the divers.
    const light = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
      uniforms: { ...shelf.uniforms, power: { value: 0 }, size: { value: new T.Vector2(width, top - bottom) } },
      vertexShader: "varying vec2 at; void main(){at=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: `
      uniform sampler2D water; uniform float clockTime, power; uniform vec2 size; varying vec2 at;
      void main(){
        vec2 p=min(at,1.-at)*size;
        float edge=min(p.x,p.y);
        float net=texture2D(water,at*size*.45+clockTime*.03).r*texture2D(water,at*size*.31-clockTime*.02).g;
        vec3 calm=vec3(.16,.62,.72)*(.10*exp(-edge*9.)+.16*net);
        float pulse=.62+.38*sin(clockTime*5.);
        vec3 alarm=vec3(1.,.5,.13)*(1.3*exp(-edge*11.)+.85*exp(-edge*46.)+.35*net)*pulse;
        gl_FragColor=vec4(calm+alarm*power,1.);
      }`,
    });
    const veil = new T.Mesh(new T.PlaneGeometry(width, top - bottom).translate(width / 2, (top + bottom) / 2, -depth * 0.55).applyMatrix4(m), light);
    house.parent!.add(veil);
    // Lit water behind the opening shows the divers as they arrive.
    const glow = new T.Mesh(new T.PlaneGeometry(4.6, 3.4), haze);
    glow.position.copy(v3(o.a).add(v3(o.b)).multiplyScalar(0.5)).setY((top + bottom) / 2 + 0.2);
    glow.position.addScaledVector(new T.Vector3().setFromMatrixColumn(m, 2), -2.3);
    glow.rotation.y = Math.atan2(m.elements[8], m.elements[10]);
    house.add(glow);
    veils.push({ light, mesh: veil, at: v3(o.a).add(v3(o.b)).multiplyScalar(0.5).setY((top + bottom) / 2) });
  }

  // Pendant lamps and a framed chart keep the rooms lived in.
  const brass = new T.MeshStandardMaterial({ color: 0xc99548, metalness: 0.45, roughness: 0.35 });
  const lampShade = new T.MeshStandardMaterial({ color: 0xf6efe0, emissive: 0xffe2b0, emissiveIntensity: 0.55, roughness: 0.8, side: T.DoubleSide });
  const fittings: T.BufferGeometry[] = [], shades: T.BufferGeometry[] = [];
  for (const room of place.rooms) {
    const centre = room.corners.reduce((s, c) => s.add(v3(c)), new T.Vector3()).divideScalar(room.corners.length);
    const h = room.height;
    const at = (g: T.BufferGeometry, y: number) => g.translate(centre.x, y, centre.z);
    fittings.push(at(new T.CylinderGeometry(0.05, 0.055, 0.02, 28), h - 0.01), at(new T.CylinderGeometry(0.004, 0.004, 0.18, 8), h - 0.1), at(new T.SphereGeometry(0.02, 16, 10), h - 0.19));
    shades.push(at(new T.LatheGeometry([[0.024, 0.055], [0.07, 0.043], [0.115, 0.012], [0.13, -0.024], [0.126, -0.026], [0.111, 0.008], [0.066, 0.036]].map(([x, y]) => new T.Vector2(x, y)), 40), h - 0.225));
  }
  const knob = holes.find(({ o }) => o.kind === "entrance")!;
  fittings.push(new T.SphereGeometry(0.028, 18, 12).translate(-knob.width + 0.07, 1.0, 0.055).applyMatrix4(
    knob.m.clone().multiply(new T.Matrix4().makeTranslation(knob.width, 0, -knob.o.depth)).multiply(new T.Matrix4().makeRotationY(-1.75))));
  house.add(new T.Mesh(mergeGeometries(fittings)!, brass), new T.Mesh(mergeGeometries(shades)!, lampShade));

  // The campaign's world map hangs on the walls as an old sea chart.
  const paper = document.createElement("canvas");
  paper.width = 1024;
  paper.height = 512;
  const chart = new T.CanvasTexture(paper);
  chart.colorSpace = T.SRGBColorSpace;
  chart.anisotropy = 8;
  {
    const ctx = paper.getContext("2d")!;
    ctx.fillStyle = "#d8c79c";
    ctx.fillRect(0, 0, 1024, 512);
    ctx.strokeStyle = "#8a744855";
    for (let x = 0; x <= 1024; x += 64) ctx.strokeRect(x, -1, 64, 514);
    for (let y = 0; y <= 512; y += 64) ctx.strokeRect(-1, y, 1026, 64);
    const [, , w, h] = land.match(/viewBox="([^"]+)"/)![1].split(/[ ,]+/).map(Number);
    ctx.scale(1024 / w, 512 / h);
    ctx.fillStyle = "#4f7f78";
    ctx.strokeStyle = "#3b4f45";
    ctx.lineWidth = w / 800;
    for (const [, d] of land.matchAll(/ d="([^"]+)"/g)) {
      const shape = new Path2D(d);
      ctx.fill(shape);
      ctx.stroke(shape);
    }
  }
  function picture(a: Vec, b: Vec, x: number, w: number, h: number) {
    const m = wallSpace(v3(a), v3(b));
    for (const [x0, x1, y0, y1] of [[-w / 2 - 0.03, -w / 2, -h / 2 - 0.03, h / 2 + 0.03], [w / 2, w / 2 + 0.03, -h / 2 - 0.03, h / 2 + 0.03], [-w / 2, w / 2, h / 2, h / 2 + 0.03], [-w / 2, w / 2, -h / 2 - 0.03, -h / 2]])
      box(m, x + x0, x + x1, 1.55 + y0, 1.55 + y1, 0, 0.022, 5);
    const print = new T.Mesh(new T.PlaneGeometry(w, h).translate(x, 1.55, 0.006).applyMatrix4(m), chartPaper);
    house.add(print);
  }
  const chartPaper = new T.MeshStandardMaterial({ map: chart, roughness: 0.9, color: new T.Color(1.3, 1, 0.82), fog: false });
  const hall = place.rooms[0].corners, living = place.rooms[1].corners;
  picture(hall[3], hall[0], 1.25, 1.1, 0.55);
  picture(living[3], living[0], 1.55, 1.3, 0.65);

  const finish: Record<number, [number, number]> = { 0: [0xe9e4d8, 0.92], 1: [0xffffff, 0.5], 2: [0xf3f1ea, 0.95], 3: [0xf2f0e9, 0.45], 5: [0x6d4a2c, 0.5] };
  for (const [kind, list] of lists) {
    const [color, roughness] = finish[kind];
    const material = new T.MeshStandardMaterial({ color, roughness, fog: false, side: kind === 3 || kind === 5 ? T.FrontSide : T.DoubleSide });
    material.customProgramCacheKey = () => "home" + kind;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, shelf.uniforms, { fade });
      shader.vertexShader = "attribute vec4 rim; varying vec4 nearRim; varying vec3 lightPos;\n" +
        shader.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\n nearRim=rim; lightPos=(modelMatrix*vec4(transformed,1.)).xyz;");
      shader.fragmentShader = `varying vec4 nearRim; varying vec3 lightPos; uniform sampler2D water; uniform float clockTime, fade;
        float hash(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5);}
        ` + shader.fragmentShader
        .replace("#include <color_fragment>", `#include <color_fragment>
        float melt=texture2D(water,(lightPos.xz+lightPos.yy*vec2(.7,.4))*.23).g*.75+texture2D(water,(lightPos.zy+lightPos.xx)*.9).g*.25;
        float left=melt-fade*1.12+.06;
        if(left<0.) discard;
        ${kind === 1 ? `
        // Oak boards with staggered joints, grain and dark seams.
        vec2 b=vec2(lightPos.x/.135,lightPos.z/1.15);
        float row=floor(b.x); b.y+=hash(vec2(row,3.))*7.;
        vec2 id=vec2(row,floor(b.y)), f=fract(b);
        float tone=hash(id);
        float grain=texture2D(water,vec2(lightPos.x*2.6+tone*9.,lightPos.z*.16+tone*5.)).g;
        float fine=sin((lightPos.x+.006*sin(lightPos.z*9.+tone*40.))*520.+grain*22.)*.5+.5;
        vec3 oak=mix(vec3(.33,.165,.068),vec3(.55,.32,.155),tone*.55+grain*.55);
        oak*=.88+.13*fine;
        float seam=smoothstep(0.,.018,min(f.x,1.-f.x))*smoothstep(0.,.0032,min(f.y,1.-f.y));
        diffuseColor.rgb=oak*mix(.34,1.,seam);` : ""}
        ${kind === 0 ? "diffuseColor.rgb*=.965+.05*texture2D(water,(lightPos.xy+lightPos.zz)*1.7).g;" : ""}`)
        .replace("#include <opaque_fragment>", `
        vec4 shade=exp(-nearRim*vec4(3.6));
        outgoingLight*=(1.-.42*shade.x)*(1.-.42*shade.y)*(1.-.36*shade.z)*(1.-.36*shade.w);
        vec3 worldN=inverseTransformDirection(normal,viewMatrix);
        vec2 uv=lightPos.xz*.33+lightPos.y*vec2(.24,.31);
        float t=clockTime*.018;
        vec2 pattern=texture2D(water,uv+t).rg;
        vec2 glints=texture2D(water,uv*1.32-t+.07*pattern.y).rg;
        float net=.55*glints.x*pattern.y+.5*pattern.x*glints.y+.16*glints.y;
        ${kind === 1 || kind === 5 ? `
        // Undo the blue of the sea light on wood. Only the floor carries a strong light net.
        outgoingLight*=vec3(1.42,1.05,.84)*(1.+net*${kind === 1 ? "1.1" : ".2"}*vec3(.85,1.1,1.1));` : `
        // White paint stays warm. The lantern may still color it.
        float bright=max(outgoingLight.g,outgoingLight.b);
        float cool=smoothstep(0.,.16*bright,bright-outgoingLight.r);
        outgoingLight=mix(outgoingLight,bright*vec3(1.16,1.09,.965),cool);
        outgoingLight*=1.+(net-.12)*.16*vec3(.85,1.,1.05);`}
        outgoingLight+=vec3(.2,1.,.95)*smoothstep(.07,0.,left)*step(.001,fade)*1.6;
        #include <opaque_fragment>`);
    };
    house.add(new T.Mesh(mergeGeometries(list.map((g) => { g.deleteAttribute("uv"); return g; }))!, material));
    for (const g of list) g.dispose();
  }
  const paneLight = new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
    vertexShader: "varying vec3 e,n; void main(){vec4 p=modelViewMatrix*vec4(position,1.);e=-p.xyz;n=normalMatrix*normal;gl_Position=projectionMatrix*p;}",
    fragmentShader: "varying vec3 e,n; void main(){float f=pow(1.-abs(dot(normalize(e),normalize(n))),2.);gl_FragColor=vec4(.3,.75,.85,.05+.35*f);}",
  });
  house.add(new T.Mesh(mergeGeometries(glass)!, paneLight));

  // Dissolved walls leave faint glowing edges.
  const lines: T.BufferGeometry[] = [];
  function line(a: T.Vector3, b: T.Vector3, radius = 0.0045) {
    const d = b.clone().sub(a), g = new T.CylinderGeometry(radius, radius, d.length(), 5, 1, true);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()));
    lines.push(g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2));
  }
  const lift = (p: T.Vector3, y: number) => p.clone().setY(y);
  for (const room of place.rooms)
    room.corners.map(v3).forEach((a, i, all) => {
      const b = all[(i + 1) % all.length];
      line(lift(a, 0.01), lift(b, 0.01));
      line(lift(a, room.height), lift(b, room.height));
      line(a, lift(a, room.height));
    });
  for (const { o } of holes) {
    const a = v3(o.a), b = v3(o.b);
    line(lift(a, o.bottom), lift(a, o.top), 0.008);
    line(lift(b, o.bottom), lift(b, o.top), 0.008);
    line(lift(a, o.top), lift(b, o.top), 0.008);
    if (o.bottom) line(lift(a, o.bottom), lift(b, o.bottom), 0.008);
  }
  const outline = new T.Mesh(mergeGeometries(lines)!, new T.MeshBasicMaterial({ color: 0x5fe9e0, transparent: true, blending: T.AdditiveBlending, depthWrite: false, fog: false }));
  scene.add(outline);

  let dissolve = 0;
  return {
    veils,
    advance(dt: number, dissolved: boolean) {
      dissolve = Math.max(0, Math.min(1, dissolve + (dissolved ? dt : -dt) / 1.1));
      fade.value = dissolve;
      house.visible = dissolve < 1;
      for (const child of house.children)
        if (child instanceof T.Mesh && [brass, lampShade, chartPaper, paneLight].includes(child.material)) child.visible = dissolve < 0.35;
      outline.material.opacity = 0.42 * smoothstep(dissolve, 0.3, 1);
      outline.visible = dissolve > 0.3;
    },
    // Warms the frame of an entrance. power runs from 0 to 1.
    announce(index: number, power: number, dt: number) {
      const { value } = veils[index].light.uniforms.power;
      veils[index].light.uniforms.power.value = damp(value, power, 5, dt);
    },
  };
}
