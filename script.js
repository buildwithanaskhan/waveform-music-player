const SAMPLE_RATE = 32000;

const DEMO_TRACKS = [
  {
    title: "Neon Drive", artist: "Midnight Circuit", genre: "Synthwave", duration: 222,
    colors: ["#e74398", "#8859f4"],
    synth: { bpm: 104, root: 55, pad: "saw", arp: "saw", arpRate: 4, kick: true, hat: true, snare: true, bassEvery: 2,
             chords: [[0, 3, 7], [-4, 0, 3], [-2, 2, 5], [-5, -2, 2]] },
  },
  {
    title: "Glass Hours", artist: "Aurora Lane", genre: "Dream pop", duration: 245,
    colors: ["#27d0ff", "#6f6eff"],
    synth: { bpm: 92, root: 49, pad: "tri", arp: "tri", arpRate: 2, kick: true, hat: true, snare: false, bassEvery: 4,
             chords: [[0, 4, 7], [-3, 0, 4], [-5, -1, 2], [-7, -3, 0]] },
  },
  {
    title: "Static Bloom", artist: "Paper Satellites", genre: "Indie electronic", duration: 178,
    colors: ["#ffa54f", "#ff4e79"],
    synth: { bpm: 120, root: 58.27, pad: "square", arp: "square", arpRate: 4, kick: true, hat: true, snare: true, bassEvery: 2,
             chords: [[0, 3, 7], [3, 7, 10], [-2, 2, 5], [-4, 0, 3]] },
  },
  {
    title: "Low Tide Signal", artist: "Harbor Echo", genre: "Ambient", duration: 311,
    colors: ["#38fbbc", "#1ee7f5"],
    synth: { bpm: 76, root: 41.2, pad: "sine", arp: "sine", arpRate: 2, kick: false, hat: false, snare: false, bassEvery: 8,
             chords: [[0, 7, 11], [-5, 2, 7], [-3, 4, 9], [-7, 0, 4]] },
  },
  {
    title: "Afterimage", artist: "Violet Hour", genre: "Downtempo", duration: 207,
    colors: ["#6e52e4", "#271b58"],
    synth: { bpm: 84, root: 61.74, pad: "tri", arp: "sine", arpRate: 2, kick: true, hat: false, snare: true, bassEvery: 4,
             chords: [[0, 3, 7], [-2, 1, 5], [-4, 0, 3], [-7, -4, 0]] },
  },
];

const UPLOAD_COLORS = [
  ["#e74398", "#8859f4"], ["#27d0ff", "#6f6eff"], ["#ffa54f", "#ff4e79"],
  ["#38fbbc", "#1ee7f5"], ["#6e52e4", "#271b58"],
];

const tracks = DEMO_TRACKS.map((t) => ({ ...t, kind: "synth", url: null }));

const state = {
  index: 0,
  vizMode: "radial",
  loadToken: 0,
  seeking: false,
};

const $ = (id) => document.getElementById(id);
const el = {
  app: $("app"), dropzone: $("dropzone"), fileInput: $("fileInput"),
  notice: $("notice"), queue: $("queue"),
  visual: $("visual"), canvas: $("canvas"),
  title: $("trackTitle"), sub: $("trackSub"),
  seek: $("seek"), fill: $("fill"), timeNow: $("timeNow"), timeTotal: $("timeTotal"),
  prev: $("prevBtn"), play: $("playBtn"), next: $("nextBtn"),
  modes: document.querySelectorAll(".mode"),
};

const audio = new Audio();
audio.preload = "auto";

let audioCtx = null;
let analyser = null;
let mediaSource = null;
let freqData = new Uint8Array(128);

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let noticeTimer;
function setNotice(message) {
  clearTimeout(noticeTimer);
  el.notice.hidden = !message;
  el.notice.textContent = message || "";
  if (message) noticeTimer = setTimeout(() => setNotice(""), 6000);
}

