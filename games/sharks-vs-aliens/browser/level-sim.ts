// Loads the shared C++ level and decodes its snapshot. Field order matches bridge.cpp.
export const phases = ["setup", "wave", "between", "won", "lost"] as const;
export const kinds = ["scuba", "armored", "dpv"] as const;
export const eventTypes = [
  "rush", "snap", "armor", "caught", "stolen", "discHit",
  "stripped", "strike", "eelCaught", "waveClear", "won", "lost",
] as const;
export type Vec = [x: number, y: number, z: number];
export type Press = { command?: boolean; fire?: boolean; squeeze?: boolean };
export type Snapshot = ReturnType<typeof decode>;

type Core = {
  memory: WebAssembly.Memory;
  _initialize(): void;
  reset(): void;
  start(): void;
  pause(on: boolean): void;
  moveEel(den: number): number;
  route(side: number): number;
  place(): number;
  walk(seconds: number, forward: number, strafe: number, turn: number): number;
  snapshot(): number;
  tick(
    seconds: number,
    ...input: [
      hx: number, hy: number, hz: number,
      dx: number, dy: number, dz: number,
      view: number, command: number, fire: number, squeeze: number,
    ]
  ): void;
};

function reader(data: Float32Array) {
  let cursor = 0;
  const next = () => data[cursor++];
  return {
    next,
    flag: () => next() !== 0,
    vec: (): Vec => [next(), next(), next()],
    list: <V>(length: number, read: () => V) => Array.from({ length }, read),
  };
}

// Rooms are floor polygons. An opening spans a to b on the wall of its room and leads through
// depth metres of wall into another room, or outside if beyond is -1.
export const openingKinds = ["door", "window", "entrance"] as const;
export type Place = ReturnType<typeof decodePlace>;
function decodePlace(data: Float32Array) {
  const { next, flag, vec, list } = reader(data);
  return {
    size: next(),
    eelRange: next(),
    start: vec(),
    lantern: vec(),
    rooms: list(next(), () => ({ height: next(), corners: list(next(), vec) })),
    openings: list(next(), () => ({
      kind: openingKinds[next()], room: next(), beyond: next(),
      bottom: next(), top: next(), depth: next(), walkable: flag(), a: vec(), b: vec(),
    })),
    dens: list(next(), () => ({ mouth: vec(), out: vec() })),
    // The opening each route enters through.
    entrances: list(next(), next),
  };
}

export function decode(data: Float32Array) {
  const { next, flag, vec, list } = reader(data);
  return {
    phase: phases[next()],
    paused: flag(),
    wave: next(),
    waves: next(),
    waveSize: next(),
    spawned: next(),
    lights: next(),
    maxLights: next(),
    stars: next(),
    bites: next(),
    eelCatches: next(),
    hovered: next(),
    nextRoute: next(),
    nextSpawn: next(),
    routesLeft: next(),
    shark: {
      at: vec(), yaw: next(), tilt: next(), bank: next(), bend: next(), clock: next(),
      busy: flag(), attack: flag(), age: next(), goal: vec(),
    },
    eel: { den: next(), clock: next(), rest: next(), lunge: next(), target: vec() },
    pistol: {
      count: next(), bottom: next(), reload: next(), drop: next(),
      matrix: list(16, next),
      shots: list(10, () => ({ live: flag(), at: vec() })),
    },
    divers: list(next(), () => ({
      kind: kinds[next()], hp: next(), hits: next(), route: next(),
      progress: next(), age: next(), flash: next(), slowed: next(),
      at: vec(), heading: vec(),
    })),
    events: list(next(), () => ({ type: eventTypes[next()], at: vec() })),
  };
}

export async function loadLevel(bytes: BufferSource) {
  // The C++ runtime links these calls, but the simulation performs no I/O.
  const unsupported = () => 8;
  const wasi = new Proxy({}, { get: () => unsupported, has: () => true });
  const { instance } = await WebAssembly.instantiate(bytes, { wasi_snapshot_preview1: wasi });
  const core = instance.exports as unknown as Core;
  core._initialize();
  const read = (pointer: number, length: number) =>
    new Float32Array(core.memory.buffer, pointer, length);
  return {
    reset: () => core.reset(),
    start: () => core.start(),
    pause: (on: boolean) => core.pause(on),
    moveEel: (den: number) => !!core.moveEel(den),
    tick(seconds: number, head: Vec, ray: Vec, view = 0, press: Press = {}) {
      core.tick(seconds, ...head, ...ray, view,
        Number(!!press.command), Number(!!press.fire), Number(!!press.squeeze));
    },
    route(side: number): Vec[] {
      const points = 97;
      const data = read(core.route(side), points * 3);
      return Array.from({ length: points }, (_, i) => [data[3 * i], data[3 * i + 1], data[3 * i + 2]]);
    },
    place: () => decodePlace(read(core.place(), 256)),
    // Moves the player and returns the head pose. Paused games stand still.
    walk(seconds: number, forward = 0, strafe = 0, turn = 0): { head: Vec; view: number } {
      const data = read(core.walk(seconds, forward, strafe, turn), 4);
      return { head: [data[0], data[1], data[2]], view: data[3] };
    },
    // Hands over each event once.
    snapshot: () => decode(read(core.snapshot(), 640)),
  };
}
export type Level = Awaited<ReturnType<typeof loadLevel>>;
