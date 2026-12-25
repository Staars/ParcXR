// The same bite recording supplies both restrained open-water snaps and a
// full impact. Preview buttons audition the raw effects at the slider level.
export function cueLayers(sound: string, caught: boolean) {
  if (sound !== "bite") return [{ id: sound, gain: 1 }];
  return caught
    ? [
        { id: "bite", gain: 1 },
        { id: "cry", gain: 1 },
      ]
    : [{ id: "bite", gain: 0.16 }];
}

// Keep the score streaming and the short effects resident. A common output
// stage catches peaks when a cry, a jaw impact and the music coincide.
export class Mix {
  readonly music: GainNode;
  readonly effects: GainNode;
  private duck: GainNode;
  private context: BaseAudioContext;
  private buffers: Map<string, AudioBuffer>;
  private voices = new Map<string, AudioBufferSourceNode>();

  constructor(context: BaseAudioContext, buffers: Map<string, AudioBuffer>) {
    this.context = context;
    this.buffers = buffers;
    this.music = context.createGain();
    this.effects = context.createGain();
    this.duck = context.createGain();
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 1;
    limiter.ratio.value = 16;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.12;
    this.music.connect(this.duck).connect(limiter);
    this.effects.connect(limiter);
    limiter.connect(context.destination);
  }

  playing(id: string) {
    return this.voices.has(id);
  }

  setLoop(id: string, loop: boolean) {
    const source = this.voices.get(id);
    if (source) source.loop = loop;
  }

  stop(id: string) {
    this.voices.get(id)?.stop();
    this.voices.delete(id);
  }

  silence() {
    for (const id of this.voices.keys()) this.stop(id);
    const now = this.context.currentTime;
    this.duck.gain.cancelScheduledValues(now);
    this.duck.gain.setTargetAtTime(1, now, 0.04);
  }

  private play(id: string, gain: number, when: number, loop = false) {
    const buffer = this.buffers.get(id);
    if (!buffer) return;
    this.stop(id);
    const source = this.context.createBufferSource();
    const level = this.context.createGain();
    source.buffer = buffer;
    source.loop = loop;
    level.gain.value = gain;
    source.connect(level).connect(this.effects);
    this.voices.set(id, source);
    source.onended = () => {
      if (this.voices.get(id) === source) this.voices.delete(id);
      source.disconnect();
      level.disconnect();
      this.changed(id);
    };
    source.start(when);
    this.changed(id);
  }

  changed: (id: string) => void = () => {};

  preview(id: string, loop: boolean) {
    if (this.playing(id)) {
      this.stop(id);
      this.changed(id);
    } else this.play(id, 1, this.context.currentTime, loop);
  }

  cue(id: string, caught = false) {
    // Schedule both transients on the same render quantum, independent of
    // individual network/decode latency or animation frame rate.
    const when = this.context.currentTime + 0.006;
    if (caught) {
      this.duck.gain.cancelScheduledValues(when);
      this.duck.gain.setTargetAtTime(0.58, when, 0.016);
      this.duck.gain.setTargetAtTime(1, when + 0.76, 0.22);
    }
    for (const layer of cueLayers(id, caught))
      this.play(layer.id, layer.gain, when);
  }
}