function synthesizeLoop(cfg) {
  const sr = SAMPLE_RATE;
  const beat = 60 / cfg.bpm;
  const bars = cfg.chords.length * 2;
  const len = Math.round(bars * 4 * beat * sr);

  const drums = new Float32Array(len);
  const bass = new Float32Array(len);
  const arp = new Float32Array(len);
  const pad = new Float32Array(len);

  let seed = 1234567;
  const noise = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed / 2147483647) * 2 - 1;
  };

  const osc = (wave, phase) => {
    if (wave === "sine") return Math.sin(2 * Math.PI * phase);
    if (wave === "tri") return 4 * Math.abs(phase - 0.5) - 1;
    if (wave === "saw") return 2 * phase - 1;
    return phase < 0.5 ? 1 : -1;
  };

  const addNote = (target, start, dur, freq, wave, gain, attack, decay) => {
    const n = Math.floor(dur * sr);
    const s0 = Math.floor(start * sr);
    const inc = freq / sr;
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const env = Math.min(1, t / attack) * Math.exp(-t * decay) * Math.min(1, (dur - t) / 0.04);
      phase += inc;
      if (phase >= 1) phase -= 1;
      target[(s0 + i) % len] += osc(wave, phase) * env * gain;
    }
  };

  const addKick = (start) => {
    const n = Math.floor(0.36 * sr);
    const s0 = Math.floor(start * sr);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      phase += (46 + 95 * Math.exp(-t * 26)) / sr;
      drums[(s0 + i) % len] += Math.sin(2 * Math.PI * phase) * Math.exp(-t * 8.5) * 0.95;
    }
  };

  const addHat = (start) => {
    const n = Math.floor(0.05 * sr);
    const s0 = Math.floor(start * sr);
    let prev = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const r = noise();
      drums[(s0 + i) % len] += (r - prev) * Math.exp(-t * 90) * 0.2;
      prev = r;
    }
  };

  const addSnare = (start) => {
    const n = Math.floor(0.2 * sr);
    const s0 = Math.floor(start * sr);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const body = Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 28) * 0.35;
      drums[(s0 + i) % len] += noise() * Math.exp(-t * 20) * 0.32 + body;
    }
  };

  const lowpass = (arr, a) => {
    let y = 0;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < arr.length; i++) {
        y += a * (arr[i] - y);
        arr[i] = y;
      }
    }
  };

  const stepDur = beat / 4;

  for (let b = 0; b < bars; b++) {
    const chord = cfg.chords[Math.floor(b / 2) % cfg.chords.length];
    const rootFreq = cfg.root * Math.pow(2, chord[0] / 12);

    for (let step = 0; step < 16; step++) {
      const time = (b * 16 + step) * stepDur;

      if (step % cfg.bassEvery === 0) {
        addNote(bass, time, stepDur * cfg.bassEvery * 0.92, rootFreq, "sine", 0.62, 0.01, 2.2);
      }
      if (cfg.kick && step % 4 === 0) addKick(time);
      if (cfg.hat && step % 4 === 2) addHat(time);
      if (cfg.snare && (step === 4 || step === 12)) addSnare(time);

      const arpStep = 4 / cfg.arpRate;
      if (step % arpStep === 0) {
        const tones = [chord[0], chord[1], chord[2], chord[0] + 12];
        const tone = tones[(step / arpStep + b) % tones.length];
        addNote(arp, time, stepDur * arpStep * 0.9, cfg.root * 4 * Math.pow(2, tone / 12), cfg.arp, 0.2, 0.004, 6);
      }

      if (step === 0 && b % 2 === 0) {
        chord.forEach((tone) => {
          addNote(pad, time, beat * 8, cfg.root * 4 * Math.pow(2, tone / 12), cfg.pad, 0.07, 0.5, 0.12);
        });
      }
    }
  }

  lowpass(arp, 0.3);
  lowpass(pad, 0.2);

  const mix = new Float32Array(len);
  let peak = 0;
  for (let i = 0; i < len; i++) {
    mix[i] = Math.tanh((drums[i] + bass[i] + arp[i] + pad[i]) * 1.15);
    peak = Math.max(peak, Math.abs(mix[i]));
  }
  const scale = peak > 0 ? 0.88 / peak : 1;
  for (let i = 0; i < len; i++) mix[i] *= scale;
  return mix;
}

