import * as T from "three";

// Particle systems shared by Chomp and the levels. Every system is one draw call.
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
export function bloodCloud() {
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
// turns or disappears. The shader handles diffusion on the caller's clock.
export const traceRate = 15;
export function bloodTrails(capacity: number) {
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
    emit(at: T.Vector3, lag: number) {
      position.setXYZ(next, at.x, at.y, at.z);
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
export function armorPips(capacity: number) {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute(
    "position",
    new T.BufferAttribute(new Float32Array(capacity * 3), 3),
  );
  geometry.setAttribute(
    "state",
    new T.BufferAttribute(new Float32Array(capacity * 4), 4),
  );
  const points = new T.Points(
    geometry,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      vertexShader: `
      attribute vec4 state;
      varying vec4 status;
      void main(){
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=22.+state.y*12.;
        status=state;
      }`,
      fragmentShader: `
      varying vec4 status;
      void main(){
        vec2 p=gl_PointCoord-.5;
        // Discs that already struck intact armor show as dots under the bars.
        float dots=abs(p.x)*9.;
        if(p.y>.2&&p.y<.34&&dots<1.5&&abs(p.x*9.-floor(p.x*9.+.5))<.27&&floor(p.x*9.+.5)+1.<status.w){
          gl_FragColor=vec4(1.,.98,.9,.95);
          return;
        }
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

export type Puff = {
  speed?: number;
  rise?: number;
  size?: number;
  life?: number;
  spread?: number;
  bubble?: boolean;
  along?: T.Vector3;
};

// Bubbles and sparks share one ring buffer. The shader moves each particle from its birth.
export function motes(slots: number) {
  const geometry = new T.BufferGeometry();
  const names = { position: 3, velocity: 4, timing: 4, color: 3 };
  const data = Object.entries(names).map(([name, size]) => {
    const attribute = new T.BufferAttribute(new Float32Array(slots * size), size);
    geometry.setAttribute(name, attribute.setUsage(T.DynamicDrawUsage));
    return attribute;
  });
  const [position, velocity, timing, tint] = data;
  const time = { value: 0 }, pixels = { value: 1 };
  const points = new T.Points(
    geometry,
    new T.ShaderMaterial({
      uniforms: { time, pixels },
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `
      attribute vec4 velocity, timing;
      attribute vec3 color;
      uniform float time, pixels;
      varying vec4 ink;
      varying float bubble;
      void main(){
        float age=time-timing.x, t=age/max(.001,timing.y);
        if(t<0.||t>=1.){
          gl_Position=vec4(2.,2.,2.,1.);
          return;
        }
        float id=float(gl_VertexID);
        vec3 p=position+velocity.xyz*(1.-exp(-3.*age))/3.;
        p.y+=velocity.w*age;
        p.xz+=.016*vec2(sin(id*3.7+age*7.),cos(id*5.1+age*6.))*min(1.,age*2.);
        vec4 view=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*view;
        bubble=timing.w;
        float grow=mix(1.-.7*t,.7+.6*t,bubble);
        gl_PointSize=clamp(timing.z*grow*pixels/max(.1,-view.z),1.5,64.);
        ink=vec4(color,smoothstep(0.,.05,t)*(1.-smoothstep(.55,1.,t)));
      }`,
      fragmentShader: `
      varying vec4 ink;
      varying float bubble;
      void main(){
        float d=length(gl_PointCoord-.5);
        float rim=1.-smoothstep(.03,.13,abs(d-.36));
        float glint=1.-smoothstep(.035,.18,length(gl_PointCoord-vec2(.32,.27)));
        float spark=pow(max(0.,1.-2.*d),2.2)*1.6;
        gl_FragColor=vec4(ink.rgb,ink.a*mix(spark,.34*rim+.62*glint,bubble));
      }`,
    }),
  );
  points.name = "Motes";
  points.frustumCulled = false;
  const heading = new T.Vector3(), ink = new T.Color();
  let next = 0;
  timing.array.fill(-99);
  return {
    points,
    clear() {
      timing.array.fill(-99);
      timing.needsUpdate = true;
    },
    advance(dt: number, scale: number) {
      time.value += dt;
      pixels.value = scale;
    },
    emit(count: number, at: T.Vector3, color: number, puff: Puff = {}) {
      const { speed = 0, rise = 0, size = 0.02, life = 1, spread = 0, bubble = false, along } = puff;
      ink.set(color);
      for (let i = 0; i < count; i++) {
        heading.randomDirection();
        position.setXYZ(next, at.x + heading.x * spread, at.y + heading.y * spread, at.z + heading.z * spread);
        if (along) heading.multiplyScalar(0.5).add(along);
        heading.multiplyScalar(speed * (0.35 + 0.65 * Math.random()));
        velocity.setXYZW(next, heading.x, heading.y, heading.z, rise * (0.6 + 0.6 * Math.random()));
        timing.setXYZW(next, time.value, life * (0.55 + 0.45 * Math.random()), size * (0.45 + 0.85 * Math.random()), Number(bubble));
        tint.setXYZ(next, ink.r, ink.g, ink.b);
        next = (next + 1) % slots;
      }
      for (const attribute of data) attribute.needsUpdate = true;
    },
  };
}
