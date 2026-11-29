export const DRAWING_MODES = ["copyFrame", "telephone", "drawGuess"];

export function drawingSettings(input = {}) {
  const mode = input.mode ?? "drawGuess";
  const rounds = input.drawingRounds ?? 3;
  const seconds = input.drawingTime ?? 60;
  if (!DRAWING_MODES.includes(mode)) throw new Error("Invalid drawing mode");
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 10) throw new Error("Choose 1–10 drawing rounds");
  if (!Number.isInteger(seconds) || seconds < 15 || seconds > 300) throw new Error("Choose 15–300 seconds");
  return {mode, rounds, seconds, decreasingTime: mode === "copyFrame" && input.decreasingTime === true};
}

export function createDrawingGame(ids, frames, input, now) {
  const settings = drawingSettings(input);
  if (ids.length < 2 || new Set(ids).size !== ids.length || frames.length !== ids.length) {
    throw new Error("Invalid players or frames");
  }
  return {
    settings, ids: [...ids], step: 0, phase: "work", deadline: now + settings.seconds * 1000,
    chains: frames.map(frame => ({frame, history: []})), submissions: {}, drafts: {}
  };
}

function kind(game) {
  if (game.settings.mode === "drawGuess" && game.step === game.settings.rounds) return "guess";
  if (game.settings.mode === "telephone" && game.step % 2 === 1) return "describe";
  return "draw";
}

function assigned(game, index) {
  const count = game.ids.length;
  let offset = game.step % count;
  if (kind(game) === "guess" && offset === 0) {
    // Avoid the original viewer. With three or more seats, this also avoids the last artist.
    offset = 1;
  }
  return game.chains[(index - offset + count) % count];
}

export function drawingTask(game, id) {
  const index = game.ids.indexOf(id);
  if (index < 0 || game.phase !== "work") return null;
  const chain = assigned(game, index), previous = chain.history.at(-1);
  const draft = game.drafts?.[id] ?? null;
  return {
    step: game.step, kind: kind(game), deadline: game.deadline,
    submitted: Object.hasOwn(game.submissions, id), draft,
    source: previous ? {kind: previous.kind, value: previous.value} : {kind: "frame", value: chain.frame.token}
  };
}

// Drawing values are references created by the server, while descriptions and guesses are strings.
export function submitDrawing(game, id, step, value, now, draft = false) {
  const task = drawingTask(game, id);
  if (!task || step !== task.step || now >= task.deadline || task.submitted) throw new Error("Submission unavailable");
  const limit = task.kind === "describe" ? 500 : 200;
  if (typeof value !== "string" || (!draft && !value.trim()) || value.length > limit) throw new Error("Invalid submission");
  (game.drafts ??= {})[id] = value;
  if (!draft) game.submissions[id] = value;
}

export function advanceDrawing(game, now, active = game.ids) {
  if (game.phase !== "work" || (now < game.deadline && !active.every(id => Object.hasOwn(game.submissions, id)))) return false;
  const type = kind(game);
  game.ids.forEach((id, index) => {
    const chain = assigned(game, index);
    const value = (game.submissions[id] ?? game.drafts?.[id]) || null;
    chain.history.push({kind: type, author: id, value, ...(type === "guess" ? {correct: value === chain.frame.episode} : {})});
  });
  game.step++;
  game.submissions = {};
  game.drafts = {};
  const total = game.settings.rounds + (game.settings.mode === "drawGuess" ? 1 : 0);
  if (game.step >= total) {
    game.phase = "review";
  } else {
    const {seconds, decreasingTime} = game.settings;
    const duration = decreasingTime ? Math.max(10, Math.round(seconds * 0.8 ** game.step)) : seconds;
    game.deadline = now + duration * 1000;
  }
  return true;
}

export function drawingResults(game) {
  if (game.phase !== "review") return null;
  return game.chains.map(chain => ({frame: chain.frame, history: chain.history}));
}