function buildWavUrl(loop, seconds) {
  const total = Math.floor(seconds * SAMPLE_RATE);
  const bytes = 44 + total * 2;
  const view = new DataView(new ArrayBuffer(bytes));
  const writeText = (offset, text) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };

  writeText(0, "RIFF");
  view.setUint32(4, bytes - 8, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, total * 2, true);

  const fade = Math.min(total, SAMPLE_RATE * 3);
  for (let i = 0; i < total; i++) {
    let v = loop[i % loop.length];
    const remaining = total - i;
    if (remaining < fade) v *= remaining / fade;
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true);
  }
  return URL.createObjectURL(new Blob([view], { type: "audio/wav" }));
}

async function prepareSynthTrack(track) {
  await wait(30);
  const loop = synthesizeLoop(track.synth);
  await wait(0);
  track.url = buildWavUrl(loop, track.duration);
}

function ensureAudioGraph() {
  if (audioCtx) {
    if (audioCtx.state === "suspended") audioCtx.resume();
    return;
  }
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) {
    setNotice("Your browser doesn’t support the Web Audio API.");
    return;
  }
  audioCtx = new Ctor();
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.78;
  freqData = new Uint8Array(analyser.frequencyBinCount);

  const silent = audioCtx.createGain();
  silent.gain.value = 0;
  analyser.connect(silent);
  silent.connect(audioCtx.destination);

  mediaSource = audioCtx.createMediaElementSource(audio);
  mediaSource.connect(analyser);
  mediaSource.connect(audioCtx.destination);
}

function currentTrack() {
  return tracks[state.index];
}

function renderQueue() {
  el.queue.innerHTML = "";
  tracks.forEach((track, i) => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "track" + (i === state.index ? " is-active" : "");
    btn.dataset.index = i;

    const thumb = document.createElement("span");
    thumb.className = "track__thumb";
    thumb.style.background = `linear-gradient(135deg, ${track.colors[0]}, ${track.colors[1]})`;

    const text = document.createElement("span");
    text.className = "track__text";
    const title = document.createElement("span");
    title.className = "track__title";
    title.textContent = track.title;
    const artist = document.createElement("span");
    artist.className = "track__artist";
    artist.textContent = track.artist;
    text.append(title, artist);

    const time = document.createElement("span");
    time.className = "track__time";
    time.textContent = formatTime(track.duration);

    btn.append(thumb, text, time);
    li.append(btn);
    el.queue.append(li);
  });
}

function updateMeta() {
  const track = currentTrack();
  el.title.textContent = track.title;
  el.sub.textContent = track.genre ? `${track.artist} · ${track.genre}` : track.artist;
  el.timeTotal.textContent = formatTime(track.duration);
}

function updateProgress() {
  const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : currentTrack().duration;
  const now = audio.currentTime || 0;
  el.seek.max = duration;
  if (!state.seeking) el.seek.value = now;
  el.fill.style.setProperty("--p", duration ? Math.min(1, Number(el.seek.value) / duration) : 0);
  el.timeNow.textContent = formatTime(Number(el.seek.value));
  el.timeTotal.textContent = formatTime(duration);
}

function setPlayingUI(playing) {
  el.app.classList.toggle("is-playing", playing);
  el.play.setAttribute("aria-label", playing ? "Pause" : "Play");
}

async function selectTrack(index, autoplay) {
  const token = ++state.loadToken;
  audio.pause();
  state.index = index;
  const track = currentTrack();
  renderQueue();
  updateMeta();

  if (!track.url) {
    el.play.disabled = true;
    el.sub.textContent = "Preparing track…";
    await prepareSynthTrack(track);
    if (token !== state.loadToken) return;
    el.play.disabled = false;
    updateMeta();
  }

  audio.src = track.url;
  audio.load();
  el.seek.value = 0;
  updateProgress();
  if (autoplay) play();
}

