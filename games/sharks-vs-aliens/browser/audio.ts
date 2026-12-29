import { Mix } from "./mix";

export type AudioManifest = {
  audio: Record<string, string>;
  scores: Record<string, string>;
};

function loopToggle(title: string, enabled: boolean) {
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = enabled;
  label.title = "Loop " + title;
  input.setAttribute("aria-label", label.title);
  label.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 2 4 4-4 4M20 6H8a5 5 0 0 0-5 5m5 11-4-4 4-4m-4 4h12a5 5 0 0 0 5-5"/></svg>';
  label.prepend(input);
  return { label, input };
}
function refresh(button: HTMLButtonElement, title: string, playing: boolean) {
  button.textContent = (playing ? "■  " : "▶  ") + title;
  button.classList.toggle("playing", playing);
  button.setAttribute("aria-label", (playing ? "Stop " : "Play ") + title);
}

export async function setupAudio(
  { audio, scores }: AudioManifest,
  progress: (input: HTMLInputElement) => void,
) {
  const hint = document.getElementById("hint")!;
  const stream = new Audio();
  stream.preload = "none";
  stream.loop = true;
  const volume = document.getElementById("music") as HTMLInputElement;
  const effects = document.getElementById("effects") as HTMLInputElement;
  const buffers = new Map<string, AudioBuffer>();
  const previews = new Map<string, () => void>();
  let context: AudioContext | undefined;
  let mix: Mix | undefined;
  let muted = false;
  function levels() {
    progress(volume);
    progress(effects);
    if (!mix) return;
    mix.music.gain.value = muted ? 0 : Number(volume.value);
    mix.effects.gain.value = muted ? 0 : Number(effects.value);
  }
  levels();
  volume.oninput = effects.oninput = levels;

  // Unlock from a gesture, before a later animation frame can request a cue.
  function unlock() {
    if (!context) {
      context = new AudioContext({ latencyHint: "interactive" });
      mix = new Mix(context, buffers);
      context.createMediaElementSource(stream).connect(mix.music);
      mix.changed = (id) => previews.get(id)?.();
      levels();
    }
    if (context.state !== "running") void context.resume();
  }
  document.addEventListener("pointerdown", unlock);
  document.addEventListener("keydown", unlock);
  document.addEventListener("click", unlock, true);

  // A single streaming element enforces exclusive playback even on rapid
  // track changes. No full-size music files are fetched until selected.
  const row = document.getElementById("music-track")!;
  const loop = loopToggle("music", true);
  loop.input.onchange = () => {
    stream.loop = loop.input.checked;
  };
  const tracks = new Map<string, HTMLButtonElement>();
  let selected = "";
  function updateScore() {
    for (const [id, button] of tracks)
      refresh(button, scores[id], id === selected && !stream.paused);
  }
  stream.onplay = stream.onpause = stream.onended = updateScore;
  stream.onerror = () => {
    hint.textContent = "Cannot load " + audio[selected];
    updateScore();
  };
  for (const [id, title] of Object.entries(scores)) {
    const button = document.createElement("button");
    tracks.set(id, button);
    refresh(button, title, false);
    button.onclick = () => {
      if (selected === id && !stream.paused) {
        stream.pause();
        stream.currentTime = 0;
      } else {
        if (selected !== id) {
          selected = id;
          stream.src = "./" + audio[id];
        }
        stream.play().catch((error) => {
          if (error.name !== "AbortError") hint.textContent = error.message;
        });
      }
      updateScore();
    };
    row.append(button);
  }
  row.append(loop.label);

  // Decode before enabling gameplay. Offline decoding needs no autoplay grant.
  const decoder = new OfflineAudioContext(2, 1, 48000);
  const names: Record<string, string> = {
    bite: "Bite",
    dash: "Dash",
    cry: "Cry",
  };
  const pending = [];
  for (const [id, path] of Object.entries(audio)) {
    if (Object.hasOwn(scores, id)) continue;
    const title = names[id] ?? id;
    const button = document.createElement("button");
    const toggle = loopToggle(title, false);
    const row = document.createElement("div");
    row.className = "sound";
    button.disabled = true;
    const update = () => refresh(button, title, mix?.playing(id) ?? false);
    previews.set(id, update);
    update();
    button.onclick = () => mix?.preview(id, toggle.input.checked);
    toggle.input.onchange = () => mix?.setLoop(id, toggle.input.checked);
    row.append(button, toggle.label);
    document.getElementById("sounds")!.append(row);
    pending.push(
      (async () => {
        try {
          const response = await fetch("./" + path);
          if (!response.ok) throw Error(path);
          buffers.set(
            id,
            await decoder.decodeAudioData(await response.arrayBuffer()),
          );
          button.disabled = false;
        } catch {
          button.title = "Cannot load " + path;
          hint.textContent = button.title;
        }
      })(),
    );
  }
  await Promise.all(pending);
  // A level borrows the score player. A track the user already started simply keeps playing.
  // The selection and position from before return at the end.
  let before: { selected: string; time: number; playing: boolean } | undefined;
  const resume = () => void stream.play().catch(() => {});
  const score = {
    begin() {
      before = { selected, time: stream.currentTime, playing: !stream.paused };
      if (before.playing) return;
      if (!selected) {
        selected = Object.keys(scores)[0];
        stream.src = "./" + audio[selected];
      }
      stream.currentTime = 0;
      resume();
    },
    hold(on: boolean) {
      if (on) stream.pause();
      else if (!stream.ended) resume();
    },
    mute(on: boolean) {
      muted = on;
      levels();
    },
    end() {
      if (!before) return;
      const { selected: id, time, playing } = before;
      before = undefined;
      score.mute(false);
      if (playing) resume();
      else {
        stream.pause();
        selected = id;
        if (id) stream.currentTime = time;
        else {
          stream.removeAttribute("src");
          stream.load();
        }
      }
      updateScore();
    },
  };
  return {
    score,
    stopAll() {
      stream.pause();
      mix?.silence();
    },
    silence: () => mix?.silence(),
    cue: (id: string, caught = false) => mix?.cue(id, caught),
  };
}
