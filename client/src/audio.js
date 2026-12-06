const tracks = {
  lobby: "",
  question: "",
  reveal: "",
  finished: "",
};

const audio = new Audio();
audio.loop = true;
audio.volume = 0.5;

let enabled = false;
let currentPhase = null;
let unlocked = false;

function pickSrc(phase) {
  if (phase === "reveal" && !tracks.reveal) return tracks.question || "";
  return tracks[phase] || "";
}

export function unlockAudio() {
  // Call from a user gesture to improve autoplay success.
  if (unlocked) return;
  unlocked = true;
  if (enabled && currentPhase) {
    playPhase(currentPhase);
  }
}

export function setEnabled(v) {
  enabled = !!v;
  if (!enabled) {
    audio.pause();
  } else if (currentPhase) {
    playPhase(currentPhase);
  }
}

export function isEnabled() {
  return enabled;
}

export function setVolume(v) {
  const n = Math.max(0, Math.min(1, Number(v)));
  audio.volume = n;
  return n;
}

export function getVolume() {
  return audio.volume;
}

export function setTrack(phase, url) {
  if (!(phase in tracks)) return;
  tracks[phase] = url || "";
  if (enabled && currentPhase === phase) {
    playPhase(phase);
  }
}

export function clearTrack(phase) {
  if (!(phase in tracks)) return;
  tracks[phase] = "";
  if (currentPhase === phase) {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }
}

export function getTracks() {
  return { ...tracks };
}

export async function playPhase(phase) {
  currentPhase = phase;
  if (!enabled) return;
  const src = pickSrc(phase);
  if (!src) {
    audio.pause();
    // don't clear src aggressively if none; just pause
    return;
  }

  // Avoid restarting same track
  const currentSrc = audio.currentSrc || audio.src || "";
  if (currentSrc !== src) {
    audio.src = src;
    audio.currentTime = 0;
  }

  try {
    await audio.play();
  } catch {
    // Autoplay may be blocked until user interaction.
  }
}

export function stopMusic() {
  currentPhase = null;
  audio.pause();
}