async function play() {
  ensureAudioGraph();
  try {
    await audio.play();
  } catch (err) {
    setNotice("Couldn’t start playback. Press play again.");
  }
}

function togglePlay() {
  if (audio.paused) play();
  else audio.pause();
}

function nextTrack() {
  selectTrack((state.index + 1) % tracks.length, true);
}

function prevTrack() {
  if (audio.currentTime > 3) {
    audio.currentTime = 0;
    return;
  }
  selectTrack((state.index - 1 + tracks.length) % tracks.length, true);
}

function addFiles(fileList) {
  const files = Array.from(fileList).filter(
    (f) => f.type.startsWith("audio/") || /\.(mp3|wav|ogg|oga|m4a|aac|flac|opus|webm)$/i.test(f.name)
  );
  if (!files.length) {
    setNotice("That doesn’t look like an audio file. Try mp3, wav, ogg, m4a or flac.");
    return;
  }

  const firstNew = tracks.length;
  files.forEach((file, i) => {
    const track = {
      title: file.name.replace(/\.[^.]+$/, ""),
      artist: "Your upload",
      genre: "",
      duration: 0,
      colors: UPLOAD_COLORS[(firstNew + i) % UPLOAD_COLORS.length],
      kind: "file",
      url: URL.createObjectURL(file),
    };
    tracks.push(track);

    const probe = new Audio();
    probe.preload = "metadata";
    probe.src = track.url;
    probe.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(probe.duration)) {
        track.duration = probe.duration;
        renderQueue();
        if (tracks[state.index] === track) updateProgress();
      }
    });
    probe.addEventListener("error", () => setNotice(`Couldn’t read “${file.name}”.`));
  });

  setNotice("");
  selectTrack(firstNew, true);
}

audio.addEventListener("play", () => setPlayingUI(true));
audio.addEventListener("pause", () => setPlayingUI(false));
audio.addEventListener("timeupdate", updateProgress);
audio.addEventListener("loadedmetadata", updateProgress);
audio.addEventListener("ended", nextTrack);
audio.addEventListener("error", () => {
  if (audio.getAttribute("src")) setNotice("This track couldn’t be played.");
});

el.seek.addEventListener("pointerdown", () => { state.seeking = true; });
el.seek.addEventListener("pointerup", () => { state.seeking = false; });
el.seek.addEventListener("input", () => {
  audio.currentTime = Number(el.seek.value);
  updateProgress();
});

el.play.addEventListener("click", togglePlay);
el.next.addEventListener("click", nextTrack);
el.prev.addEventListener("click", prevTrack);

el.queue.addEventListener("click", (e) => {
  const btn = e.target.closest(".track");
  if (btn) selectTrack(Number(btn.dataset.index), true);
});

el.dropzone.addEventListener("click", () => el.fileInput.click());
el.dropzone.addEventListener("keydown", (e) => {
  if (e.target === el.dropzone && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    el.fileInput.click();
  }
});
el.fileInput.addEventListener("change", () => {
  if (el.fileInput.files.length) addFiles(el.fileInput.files);
  el.fileInput.value = "";
});

["dragenter", "dragover"].forEach((type) =>
  el.dropzone.addEventListener(type, (e) => {
    e.preventDefault();
    el.dropzone.classList.add("is-dragover");
  })
);
["dragleave", "drop"].forEach((type) =>
  el.dropzone.addEventListener(type, (e) => {
    e.preventDefault();
    el.dropzone.classList.remove("is-dragover");
  })
);
el.dropzone.addEventListener("drop", (e) => addFiles(e.dataTransfer.files));

["dragover", "drop"].forEach((type) =>
  window.addEventListener(type, (e) => {
    if (!e.target.closest || !e.target.closest("#dropzone")) e.preventDefault();
  })
);

