import { duration, makeCutscenes, sequences, type Sequence } from "./cutscenes";
import { makeStudio } from "./creator";
import * as T from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { makeAtlantis } from "./atlantis";
import { environment } from "./room";

type Model = { root: T.Group; actions: Map<string, T.AnimationAction> };
const { smoothstep, lerp } = T.MathUtils;

export function createIntro(
  renderer: T.WebGLRenderer,
  asset: (id: string) => Model,
  finish: (showMap: boolean) => void,
) {
  const film = document.getElementById("cinema") as HTMLDialogElement;
  const title = film.querySelector<HTMLElement>(".film-title")!;
  const mute = document.getElementById("mute")!;
  const score = new Audio();
  score.preload = "none";
  score.src = "./atlantis.mp3";
  const seek = document.getElementById("film-time") as HTMLInputElement;
  const pause = document.getElementById("film-pause")!;
  const skip = document.getElementById("skip")!;
  const name = document.getElementById("film-name")!;
  let renderShot: ReturnType<typeof makeShots> | undefined;
  let reels: ReturnType<typeof makeCutscenes> | undefined;
  let reel: Sequence | undefined;
  let paused = false,
    elapsed = 0,
    offset = 0,
    volume = 1;
  let silentStart: number | undefined;
  let lastFrame = -1;

  function setTime(t: number) {
    elapsed = t;
    score.currentTime = offset + t;
    if (silentStart !== undefined) silentStart = performance.now() - 1000 * t;
  }
  function play() {
    paused = false;
    pause.textContent = "Pause";
    silentStart = undefined;
    void score.play().catch((error) => {
      if (error.name !== "AbortError" && film.open)
        silentStart = performance.now() - 1000 * elapsed;
    });
  }
  function freeze() {
    paused = true;
    score.pause();
    pause.textContent = elapsed >= duration ? "Replay" : "Play";
  }
  score.onended = () => {
    if (!reel) film.close();
    else {
      elapsed = duration;
      freeze();
    }
  };
  mute.onclick = () => {
    score.muted = !score.muted;
    mute.textContent = score.muted ? "Unmute" : "Mute";
    mute.setAttribute("aria-pressed", String(score.muted));
  };
  skip.onclick = () => film.close();
  pause.onclick = () => {
    if (!paused) return freeze();
    setTime(elapsed >= duration ? 0 : elapsed);
    play();
  };
  seek.oninput = () => {
    setTime(Number(seek.value));
    freeze();
  };
  film.onclose = () => {
    score.pause();
    finish(!reel);
  };
  return {
    start(level: number, sequence?: Sequence) {
      lastFrame = -1;
      reel = sequence;
      volume = level;
      film.classList.toggle("reel", !!reel);
      title.hidden = !!reel;
      skip.textContent = reel ? "Close" : "Skip intro →";
      name.textContent = reel ? sequences[reel] : "Sharks vs Aliens intro";
      film.setAttribute("aria-label", name.textContent);
      film.append(renderer.domElement);
      film.showModal();
      score.volume = reel ? 0 : volume;
      offset = reel === "ambush" || reel === "blackout" ? 12 : 0;
      setTime(0);
      play();
      if (reel) reels ??= makeCutscenes(asset);
      else renderShot ??= makeShots(asset);
    },
    render() {
      if (!film.open) return false;
      if (!paused)
        elapsed =
          silentStart === undefined
            ? Math.max(0, score.currentTime - offset)
            : (performance.now() - silentStart) / 1000;
      const canvas = renderer.domElement;
      const width = canvas.clientWidth,
        height = canvas.clientHeight;
      if (
        canvas.width !== Math.floor(width * renderer.getPixelRatio()) ||
        canvas.height !== Math.floor(height * renderer.getPixelRatio())
      ) {
        renderer.setSize(width, height, false);
        lastFrame = -1;
      }
      if (reel) {
        if (paused && elapsed === lastFrame) return true;
        if (elapsed >= duration && !paused) {
          elapsed = duration;
          freeze();
        }
        score.volume =
          volume *
          smoothstep(elapsed, 0, 0.7) *
          (1 - smoothstep(elapsed, duration - 0.83, duration));
        seek.value = String(elapsed);
        seek.style.setProperty("--progress", (100 * elapsed) / duration + "%");
        canvas.style.opacity = "1";
        reels!.render(reel, elapsed, renderer);
        lastFrame = elapsed;
        return true;
      }
      const t = elapsed;
      if (t >= 24) {
        film.close();
        return true;
      }
      const end = 1 - smoothstep(t, 23.28, 24);
      title.style.opacity = String(smoothstep(t, 18.75, 20.18) * end);
      title.style.transform =
        "scale(" + lerp(0.94, 1.04, smoothstep(t, 18, 24)) + ")";
      canvas.style.opacity = String(smoothstep(t, 0, 0.62) * end);
      renderShot!(t, width / height, renderer);
      return true;
    },
  };
}

