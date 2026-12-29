import * as T from "three";

// Tileable Voronoi light pattern and noise. Share a small mipmapped texture
// between the sea surface and the projected highlights on the moving skin.
function waterMap() {
  const size = 256,
    n = 10;
  const data = new Uint8Array(size * size * 4);
  const random = T.MathUtils.seededRandom;
  random(728);
  const points = Array.from({ length: n * n }, () => [
    random(),
    random(),
    random(),
  ]);
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) * n) / size,
      y = (Math.floor(i / size) * n) / size;
    const u =
      x +
      0.19 * Math.sin((y * 4 * Math.PI) / n) +
      0.095 * Math.cos(((y + x) * 10 * Math.PI) / n);
    const v =
      y +
      0.16 * Math.cos((x * 6 * Math.PI) / n) +
      0.07 * Math.sin(((x - y) * 10 * Math.PI) / n);
    let first = 10,
      second = 10,
      signal = 0,
      sum = 0;
    for (let a = Math.floor(u) - 1; a <= Math.floor(u) + 1; a++)
      for (let b = Math.floor(v) - 1; b <= Math.floor(v) + 1; b++) {
        const [rx, ry, c] = points[((a + n) % n) + n * ((b + n) % n)];
        const d = (a + rx - u) ** 2 + (b + ry - v) ** 2;
        if (d < first) {
          second = first;
          first = d;
        } else if (d < second) second = d;
        const weight = Math.exp(-d * 3);
        sum += weight;
        signal += c * weight;
      }
    data[4 * i] = 255 * Math.exp(-14 * (Math.sqrt(second) - Math.sqrt(first)));
    data[4 * i + 1] = (255 * signal) / sum;
    data[4 * i + 2] = 255 * random();
    data[4 * i + 3] = 255;
  }
  const map = new T.DataTexture(data, size, size);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function environment(scene: T.Scene) {
  const uniforms = {
    water: { value: waterMap() },
    clockTime: { value: 0 },
    ocean: { value: true },
  };
  const sea = new T.Mesh(
    new T.SphereGeometry(45, 28, 16),
    new T.ShaderMaterial({
      uniforms,
      side: T.BackSide,
      depthWrite: false,
      depthTest: false,
      vertexShader: `
      varying vec3 direction;
      void main(){
        direction=position;
        gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
      }`,
      fragmentShader: `
      uniform sampler2D water;
      uniform float clockTime;
      varying vec3 direction;
      void main() {
        vec3 ray=normalize(direction);
        float h=ray.y;
        vec3 light=normalize(vec3(-.72,.59,-.76));
        float sun=max(dot(ray,light),0.);
        float scatter=pow(sun,8.);
        float depth=smoothstep(-.52,.62,h);
        vec3 col=mix(vec3(.002,.011,.033),vec3(.014,.22,.35),depth*depth);
        col+=vec3(.048,.34,.39)*scatter;
        float t=clockTime*.012;
        // A series of broad, uneven light shafts converge on the sun.
        float angle=dot(ray,normalize(vec3(.76,0.,-.72)))/max(.18,1.-h);
        vec2 shaft=vec2(angle*.53,t*.6);
        float beams=texture2D(water,shaft).g*.65+texture2D(water,shaft*3.2).g*.35;
        beams*=beams;
        col+=vec3(.065,.19,.22)*beams*(.16+scatter)*depth;
        vec2 uv=ray.xz/max(h,.06);
        vec2 swell=texture2D(water,uv*.13+t).gg;
        vec3 ripple=texture2D(water,uv*.41+swell*.12-t).rgb;
        float surface=smoothstep(.15,.43,h);
        col+=surface*vec3(.2,.48,.56)*(.22+scatter)*(ripple.r*.55+ripple.g*.8+swell.x-.83);
        col+=vec3(.41,.69,.76)*pow(sun,34.);
        float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
        gl_FragColor=vec4(col+(.5-grain)*.002,1.);
        #include <colorspace_fragment>
      }`,
    }),
  );
  sea.frustumCulled = false;
  sea.renderOrder = -1;
  scene.add(sea);
  const dust = new T.BufferGeometry();
  dust.setAttribute(
    "position",
    new T.Float32BufferAttribute(
      Array.from(
        { length: 1900 * 3 },
        () => T.MathUtils.seededRandom() * 17 - 8.5,
      ),
      3,
    ),
  );
  const snow = new T.Points(
    dust,
    new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
      uniform float clockTime;
      varying float brightness;
      void main(){
        vec3 p=position;
        p.x=mod(p.x+8.5-clockTime*.105,17.)-8.5;
        p.y+=.12*sin(clockTime*.62+p.z*6.);
        vec4 v=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*v;
        float distanceToEye=-v.z;
        gl_PointSize=clamp(10./distanceToEye,1.,5.);
        brightness=smoothstep(.45,1.9,distanceToEye)*(1.-smoothstep(3.,16.,distanceToEye));
      }`,
      fragmentShader: `
      varying float brightness;
      void main(){
        float alpha=1.-smoothstep(0.,.5,length(gl_PointCoord-.5));
        gl_FragColor=vec4(.71,.95,1.,alpha*.5*brightness);
      }`,
    }),
  );
  scene.add(snow);
  const grid = new T.GridHelper(32, 32, 0x44637b, 0x233d50);
  grid.position.y = -1.38;
  scene.background = new T.Color(0x10202e);
  scene.add(grid);
  const seabed = new T.Group();
  scene.add(seabed);
  seabed.visible = false;
  const sand = new T.MeshStandardMaterial({ color: 0x346676, roughness: 1 });
  const shelf = new T.PlaneGeometry(90, 24, 180, 48).rotateX(-Math.PI / 2);
  const coords = shelf.attributes.position;
  for (let i = 0; i < coords.count; i++) {
    const x = coords.getX(i), z = coords.getZ(i);
    const ripple = 0.057 * Math.sin(2.6 * z + Math.sin(x)) + 0.036 * Math.cos(1.7 * x + z);
    coords.setY(i, ripple - Math.max(0, z - 2) * 0.56);
  }
  shelf.computeVertexNormals();
  seabed.add(new T.Mesh(shelf, sand));
  const stone = new T.DodecahedronGeometry(1);
  const basalt = new T.MeshStandardMaterial({ color: 0x153646, flatShading: true });
  for (let i = 0; i < 95; i++) {
    const rock = new T.Mesh(stone, basalt);
    const r = 0.13 + 0.54 * Math.sin(i * 42) ** 4;
    rock.position.set(0.52 * i - 24, 0, -2.4 - 1.7 * Math.cos(i * 5));
    rock.scale.set(r * 1.5, r * 0.81, r);
    rock.rotation.y = i * 0.9;
    seabed.add(rock);
  }
  let ambush = false;
  const sky = new T.HemisphereLight();
  const key = new T.DirectionalLight();
  const rim = new T.DirectionalLight();
  key.position.set(3, 5, 3);
  rim.position.set(-2, 3, -4);
  scene.add(sky, key, rim);
  function setOcean(enabled: boolean) {
    sea.visible = snow.visible = uniforms.ocean.value = enabled;
    grid.visible = !enabled;
    seabed.visible = enabled && ambush;
    sky.color.set(enabled ? 0xc2ecff : 0xffffff);
    sky.groundColor.set(enabled ? 0x4e9cb5 : 0xbac7cd);
    sky.intensity = enabled ? 1.32 : 1.75;
    key.color.set(enabled ? 0xd4faff : 0xfff9f0);
    key.intensity = enabled ? 1.62 : 2.1;
    rim.color.set(enabled ? 0x62efff : 0xd9e8ff);
    rim.intensity = enabled ? 4.7 : 1.2;
  }
  setOcean(true);
  function illuminate(shark: T.Group) {
    shark.traverse((node) => {
      if (node instanceof T.Mesh && !(node instanceof T.SkinnedMesh)) {
        const material: T.MeshStandardMaterial = node.material;
        if (node.name.endsWith("_glass")) {
          material.onBeforeCompile = (shader) => {
            shader.fragmentShader = shader.fragmentShader.replace(
              "#include <opaque_fragment>",
              `
              vec3 r = reflect(-normalize(vViewPosition), normal);
              float sky = smoothstep(-.05, .26, r.y);
              float edge = pow(1.-abs(dot(normal,normalize(vViewPosition))), 2.);
              outgoingLight = mix(vec3(.002,.012,.034), vec3(.015,.24,.36), sky)
                + vec3(.15,.64,.78) * edge + vec3(.9) * pow(max(0.,dot(r,normalize(vec3(.3,.6,.45)))),32.);
              #include <opaque_fragment>`,
            );
          };
        } else if (node.name.endsWith("_lamps")) {
          material.emissive.set(0x1b2b29);
        } else if (node.name === "Acrylic") {
          // Simulate two softbox reflections on the clear tube. Retain the
          // opaque depth test so the cap, hinge and stack occlude its far wall.
          material.depthWrite = false;
          material.onBeforeCompile = (shader) => {
            shader.fragmentShader = shader.fragmentShader.replace(
              "#include <opaque_fragment>",
              `
              float facing=abs(dot(normal,normalize(vViewPosition)));
              float rim=pow(1.-facing,2.);
              float stripe=1.-smoothstep(.005,.035,abs(normal.x-.23));
              float panel=1.-smoothstep(.055,.108,abs(normal.x+.65));
              float light=.48*stripe+.12*panel+rim*.84;
              diffuseColor.a=min(.95,.065+light);
              outgoingLight=mix(vec3(.29,.64,.76),vec3(.96,1.,1.),min(1.,light*2.7));
              #include <opaque_fragment>`,
            );
          };
        } else if (node.name === "Shell" || node.name === "Lid") {
          material.onBeforeCompile = (shader) => {
            shader.fragmentShader = shader.fragmentShader.replace(
              "#include <opaque_fragment>",
              `
              vec3 reflection=reflect(-normalize(vViewPosition),normal);
              float key=max(0.,dot(reflection,normalize(vec3(-.59,-.105,1.))));
              float top=max(0.,dot(reflection,normalize(vec3(.4,.8,.55))));
              outgoingLight+=diffuseColor.rgb*.14;
              outgoingLight+=vec3(.40*pow(key,142.)+.18*pow(top,34.));
              #include <opaque_fragment>`,
            );
          };
        } else {
          if (!material.vertexColors && !material.emissive.getHex()) {
            material.emissive.copy(material.color).multiplyScalar(0.22);
          }
        }
        return;
      }
      if (!(node instanceof T.SkinnedMesh)) return;
      const material: T.MeshStandardMaterial = node.material;
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader =
          "varying vec3 lightPos;\n" +
          shader.vertexShader.replace(
            "#include <project_vertex>",
            `
          #include <project_vertex>
          lightPos=(modelMatrix*vec4(transformed,1.)).xyz;`,
          );
        shader.fragmentShader =
          `
          varying vec3 lightPos;
          uniform sampler2D water;
          uniform float clockTime;
          uniform bool ocean;
        ` +
          shader.fragmentShader.replace(
            "#include <opaque_fragment>",
            `
          if(ocean) {
            vec3 worldN=inverseTransformDirection(normal,viewMatrix);
            vec2 uv=(lightPos.xz+lightPos.y*vec2(.57,.72))*.27;
            float t=clockTime*.018;
            vec2 pattern=texture2D(water,uv+t).rg;
            vec2 glints=texture2D(water,uv*1.32-t+.07*pattern.y).rg;
            float sun=max(0.,dot(worldN,normalize(vec3(-.4,.84,.35))));
            outgoingLight*=.87+sun*(.32*pattern.y+.5*glints.y+.54*glints.x*pattern.y+.4*pattern.x*glints.y);
            float edge=pow(1.-max(0.,dot(normal,normalize(vViewPosition))),3.);
            outgoingLight+=vec3(.055,.18,.26)*edge;
          }
          #include <opaque_fragment>
        `,
          );
      };
    });
  }
  return {
    uniforms,
    lights: { sky, key, rim },
    setOcean,
    setFloor(y: number, trap = false) {
      ambush = trap;
      seabed.visible = trap && sea.visible;
      seabed.position.y = y;
      grid.position.y = y;
    },
    illuminate,
    update: (dt: number, camera: T.Camera) => {
      snow.position.copy(camera.position);
      uniforms.clockTime.value += dt;
    },
  };
}
