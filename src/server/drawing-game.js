// Pure drawing-game state machine; transport and lobby integration are separate.
export const DRAWING_MODES = ["copyFrame", "telephone", "drawGuess"];
export function drawingSettings(input = {}) {
  const mode = input.mode ?? "drawGuess";
  const rounds = input.drawingRounds ?? 3;
  const seconds = input.drawingTime ?? 60;
  if (!DRAWING_MODES.includes(mode)) throw new Error("Invalid drawing mode");
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 10) throw new Error("Choose 1–10 drawing rounds");
  if (!Number.isInteger(seconds) || seconds < 15 || seconds > 300) throw new Error("Choose 15–300 seconds");
  return {mode, rounds, seconds, decreasingTime: input.decreasingTime === true};
}
export function createDrawingGame(ids, frames, input, now) {
  const settings = drawingSettings(input);
  if (!Array.isArray(ids) || ids.length < 2 || new Set(ids).size !== ids.length || frames.length !== ids.length) throw new Error("Invalid players or frames");
  return {settings, ids:[...ids], step:0, phase:"work", deadline:now+settings.seconds*1000,
    chains:frames.map((frame,i)=>({origin:i, frame, history:[]})), submissions:{}};
}
function kind(game) {
  if(game.settings.mode==="drawGuess" && game.step===game.settings.rounds) return "guess";
  if(game.settings.mode==="telephone" && game.step%2===1) return "describe";
  return "draw";
}
function assigned(game, index) {
  return game.chains[(index-game.step%game.ids.length+game.ids.length)%game.ids.length];
}
export function drawingTask(game, id) {
  const index=game.ids.indexOf(id);
  if(index<0 || game.phase!=="work") return null;
  const chain=assigned(game,index), previous=chain.history.at(-1);
  return {step:game.step, kind:kind(game), deadline:game.deadline, submitted:Object.hasOwn(game.submissions,id),
    source:previous ? {kind:previous.kind,value:previous.value} : {kind:"frame",value:chain.frame.token}};
}
// Drawing values must be opaque, server-validated storage references, not image bytes.
export function submitDrawing(game,id,step,value,now) {
  if(game.phase!=="work" || step!==game.step || now>=game.deadline || !game.ids.includes(id) || Object.hasOwn(game.submissions,id)) throw new Error("Submission unavailable");
  const type=kind(game);
  if(typeof value!=="string" || !value.trim() || value.length>(type==="describe"?500:200)) throw new Error("Invalid submission");
  game.submissions[id]=value;
}
export function advanceDrawing(game,now) {
  if(game.phase!=="work" || (now<game.deadline && !game.ids.every(id=>Object.hasOwn(game.submissions,id)))) return false;
  const type=kind(game);
  game.ids.forEach((id,index)=>{
    const chain=assigned(game,index);
    const value=game.submissions[id]??null;
    chain.history.push({kind:type,author:id,value,...(type==="guess"?{correct:value!==null&&value===chain.frame.episode}:{})});
  });
  game.step++;
  const total=game.settings.rounds+(game.settings.mode==="drawGuess"?1:0);
  game.submissions={};
  if(game.step>=total){game.phase="review";return true;}
  const seconds=game.settings.decreasingTime?Math.max(10,Math.round(game.settings.seconds*0.8**game.step)):game.settings.seconds;
  game.deadline=now+seconds*1000;
  return true;
}
export function drawingResults(game) {
  if(game.phase!=="review") return null;
  return game.chains.map(chain=>({frame:chain.frame,history:chain.history}));
}