el.modes.forEach((btn) => {
  btn.addEventListener("click", () => {
    state.vizMode = btn.dataset.mode;
    el.modes.forEach((b) => {
      const active = b === btn;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", String(active));
    });
  });
});

document.addEventListener("keydown", (e) => {
  const tag = e.target.tagName;
  if (tag === "INPUT" || tag === "BUTTON" || e.target === el.dropzone) return;
  if (e.key === " ") {
    e.preventDefault();
    togglePlay();
  } else if (e.key === "ArrowRight") {
    audio.currentTime = Math.min(audio.duration || Infinity, audio.currentTime + 5);
  } else if (e.key === "ArrowLeft") {
    audio.currentTime = Math.max(0, audio.currentTime - 5);
  }
});

const ctx = el.canvas.getContext("2d");
let size = 480;
let dpr = 1;

function resizeCanvas() {
  const width = el.visual.getBoundingClientRect().width || 480;
  size = Math.round(width);
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  el.canvas.width = Math.round(size * dpr);
  el.canvas.height = Math.round(size * dpr);
  el.canvas.style.width = size + "px";
  el.canvas.style.height = size + "px";
}

if (window.ResizeObserver) new ResizeObserver(resizeCanvas).observe(el.visual);
window.addEventListener("resize", resizeCanvas);

const RADIAL_BARS = 72;
const MIRROR_BARS = 49;
const levels = new Float32Array(RADIAL_BARS + 1);
const mirrorLevels = new Float32Array(MIRROR_BARS);
const energy = { bass: 0, all: 0 };

function binLevel(position) {
  const bin = Math.floor(2 + Math.pow(position, 1.5) * 88);
  const raw = Math.max(freqData[bin] || 0, freqData[bin + 1] || 0) / 255;
  return Math.min(1, Math.pow(raw, 1.5) * 1.05);
}

function smooth(current, target) {
  return current + (target - current) * (target > current ? 0.45 : 0.14);
}

function readSpectrum(time) {
  if (analyser) analyser.getByteFrequencyData(freqData);
  else freqData.fill(0);

  const idle = !(analyser && !audio.paused);

  for (let i = 0; i < RADIAL_BARS; i++) {
    const m = i <= RADIAL_BARS / 2 ? i : RADIAL_BARS - i;
    let target = binLevel(m / (RADIAL_BARS / 2));
    if (idle) target = 0.05 + 0.04 * Math.sin(time * 1.6 + i * 0.35);
    levels[i] = smooth(levels[i], target);
  }

  for (let i = 0; i < MIRROR_BARS; i++) {
    const m = Math.abs(i - (MIRROR_BARS - 1) / 2) / ((MIRROR_BARS - 1) / 2);
    let target = binLevel(m);
    if (idle) target = 0.05 + 0.04 * Math.sin(time * 1.6 + i * 0.4);
    mirrorLevels[i] = smooth(mirrorLevels[i], target);
  }

  let bass = 0;
  let all = 0;
  for (let i = 1; i <= 6; i++) bass += freqData[i] / 255;
  for (let i = 1; i < 90; i++) all += freqData[i] / 255;
  energy.bass = smooth(energy.bass, bass / 6);
  energy.all = smooth(energy.all, all / 89);
}