function makeShots(asset: (id: string) => Model) {
  const scene = new T.Scene();
  const water = environment(scene);
  const camera = new T.PerspectiveCamera(48, 1, 0.04, 90);
  const fog = (scene.fog = new T.FogExp2(0x062237, 0.044));
  const city = makeAtlantis();
  scene.add(city);
  // A bank of dark volcanic rock hides the skyline until the final shot.
  const basalt = new T.IcosahedronGeometry(1, 1);
  const stone = new T.MeshStandardMaterial({
    color: 0x142932,
    flatShading: true,
  });
  const rocks = new T.InstancedMesh(basalt, stone, 190);
  const random = T.MathUtils.seededRandom;
  random(63);
  const rock = new T.Object3D();
  for (let i = 0; i < rocks.count; i++) {
    const h = random() ** 2 * 5.4 + 0.22;
    rock.position.set(
      (i % 2 ? 1 : -1) * (3.5 + random() * 11),
      -2.6,
      random() * 30 - 10,
    );
    rock.rotation.set(random() * 0.4, random() * 6, random() * 0.46);
    rock.scale.set(0.4 + random() * 1.7, h, 0.4 + random() * 1.3);
    rock.updateMatrix();
    rocks.setMatrixAt(i, rock.matrix);
  }
  const floor = new T.Mesh(
    new T.PlaneGeometry(90, 90).rotateX(-Math.PI / 2),
    stone,
  );
  floor.position.y = -2;
  scene.add(rocks, floor);
  function actor(id: string, clip: string) {
    const source = asset(id);
    const model = clone(source.root);
    scene.add(model);
    const mixer = new T.AnimationMixer(model);
    mixer.clipAction(source.actions.get(clip)!.getClip()).play();
    return { model, mixer };
  }
  const studio = makeStudio(asset("diver").root);
  const divers = ["diver", "armored", "diver"].map((id) => actor(id, "Swim"));
  const sub = actor("scout", "Cruise");
  const beacon = new T.PointLight(0xffc97e, 26, 12);
  beacon.position.set(0, 2, 3.8);
  scene.add(beacon);

  // Tapered translucent shafts in front of the two pressure lamps.
  const beam = new T.ConeGeometry(1, 6, 32, 1, true)
    .translate(0, -3, 0)
    .rotateZ(Math.PI / 2);
  const haze = new T.ShaderMaterial({
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
    vertexShader: `
      varying float strength;
      void main(){
        strength=pow(1.-clamp(position.x/6.,0.,1.),2.);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying float strength;
      void main(){gl_FragColor=vec4(.54,.96,1.,.21*strength);}`,
  });
  for (const s of [-1, 1]) {
    const shaft = new T.Mesh(beam, haze);
    shaft.position.set(1.19, -0.54, s * 0.568);
    shaft.rotation.set(0, -s * 0.134, -0.16);
    sub.model.add(shaft);
  }
  let previous = 0;
  return (t: number, aspect: number, renderer: T.WebGLRenderer) => {
    const wide = Math.max(1, 1.42 / aspect);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    if (t < 13.4) {
      previous = 0;
      studio(t, aspect, renderer);
      return;
    }
    water.update(previous ? t - previous : 0, camera);
    previous = t;
    const invasion = t < 15.8;
    sub.model.visible = city.visible = beacon.visible = !invasion;
    divers.forEach(({ model, mixer }, i) => {
      model.visible = invasion;
      if (!invasion) return;
      mixer.setTime(t + i * 0.3);
      model.position.set(
        (i - 1) * 1.45,
        3.2 - (t - 13.4) * 1.17,
        5 - Math.abs(i - 1),
      );
      model.rotation.set(0, -1.57, -0.55);
    });
    if (invasion) {
      camera.position.set(1.2, 0.2, 9.8 * wide);
      camera.lookAt(0, 3.2 - (t - 13.4) * 1.17, 5);
    } else {
      const u = (t - 15.8) / 8.2;
      fog.density = lerp(0.066, 0.03, smoothstep(u, 0, 0.54));
      camera.position.set(
        -2.2 * (1 - u),
        0.48 + 3.3 * u,
        lerp(23, 15, u) * Math.min(1.32, wide),
      );
      camera.lookAt(0, lerp(1.9, 1.3, u), 0);
      sub.mixer.setTime(t);
      sub.model.rotation.set(0, 1.05, 0.03);
      sub.model.position.set(
        -4 + u * 5,
        1.13 + 0.5 * Math.sin(t),
        15.7 - u * 10,
      );
    }
    renderer.render(scene, camera);
  };
}
