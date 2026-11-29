(() => {
  "use strict";
  const files = {
    up: "assets/sounds/meowmeowbeenz_up.mp3",
    down: "assets/sounds/meowmeowbeenz_down.mp3"
  };
  let enabled = true, correctAnswers = false, wrongAnswers = false;
  let volume = 0.5;
  let context = null, gain = null, source = null, generation = 0;
  const buffers = new Map(), finishedSessions = new Set();

  function stop() {
    ++generation;
    if (source) {
      try { source.stop(); } catch (_) {}
      source = null;
    }
  }
  async function load(kind) {
    if (!buffers.has(kind)) {
      const pending = fetch(files[kind])
        .then(response => {
          if (!response.ok) throw new Error("Sound unavailable");
          return response.arrayBuffer();
        })
        .then(bytes => context.decodeAudioData(bytes))
        .catch(error => { buffers.delete(kind); throw error; });
      buffers.set(kind, pending);
    }
    return buffers.get(kind);
  }
  function unlock(event) {
    if (!enabled || (event.type === "keydown" && event.repeat)) return;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      if (!context) {
        context = new AudioContext();
        gain = context.createGain();
        gain.gain.value = volume;
        gain.connect(context.destination);
      }
      // Resume inside a gesture, before the game/leaderboard request resolves.
      context.resume().catch(() => {});
      for (const kind of Object.keys(files)) load(kind).catch(() => {});
    } catch (_) { /* Audio support must never prevent playing the game. */ }
  }
  async function play(kind) {
    if (!enabled || !context || context.state !== "running") return;
    stop();
    const version = generation;
    try {
      const buffer = await load(kind);
      if (!enabled || version !== generation || context.state !== "running") return;
      source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(gain);
      source.start();
    } catch (_) { /* A missing/blocked sound must not affect the result. */ }
  }
  document.addEventListener("pointerdown", unlock, {capture:true});
  document.addEventListener("keydown", unlock, {capture:true});
  window.COMMUNITY_SOUNDS = {
    configure(options) {
      enabled = options.enabled;
      correctAnswers = options.correctAnswers;
      wrongAnswers = options.wrongAnswers;
      if (Number.isFinite(options.volume)) volume = Math.max(0, Math.min(1, options.volume));
      if (gain) gain.gain.value = volume;
      if (!enabled) stop();
    },
    answer(correct, {finalRankedAnswer = false} = {}) {
      // The final Top 3 result takes priority over the last individual guess.
      if (finalRankedAnswer) return;
      if (correct ? correctAnswers : wrongAnswers) play(correct ? "up" : "down");
    },
    finish(qualifies, session) {
      if (!session || finishedSessions.has(session)) return;
      const key = "community-guesser-result-sound-v1:" + session;
      finishedSessions.add(session);
      try {
        if (localStorage.getItem(key) === "yes") return;
        localStorage.setItem(key, "yes");
      } catch (_) {}
      play(qualifies ? "up" : "down");
    },
    stop
  };
})();