function drawRadial(time) {
  const c = size / 2;
  const discR = size * 0.205 * (1 + energy.bass * 0.05);
  const inner = size * 0.245;
  const lineW = Math.max(3, size * 0.0125);
  const minLen = size * 0.012;
  const maxLen = size * 0.5 - inner - minLen - lineW;

  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, "#ff3fb0");
  grad.addColorStop(0.28, "#a24dff");
  grad.addColorStop(0.5, "#4f6bff");
  grad.addColorStop(0.75, "#3aa7ff");
  grad.addColorStop(1, "#2fe8e4");

  ctx.strokeStyle = grad;
  ctx.lineWidth = lineW;
  ctx.lineCap = "round";
  ctx.beginPath();
  for (let i = 0; i < RADIAL_BARS; i++) {
    const angle = (i / RADIAL_BARS) * Math.PI * 2 - Math.PI / 2;
    const len = minLen + levels[i] * maxLen;
    ctx.moveTo(c + Math.cos(angle) * inner, c + Math.sin(angle) * inner);
    ctx.lineTo(c + Math.cos(angle) * (inner + len), c + Math.sin(angle) * (inner + len));
  }
  ctx.stroke();

  const disc = ctx.createLinearGradient(c - discR, c - discR, c + discR, c + discR);
  disc.addColorStop(0, "#e5449f");
  disc.addColorStop(0.5, "#8759f4");
  disc.addColorStop(1, "#3fb0ff");
  ctx.save();
  ctx.shadowColor = "rgba(124, 92, 255, 0.5)";
  ctx.shadowBlur = size * 0.09;
  ctx.fillStyle = disc;
  ctx.beginPath();
  ctx.arc(c, c, discR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawMirror() {
  const margin = size * 0.04;
  const span = size - margin * 2;
  const gap = span / MIRROR_BARS;
  const c = size / 2;
  const maxH = size * 0.43;

  const grad = ctx.createLinearGradient(margin, 0, size - margin, 0);
  grad.addColorStop(0, "#19e3ff");
  grad.addColorStop(0.22, "#4f6bff");
  grad.addColorStop(0.38, "#8759f4");
  grad.addColorStop(0.5, "#ff3d81");
  grad.addColorStop(0.62, "#8759f4");
  grad.addColorStop(0.78, "#4f6bff");
  grad.addColorStop(1, "#19e3ff");

  ctx.strokeStyle = grad;
  ctx.lineWidth = Math.max(3, gap * 0.55);
  ctx.lineCap = "round";
  ctx.beginPath();
  for (let i = 0; i < MIRROR_BARS; i++) {
    const x = margin + gap * (i + 0.5);
    const h = size * 0.012 + mirrorLevels[i] * maxH;
    ctx.moveTo(x, c - h);
    ctx.lineTo(x, c + h);
  }
  ctx.stroke();
}

const particles = [];
const PARTICLE_COLORS = ["#ff3d81", "#a24dff", "#4f6bff", "#3aa7ff", "#19e3ff"];

function drawParticles() {
  const c = size / 2;
  const spawn = Math.floor(energy.all * 9 + energy.bass * 7);
  for (let i = 0; i < spawn && particles.length < 420; i++) {
    const angle = Math.random() * Math.PI * 2;
    particles.push({
      angle,
      r: size * 0.12,
      speed: size * (0.0016 + Math.random() * 0.004) * (0.6 + energy.bass * 2.4),
      life: 1,
      radius: size * (0.003 + Math.random() * 0.005) * (1 + energy.bass * 0.8),
      color: PARTICLE_COLORS[Math.floor(Math.random() * PARTICLE_COLORS.length)],
    });
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.r += p.speed;
    p.life -= 0.011;
    if (p.life <= 0 || p.r > size * 0.5) {
      particles.splice(i, 1);
      continue;
    }
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(c + Math.cos(p.angle) * p.r, c + Math.sin(p.angle) * p.r, p.radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const orbR = size * 0.1 * (1 + energy.bass * 0.35);
  const orb = ctx.createRadialGradient(c, c, 0, c, c, orbR);
  orb.addColorStop(0, "#ffffff");
  orb.addColorStop(0.35, "#a24dff");
  orb.addColorStop(1, "rgba(124, 92, 255, 0)");
  ctx.fillStyle = orb;
  ctx.beginPath();
  ctx.arc(c, c, orbR, 0, Math.PI * 2);
  ctx.fill();
}

function frame(now) {
  requestAnimationFrame(frame);
  const time = now / 1000;
  readSpectrum(time);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);
  if (state.vizMode === "radial") drawRadial(time);
  else if (state.vizMode === "mirror") drawMirror();
  else drawParticles();
}

resizeCanvas();
renderQueue();
updateMeta();
selectTrack(0, false);
requestAnimationFrame(frame);