import {EPISODES, berlinDate, secureRandomInt, json, configFrom, eligible, chooseFrames, shuffled,
  makeOrderingRound, correctOrdering, timelineSolution} from "./engine.js";
import {randomNickname, MAX_NICKNAME_LENGTH, normalizeNickname} from "./nicknames.js";
import {MemeError,beginMemeRound,tickMeme,memeAction,publicMeme,allowedMemeFrame} from "./meme-battle.js";

import {DRAWING_MODES,createDrawingGame,advanceDrawing,drawingTask,drawingResults,submitDrawing} from "./drawing-game.js";
import {DRAWING_TTL, validDrawing, setupDrawingStorage, writeDrawing, drawingMatchStorage, cleanupDrawings} from "./drawing-storage.js";

import {startClock,clockPlayer,clockFrameIndex,clockCanWatch,startClockTurn,completeClockTurn,
  clockWinnerReachedLowTime,expireClock,publicClock} from "./on-the-clock.js";
import {prepareSpeedResult} from "./speed-ratings.js";
import {isPublicProfileId} from "./accounts.js";
import {deletionStatus, visibleAccount} from "./deletion-state.js";
import {recordProfileAttempts, setupProfileStats} from "./profile-stats.js";
import {INSPECTOR, INSPECTOR_ROUNDS, isTimelineBadgeFormat, LEONARD_LIKES_THIS, prepareCorrectModeGuess,
  recordLobbyBadges, SECOND_CHANGCE, setupProfileBadges} from "./profile-badges.js";

const isDrawing=s=>DRAWING_MODES.includes(s.mode);
const isClock=s=>s.mode==="onTheClock";
const isRankedSpeed=s=>s.mode==="speed"&&s.settings?.ranked===true;
const rankedActive=s=>s.players.filter(p=>s.rankedPlayers.includes(p.id)&&!p.left&&!p.rankedForfeit);

const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const validCode=code=>typeof code==="string"&&/^[A-HJ-NP-Z2-9]{6}$/.test(code);
const validToken=token=>typeof token==="string"&&/^[a-f0-9-]{36}$/i.test(token);
const modes=new Set(["speed","timeAttack","survival","onTheClock","memeBattle",...DRAWING_MODES]),episodes=new Set(EPISODES);
const EXPIRES=2*60*60*1000,HEARTBEAT=15000,OFFLINE=60000;
export const PREFETCH_COUNT=5;
const SPEED_REVEAL_MS=500;
const SURVIVAL_REVEAL_MS=3000;
const sharedRound=s=>s.mode==="speed"||s.mode==="survival";
const guessModes=new Set(["speed","timeAttack","survival","onTheClock"]);
const handicapPresets=new Set(["normal","hard","four"]);
const handicapFor=(s,p)=>s.settings?.handicap?.find(entry=>entry.playerId===p.id)?.preset;
const handicapMatches=(entries,players)=>players.length===2&&players.every(p=>entries.some(entry=>entry.playerId===p.id));
const guessConfig=s=>isClock(s)?clockGuess(s.settings?.guess):s.settings?.guess;
const finiteSequence=s=>guessConfig(s)?.features.once;
const survivors=s=>s.players.filter(p=>!p.left&&p.lives>0);
class GameError extends Error {
  constructor(message,status=400){super(message);this.status=status;}
}
function requireThat(condition,message,status=400){if(!condition)throw new GameError(message,status);}
function clockGuess(config){
  if(!config)return;
  const {format,...guess}=config;
  return {...guess,features:{...config.features,three:false,reveal:false,once:false,hideSolved:false}};
}
function settingsFrom(input={},mode,players=[]){
  requireThat(input&&typeof input==="object"&&!Array.isArray(input),"Invalid game settings.");
  if(mode==="speed"&&input.ranked===true)
    return {...settingsFrom({},mode),ranked:true};
  const settings={winCondition:input.winCondition??"rounds",targetScore:input.targetScore??10,
    rounds:input.rounds??10,duration:input.duration??90,
    survivalLives:input.survivalLives??3,survivalTime:input.survivalTime??15,memeRounds:input.memeRounds??3,
    captionTime:input.captionTime??90,memeFrames:input.memeFrames??1,sameMemeFrames:input.sameMemeFrames??false,
    memeReroll:input.memeReroll??false,memeRerollLimit:input.memeRerollLimit??3,drawingRounds:input.drawingRounds??3,drawingTime:input.drawingTime??60,decreasingTime:input.decreasingTime===true};
  requireThat(["points","rounds"].includes(settings.winCondition),"Choose a points goal or a round limit.");
  requireThat(Number.isInteger(settings.targetScore)&&settings.targetScore>=1&&settings.targetScore<=100,"Choose a points goal between 1 and 100.");
  requireThat(Number.isInteger(settings.rounds)&&settings.rounds>=1&&settings.rounds<=100,"Choose between 1 and 100 rounds.");
  requireThat(Number.isInteger(settings.duration)&&settings.duration>=15&&settings.duration<=600,"Choose a duration between 15 and 600 seconds.");
  requireThat(Number.isInteger(settings.memeRounds)&&settings.memeRounds>=1&&settings.memeRounds<=10,"Choose between 1 and 10 meme rounds.");
  requireThat(Number.isInteger(settings.captionTime)&&settings.captionTime>=30&&settings.captionTime<=300,"Choose between 30 and 300 seconds to create a meme.");
  requireThat(typeof settings.sameMemeFrames==="boolean","Choose shared or different frames.");
  requireThat(typeof settings.memeReroll==="boolean","Choose whether rerolls are enabled.");
  requireThat(Number.isInteger(settings.memeRerollLimit)&&settings.memeRerollLimit>=1&&settings.memeRerollLimit<=10,"Choose 1–10 rerolls per round.");
  requireThat([1,4].includes(settings.memeFrames),"Choose one frame or a four-frame comic.");
  requireThat(Number.isInteger(settings.drawingRounds)&&settings.drawingRounds>=1&&settings.drawingRounds<=10,"Choose 1–10 drawing rounds.");
  requireThat(Number.isInteger(settings.drawingTime)&&settings.drawingTime>=15&&settings.drawingTime<=300,"Choose 15–300 seconds.");
  requireThat(Number.isInteger(settings.survivalLives)&&settings.survivalLives>=1&&settings.survivalLives<=10,"Choose 1–10 lives.");
  requireThat(Number.isInteger(settings.survivalTime)&&settings.survivalTime>=5&&settings.survivalTime<=120,"Choose 5–120 seconds per round.");
  const seconds=(value,min,max,label)=>{
    requireThat(Number.isInteger(value)&&value>=min&&value<=max,
      `Choose ${label} between ${min} and ${max} seconds.`);
    return value;
  };
  if(mode==="speed"||mode==="onTheClock")settings.wrongGuessLock=seconds(input.wrongGuessLock??3,0,30,"a wrong-guess lock");
  if(mode==="onTheClock"){
    settings.clockTime=seconds(input.clockTime??60,15,600,"a starting time");
    settings.clockStartBonus=seconds(input.clockStartBonus??3,0,60,"a first-player bonus");
    settings.clockWrongBonus=seconds(input.clockWrongBonus??0,0,30,"an opponent time bonus");
    const sameFrame=input.clockSameFrame??false,watch=input.clockWatch??false;
    requireThat(typeof sameFrame==="boolean"&&typeof watch==="boolean","Choose how frames are shared.");
    settings.clockSameFrame=sameFrame;
    settings.clockWatch=!sameFrame&&watch;
  }
  if(guessModes.has(mode)&&input.guess){
    try {
      const config=configFrom({...input.guess,challenge:"custom"});
      settings.guess=mode==="onTheClock"?clockGuess(config):config;
    } catch(error) {
      throw new GameError(error.message);
    }
  }
  if(input.handicap!=null){
    requireThat(guessModes.has(mode)&&!settings.guess?.format,"Handicap Mode is only available for episode guessing.");
    requireThat(Array.isArray(input.handicap)&&input.handicap.length===2&&
      input.handicap.every(entry=>entry&&handicapPresets.has(entry.preset))&&handicapMatches(input.handicap,players),
      "Choose Handicap Mode settings for the two connected players.");
    settings.handicap=input.handicap.map(({playerId,preset})=>({playerId,preset}));
  }
  return settings;
}
const settingsFor=s=>({...settingsFrom({},s.mode),...s.settings,
  ...(isClock(s)&&guessConfig(s)?{guess:guessConfig(s)}:{})});
function speedFinished(s){
  const settings=settingsFor(s);
  if(finiteSequence(s)&&s.index>=s.sequence.length)return true;
  return settings.winCondition==="rounds"?s.index>=settings.rounds:s.players.some(p=>p.score>=settings.targetScore);
}
function ensureBuffer(s){
  if(finiteSequence(s))return;
  const index=isClock(s)?clockFrameIndex(s):sharedRound(s)?s.index:Math.max(0,...s.players.map(p=>p.index));
  while(s.sequence.length<=index+PREFETCH_COUNT){
    const more=sequence(s);
    if(more.length>1&&more[0].episode&&more[0].episode===s.sequence.at(-1)?.episode)[more[0],more[1]]=[more[1],more[0]];
    s.sequence.push(...more);
  }
}
function nickname(value, existing=[]){
  if(value===undefined || (typeof value==="string" && !value.trim()))return randomNickname(existing);
  const name=normalizeNickname(value);
  requireThat(name,`Choose a nickname of 1–${MAX_NICKNAME_LENGTH} letters or numbers.`);
  return name;
}
const publicWaiting = "json_extract(state,'$.visibility')='public' AND json_extract(state,'$.phase')='waiting'";
const passwordEncoder = new TextEncoder();
const passwordHex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");

async function lobbyPasswordHash(password, salt){
  const key = await crypto.subtle.importKey("raw", passwordEncoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({name:"PBKDF2", hash:"SHA-256", salt, iterations:100000}, key, 256);
  return passwordHex(new Uint8Array(bits));
}

async function newLobbyPassword(password){
  requireThat(typeof password==="string" && password.length<=64 && (!password || password.trim()),
    "Enter a lobby password of up to 64 characters.");
  if(!password)return null;
  const salt=crypto.getRandomValues(new Uint8Array(16));
  return {salt:Array.from(salt),hash:await lobbyPasswordHash(password,salt)};
}

function lobbyVisibility(value){
  requireThat(value==="public" || value==="private","Choose public or private visibility.");
  return value;
}

async function checkLobbyPassword(password, stored){
  const message="Enter the correct lobby password.";
  requireThat(typeof password==="string" && password.length>0 && password.length<=64,message,403);
  const hash=await lobbyPasswordHash(password,new Uint8Array(stored.salt));
  let difference=0;
  for(let i=0;i<hash.length;i++)difference|=hash.charCodeAt(i)^stored.hash.charCodeAt(i);
  requireThat(difference===0,message,403);
}

async function listLobbies(db,at){
  await db.prepare(`CREATE INDEX IF NOT EXISTS cg_mp_rooms_public ON cg_mp_rooms(updated_at) WHERE ${publicWaiting}`).run();
  const {results}=await db.prepare(`SELECT code, json_extract(state,'$.mode') AS mode,
      (json_extract(state,'$.mode')='speed' AND json_extract(state,'$.settings.ranked')=1) AS ranked,
      json_extract(state,'$.passwordHash.hash') IS NOT NULL AS locked,
      (SELECT count(*) FROM json_each(state,'$.players')
        WHERE json_extract(value,'$.left')=0 AND json_extract(value,'$.lastSeen')>?) AS players
    FROM cg_mp_rooms
    WHERE ${publicWaiting} AND updated_at>? AND players BETWEEN 1 AND (CASE WHEN mode='onTheClock' THEN 1 ELSE 7 END)
    AND EXISTS (SELECT 1 FROM json_each(state,'$.players')
      WHERE json_extract(value,'$.left')=0 AND json_extract(value,'$.lastSeen')>?)
    ORDER BY updated_at DESC LIMIT 30`).bind(at-120000,at-OFFLINE,at-OFFLINE).all();
  return {rooms:results.map(({ranked,...room})=>({...room,locked:!!room.locked,...(ranked?{ranked:true}:{})})),serverTime:at};
}

export async function setupMultiplayer(db){
  await db.prepare("CREATE TABLE IF NOT EXISTS cg_mp_rooms (code TEXT PRIMARY KEY,state TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS cg_mp_rooms_updated ON cg_mp_rooms(updated_at)").run();
}
export async function loadRoom(db,code,at=Date.now()){
  if(!validCode(code))return null;
  const row=await db.prepare("SELECT code,state,version,updated_at FROM cg_mp_rooms WHERE code=?").bind(code).first();
  if(!row||at-row.updated_at>EXPIRES)return null;
  return {...row,state:JSON.parse(row.state)};
}
function player(name,at){return {id:crypto.randomUUID(),token:crypto.randomUUID(),name,score:0,index:0,cooldownUntil:0,lastSeen:at,left:false};}
function online(p,at){return !p.left&&at-p.lastSeen<OFFLINE;}
function sequence(s){
  const config=guessModes.has(s.mode)?guessConfig(s):undefined;
  const four=s.settings.handicap?s.settings.handicap.some(entry=>entry.preset==="four"):config?.features.four;
  if(config?.format){
    const sampler={config,cooldown:[]};
    return Array.from({length:PREFETCH_COUNT+1},()=>{
      const {episode,timeline}=makeOrderingRound(sampler);
      return {episode,frame:timeline[0].frame,token:timeline[0].token,timeline};
    });
  }
  const pool=config?eligible(config):EPISODES;
  return shuffled(pool).map(episode=>{
    const f=config?.features;
    const [frame,...additional]=chooseFrames(episode,f?.three,f?.endTags,f?.noEndTags);
    return {episode,frame,token:crypto.randomUUID(),
      ...(additional.length?{additional:additional.map(frame=>({episode,frame,token:crypto.randomUUID()}))}:{}),
      ...(four?{distractors:shuffled(pool.filter(id=>id!==episode)).slice(0,f?.hideSolved?pool.length:3),choicePosition:secureRandomInt(4)}:{})};
  });
}
function choicesFor(round,p){
  if(!round.distractors)return;
  const choices=round.distractors.filter(id=>!p.solved?.includes(id)).slice(0,3);
  choices.splice(round.choicePosition%(choices.length+1),0,round.episode);
  return choices;
}
function roundAnswer(s,index){
  const round=s.sequence[index];
  if(!round.timeline)return {answer:round.episode};
  const config=guessConfig(s);
  const solution=timelineSolution({config,current:round});
  const size=config.format==="endTagPairs"?2:config.format==="episodeGroups"?4:solution.length;
  const slots=solution.map(item=>String.fromCharCode(65+round.timeline.findIndex(frame=>frame.token===item.token)));
  const groups=[];
  for(let i=0;i<slots.length;i+=size)groups.push(slots.slice(i,i+size).join(" → "));
  return {answer:round.episode??null,order:groups.join("  /  ")};
}
function finish(s,at){
  s.phase="finished";s.finishedAt=at;
  if(s.mode==="survival"){
    s.winners=survivors(s).map(p=>p.id);
    return;
  }
  const players=isRankedSpeed(s)?rankedActive(s):s.players.filter(p=>!p.left);
  const best=players.length?Math.max(...players.map(p=>p.score)):0;
  s.winners=s.mode==="copyFrame"||s.mode==="telephone"?[]:players.filter(p=>p.score===best).map(p=>p.id);
}
function completeSpeedRound(s,winner){
  const {answer:episode,order}=roundAnswer(s,s.index);
  (s.speedHistory??=[]).push({number:s.index+1,episode,...(order?{order}:{}),winner:winner?.id??null,winnerName:winner?.name??null});
  for(const p of s.players)if(p!==winner)delete p.timelineStreak;
}
function completeSurvivalRound(s,at){
  const active=survivors(s);
  for(const p of active)if(!p.survivalCorrect){
    p.lives--;
    delete p.timelineStreak;
  }
  const tiebreak=active.length>1&&survivors(s).length===0;
  if(tiebreak)for(const p of active)p.lives=1;
  s.last={...roundAnswer(s,s.index),number:s.index+1,tiebreak};
  const {number,answer:episode,order}=s.last;
  (s.survivalHistory??=[]).push({number,episode,...(order?{order}:{}),tiebreak,
    correctPlayers:active.filter(p=>p.survivalCorrect).map(p=>p.name)});
  for(const p of active)delete p.survivalCorrect;
  if(survivors(s).length<=1){
    finish(s,at);
    return;
  }
  s.index++;
  if(finiteSequence(s)&&s.index>=s.sequence.length){
    finish(s,at);
    const remaining=survivors(s),best=Math.max(...remaining.map(p=>p.lives));
    s.winners=remaining.filter(p=>p.lives===best).map(p=>p.id);
    return;
  }
  s.nextAt=at+SURVIVAL_REVEAL_MS;
  s.roundEndsAt=s.nextAt+s.settings.survivalTime*1000;
  ensureBuffer(s);
}
function tick(s,at){
  let changed=false;
  const host=s.players.find(p=>p.id===s.host);
  if(!host||!online(host,at)){
    const next=s.players.find(p=>online(p,at));
    if(next&&next.id!==s.host){s.host=next.id;changed=true;}
  }
  if(s.phase!=="playing")return changed;
  if(isRankedSpeed(s)&&at>=s.startsAt){
    for(const member of rankedActive(s)){
      if(!online(member,at)){member.rankedForfeit=true;changed=true;}
    }
    const remaining=rankedActive(s).length;
    if(remaining<=1){
      s.rankedAborted=remaining===0;
      finish(s,at);return true;
    }
  }
  if(isClock(s))return expireClock(s,at)||changed;
  if(isDrawing(s)){
    const active=s.drawing.ids.filter(id=>s.players.some(p=>p.id===id&&!p.left));
    if(advanceDrawing(s.drawing,at,active)){
      if(s.drawing.phase==="review"){
        for(const chain of drawingResults(s.drawing))for(const entry of chain.history)if(entry.correct){const member=s.players.find(p=>p.id===entry.author);if(member)member.score++;}
        finish(s,at);
      }
      return true;
    }
    return changed;
  }
  if(s.mode==="survival"){
    const allSubmitted=at>=s.nextAt&&survivors(s).every(p=>p.survivalCorrect!==undefined);
    if(at<s.roundEndsAt&&!allSubmitted)return changed;
    completeSurvivalRound(s,at);
    return true;
  }
  if(at>=s.endsAt){finish(s,at);return true;}
  if(s.mode==="memeBattle")return tickMeme(s,at,finish)||changed;
  if(s.mode==="speed"&&at>=s.nextAt&&at>=s.roundEndsAt){
    completeSpeedRound(s,null);
    s.last={...roundAnswer(s,s.index),winner:null,until:at+SPEED_REVEAL_MS};
    s.index++;s.nextAt=at+SPEED_REVEAL_MS;s.roundEndsAt=s.nextAt+25000;
    for(const member of s.players)member.cooldownUntil=0;
    if(speedFinished(s))finish(s,at);else ensureBuffer(s);
    return true;
  }
  return changed;
}
function start(s,at){
  const ready=s.players.filter(p=>online(p,at));
  requireThat(ready.length>=2,"At least two connected players are needed.");
  if(isClock(s))requireThat(ready.length===2,"On the Clock requires exactly two players.",409);
  if(isRankedSpeed(s)){
    requireThat(ready.every(p=>p.accountId),"All ranked players need a verified account.",409);
    s.rankedPlayers=ready.map(p=>p.id);
  }
  const settings=settingsFor(s);
  if(settings.handicap&&!handicapMatches(settings.handicap,ready))delete settings.handicap;
  for(const p of s.players){
    p.left=!ready.includes(p);p.score=0;p.index=0;p.cooldownUntil=0;
    delete p.survivalCorrect;
    delete p.reveal;
    delete p.solved;
    delete p.timelineStreak;
    p.lives=s.mode==="survival"&&!p.left?settings.survivalLives:0;
  }
  s.settings=settings;s.speedHistory=[];s.survivalHistory=[];
  s.phase="playing";s.match=crypto.randomUUID();
  s.sequence=s.mode==="memeBattle"?[]:sequence(s);
  if(isDrawing(s)){
    s.sequence=s.sequence.slice(0,ready.length);s.startsAt=at;s.endsAt=at+3600000;s.winners=[];s.last=null;
    s.drawing=createDrawingGame(ready.map(p=>p.id),s.sequence,{...s.settings,mode:s.mode},at);return;
  }
  if(s.mode==="memeBattle"){
    s.startsAt=at+3000;s.endsAt=at+6*60*60*1000;s.winners=[];s.last=null;s.meme=null;s.memeResults=[];
    beginMemeRound(s,at);return;
  }
  const maxRounds=settings.winCondition==="rounds"?settings.rounds:settings.targetScore*ready.length;
  s.startsAt=at+3000;
  s.endsAt=s.mode==="survival"||isClock(s)?null:s.startsAt+(s.mode==="timeAttack"?settings.duration*1000:Math.max(600000,maxRounds*25500+1000));
  s.index=0;s.nextAt=s.startsAt;
  s.roundEndsAt=s.startsAt+(s.mode==="survival"?settings.survivalTime*1000:25000);
  s.winners=[];s.last=null;
  if(isClock(s))startClock(s,ready);
}
function current(s,p,at){
  if(s.mode==="memeBattle"||isDrawing(s))return null;
  if(s.phase!=="playing"||at<s.startsAt||(s.endsAt!==null&&at>=s.endsAt))return null;
  if(isRankedSpeed(s)&&p.rankedForfeit)return null;
  if(sharedRound(s)&&at<s.nextAt)return null;
  if(isClock(s))return clockPlayer(s.clock)===p.id?roundAt(s,clockFrameIndex(s),p):null;
  const index=sharedRound(s)?s.index:p.index;
  return roundAt(s,index,p);
}
function roundImage(s,index){
  const frame=s.sequence[index];
  return frame?{...imageLink(s,frame.token),number:index+1}:null;
}
function roundAt(s,index,p){
  const round=roundImage(s,index);
  if(!round)return null;
  const frame=s.sequence[index];
  if(frame.timeline)round.timeline=frame.timeline.map(item=>imageLink(s,item.token));
  if(frame.additional)round.images=[imageLink(s,frame.token),...frame.additional.map(item=>imageLink(s,item.token))];
  if(!p)return round;
  const preset=handicapFor(s,p);
  if(preset?preset==="four":frame.distractors)round.choices=choicesFor(frame,p);
  if(guessConfig(s)?.features.reveal)round.stage=p.reveal?.token===frame.token?p.reveal.stage:1;
  return round;
}
function imageLink(state, token, type = "frame") {
  return {token, image: "/api/multiplayer/" + type + "/" + state.code + "/" + token};
}
function publicRoundHistory(s,history=[]){
  return history.map(entry=>{
    const {timeline,images,...frame}=roundAt(s,entry.number-1)??{};
    return {...entry,frame:frame.image?frame:null,...(timeline?{timeline}:{}),
      ...(s.mode==="survival"&&images?{images}:{})};
  });
}
function publicDrawing(s,p) {
  const sourceLink = source => source.value && ["frame", "draw"].includes(source.kind)
    ? {...source, image: imageLink(s, source.value, source.kind === "draw" ? "drawing" : "frame")} : source;
  const task = drawingTask(s.drawing, p.id);
  return {
    reveals: s.drawing.chains.map((_,i)=>s.drawing.reveals?.[i]??0),
    task: task && {...task, source: sourceLink(task.source), draft: task.kind === "draw" && task.draft ? imageLink(s, task.draft, "drawing") : task.draft},
    results: drawingResults(s.drawing)?.map(({frame,history}) => ({
      episode: frame.episode, frame: imageLink(s, frame.token), history: history.map(sourceLink)
    })) ?? null
  };
}
function snapshot(row,p,at,extra={}){
  const s=row.state;
  const index=sharedRound(s)?s.index:p.index;
  const settings=settingsFor(s);
  const preset=handicapFor(s,p);
  const running=s.phase==="playing"&&(s.endsAt===null||at<s.endsAt);
  const round=current(s,p,at);
  const clock=isClock(s)?publicClock(s):null;
  const clockTurn=clock&&running&&at<clock.deadline;
  const clockPending=clockTurn&&!round&&clockPlayer(clock)===p.id;
  const clockSpectator=clockTurn&&clockCanWatch(s)&&clock.startedAt!==null&&clockPlayer(clock)!==p.id;
  return {serverTime:at,version:row.version,room:{code:s.code,mode:s.mode,phase:s.phase,
    visibility:s.visibility??"private",locked:!!s.passwordHash,settings,
    ...(s.challengeAccounts?{challenge:true}:{}),
    host:s.host,match:s.match,startsAt:s.startsAt||null,endsAt:s.endsAt||null,
    nextAt:s.nextAt||null,roundEndsAt:sharedRound(s)?s.roundEndsAt||null:null,
    players:s.players.map(p=>({id:p.id,name:p.name,score:p.score,left:p.left,
      ...(isRankedSpeed(s)?{forfeited:!!p.rankedForfeit}:{}),
      online:online(p,at),...(s.mode==="survival"?{lives:s.phase==="waiting"?settings.survivalLives:p.lives}:{}),done:s.mode==="timeAttack"&&s.phase!=="waiting"&&p.index>=s.sequence.length})),
    winners:s.winners||[],last:sharedRound(s)?s.last||null:null,
    ...(isClock(s)?{clock}:{}),
    ...(s.mode==="speed"?{speedHistory:publicRoundHistory(s,s.speedHistory)}:{}),
    ...(isRankedSpeed(s)&&s.phase==="finished"?{rankedResult:s.rankedResult??null,rankedAborted:!!s.rankedAborted}:{}),
    ...(s.mode==="survival"?{survivalHistory:publicRoundHistory(s,s.survivalHistory)}:{})},
    me:{id:p.id,...(p.accountId?{account:true}:{}),...(s.mode==="survival"?{submitted:p.survivalCorrect!==undefined,eliminated:s.phase!=="waiting"&&p.lives===0}:{}),cooldownUntil:p.cooldownUntil,done:s.mode==="timeAttack"&&p.index>=s.sequence.length&&s.phase==="playing",
      ...(preset?{numbersOnly:preset==="hard"}:{}),
      ...(settings.guess?.features.hideSolved?{solved:p.solved??[]}: {})},
    round,pendingRound:isClock(s)?(clockPending?roundAt(s,clockFrameIndex(s),p):null)
      :running&&!isRankedSpeed(s)&&s.mode!=="memeBattle"&&!isDrawing(s)&&!round?roundAt(s,index,p):null,
    ...(isClock(s)?{spectatorRound:clockSpectator?roundAt(s,clockFrameIndex(s)):null}:{}),
    prefetch:running&&!isClock(s)&&!isRankedSpeed(s)&&guessModes.has(s.mode)?s.sequence.slice(index+1,index+1+PREFETCH_COUNT)
      .map((_,i)=>i===0?roundAt(s,index+1):roundImage(s,index+1+i)):[],
    ...(s.mode==="memeBattle"?{meme:p.left?null:publicMeme(s,p,token=>imageLink(s,token))}:{}),
    ...(isDrawing(s)&&s.drawing&&!p.left?{drawing:publicDrawing(s,p)}:{}),...extra};
}
async function create(db,input,at,account){
  const name=account?.nickname??nickname(input.name);
  requireThat(modes.has(input.mode),"Choose a multiplayer mode.");
  const isChallenge=input.opponentProfileId!==undefined;
  const settings=settingsFrom(isChallenge&&input.settings?.ranked===undefined?{ranked:true}:input.settings,input.mode);
  requireThat(!settings.ranked||account,"Sign in with a verified account to create a ranked lobby.",403);
  let opponentAccountId;
  if(isChallenge){
    requireThat(account,"Sign in with a verified account to challenge a player.",403);
    requireThat(input.mode==="speed"&&isPublicProfileId(input.opponentProfileId),"Choose a player to challenge.");
    const opponent=await db.prepare("SELECT account_id FROM cg_profiles WHERE public_id=? AND "+visibleAccount("cg_profiles.account_id"))
      .bind(input.opponentProfileId).first();
    requireThat(opponent&&opponent.account_id!==account.id,"Choose another player to challenge.",409);
    opponentAccountId=opponent.account_id;
  }
  const visibility=opponentAccountId?"private":lobbyVisibility(input.visibility??"private");
  const passwordHash=await newLobbyPassword(input.password??"");
  if(DRAWING_MODES.includes(input.mode)){await setupDrawingStorage(db);await cleanupDrawings(db,at);}
  for(let attempt=0;attempt<8;attempt++){
    const code=Array.from({length:6},()=>alphabet[secureRandomInt(alphabet.length)]).join("");
    const owner=player(name,at);
    if(account)owner.accountId=account.id;
    const state={code,mode:input.mode,settings,visibility,passwordHash,host:owner.id,phase:"waiting",players:[owner],sequence:[],match:null,winners:[],
      ...(opponentAccountId?{challengeAccounts:[account.id,opponentAccountId]}:{})};
    const result=await db.prepare("INSERT OR IGNORE INTO cg_mp_rooms (code,state,updated_at) VALUES (?,?,?)")
      .bind(code,JSON.stringify(state),at).run();
    if(result.meta?.changes!==1)continue;
    // Expired anonymous rooms can be discarded in small, bounded batches.
    if(secureRandomInt(20)===0)await db.prepare("DELETE FROM cg_mp_rooms WHERE code IN (SELECT code FROM cg_mp_rooms WHERE updated_at<? LIMIT 20)").bind(at-EXPIRES).run();
    return snapshot({state,version:0},owner,at,{credentials:{token:owner.token}});
  }
  throw new GameError("Could not create a lobby. Try again.",503);
}
function drawingAction(s, p, input, upload, at) {
  requireThat(isDrawing(s)&&s.phase==="playing"&&s.match===input.match,"This drawing match has ended.",409);
  const task=drawingTask(s.drawing,p.id);
  requireThat(task&&task.step===input.step&&!task.submitted&&at<task.deadline,"This drawing task has ended or was already submitted.",409);
  const draft=input.action==="drawing-draft";
  let value;
  if(task.kind==="draw"){
    requireThat(upload,"Upload a drawing for this task.");
    value=task.draft||crypto.randomUUID();
  }else{
    requireThat(!upload,"This task requires text.");
    requireThat(typeof input.value==="string","Enter a description or choose an episode.");
    value=input.value.trim();
    const valid=task.kind==="describe"?value.length<=500&&(draft||!!value):episodes.has(value)||(draft&&value==="");
    requireThat(valid,"Enter a description or choose an episode.");
  }
  submitDrawing(s.drawing,p.id,input.step,value,at,draft);
  tick(s,at);
  return upload&&{...upload,id:value,author:p.id,step:task.step};
}
async function perform(db,input,at,upload,account,schemaDb){
  requireThat(input&&typeof input==="object"&&!Array.isArray(input),"Invalid request.");
  requireThat(["create","join","list","state","mode","settings","drawing-reveal","start","clock-ready","guess","skip","reveal","reset","leave","meme-draft","meme-submit","meme-reroll","meme-vote","meme-favorite","drawing-draft","drawing-submit"].includes(input.action),"Invalid action.");
  if(input.action==="create")return create(db,input,at,account);
  if(input.action==="list")return listLobbies(db,at);
  let verifiedPassword;
  let updatedPassword;
  const code=typeof input.code==="string"?input.code.trim().toUpperCase():"";
  requireThat(validCode(code),"Enter the six-character lobby code.");
  for(let attempt=0;attempt<12;attempt++){
    const row=await loadRoom(db,code,at);
    requireThat(row,"This lobby has expired or does not exist.",404);
    const s=row.state;
    requireThat(s.phase!=="closed","This lobby is closed.",410);
    let p=s.players.find(p=>!p.left&&validToken(input.token)&&p.token===input.token);
    if(input.action==="join"&&account&&p?.accountId!==account.id)p=undefined;
    if(input.action==="join"&&isRankedSpeed(s))
      requireThat(account||p?.accountId,"Sign in with a verified account to join this ranked lobby.",403);
    const oldMatch=s.match,oldPhase=s.phase,oldStep=s.drawing?.step;
    const oldMeme=s.meme,oldMemePhase=oldMeme?.phase;
    let changed=false,extra={},drawingWrite;
    const profileAttempts=[],correctModeGuesses=[],awards=[];
    const recordAttempt=(player,mode,correct,episode=null)=>{
      if(player?.accountId)profileAttempts.push({accountId:player.accountId,mode:"multi:"+mode,correct,episode});
    };
    if(input.action==="join"&&!p){
      requireThat(s.phase==="waiting","This game has already started. Wait for the next lobby.",409);
      requireThat(!s.challengeAccounts||s.challengeAccounts.includes(account?.id),"This Speed challenge is for the invited account.",403);
      if(s.passwordHash && verifiedPassword!==s.passwordHash.hash){
        await checkLobbyPassword(input.password,s.passwordHash);
        verifiedPassword=s.passwordHash.hash;
      }
      // Long-disconnected seats do not permanently fill a waiting lobby.
      s.players=s.players.filter(p=>!p.left&&at-p.lastSeen<120000);
      if(isClock(s))s.players=s.players.filter(member=>online(member,at));
      requireThat(s.players.length<(isClock(s)||s.challengeAccounts?2:8),"This lobby is full.",409);
      requireThat(!account||!s.players.some(p=>p.accountId===account.id),"Your account is already in this lobby.",409);
      const name=account?.nickname??nickname(input.name,s.players.map(p=>p.name));
      requireThat(!s.players.some(p=>p.name.toLowerCase()===name.toLowerCase()),"That nickname is already in this lobby.",409);
      p=player(name,at);
      if(account)p.accountId=account.id;
      s.players.push(p);delete s.settings.handicap;changed=true;
    }
    requireThat(p,"Your lobby session is unavailable. Join again.",403);
    if(p.accountId)requireThat(!await deletionStatus(db,p.accountId),"This account is scheduled for deletion.",423);
    if(input.action==="join")extra.credentials={token:p.token};
    if(oldPhase==="playing"&&isRankedSpeed(s)&&at-p.lastSeen>=OFFLINE)
      changed=tick(s,at)||changed;
    if(at-p.lastSeen>=HEARTBEAT){p.lastSeen=at;changed=true;}
    changed=tick(s,at)||changed;
    const hostOnly=()=>requireThat(s.host===p.id,"Only the host can do that.",403);
    const checkMode=()=>{
      requireThat(modes.has(input.mode),"Choose a multiplayer mode.");
      requireThat(!s.challengeAccounts||input.mode==="speed","This challenge is for Speed.",409);
      if(input.mode==="onTheClock")requireThat(s.players.filter(member=>online(member,at)).length<=2,
        "On the Clock requires a two-player lobby.",409);
    };
    const finishedWhilePolling=oldPhase==="playing"&&s.phase==="finished"&&isRankedSpeed(s);
    switch(finishedWhilePolling?"state":input.action){
      case "mode":
        hostOnly();requireThat(s.phase==="waiting","Wait until the game ends.",409);
        checkMode();
        if(s.mode!==input.mode&&s.settings){
          if(isRankedSpeed(s))s.settings=settingsFrom({},input.mode);
          else delete s.settings.handicap;
        }
        s.mode=input.mode;changed=true;break;
      case "settings":
        hostOnly();requireThat(s.phase==="waiting","Wait until the game ends.",409);
        checkMode();
        {const connected=s.players.filter(member=>online(member,at));
          const settings=settingsFrom(input.settings,input.mode,connected);
          requireThat(!settings.ranked||connected.every(member=>member.accountId),
            "All connected players need a verified account for Ranked Speed.",409);
          s.settings=settings;s.mode=input.mode;}
        if(input.visibility!==undefined&&!s.challengeAccounts)s.visibility=lobbyVisibility(input.visibility);
        if(input.password!==undefined){
          if(updatedPassword===undefined)updatedPassword=await newLobbyPassword(input.password);
          s.passwordHash=updatedPassword;
        }
        if(isDrawing(s))await setupDrawingStorage(db);
        changed=true;break;
      case "drawing-reveal":
        hostOnly();requireThat(s.phase==="finished"&&isDrawing(s)&&s.drawing&&input.match===s.match,"Presentation unavailable.",409);
        {const i=input.chain;requireThat(Number.isInteger(i)&&i>=0&&i<s.drawing.chains.length,"Invalid chain.");
          const reveals=s.drawing.reveals??=s.drawing.chains.map(()=>0);
          const count=reveals[i];requireThat(input.revealed===count,"This contribution has already been revealed.",409);
          reveals[i]=Math.min(s.drawing.chains[i].history.length,count+1);}
        changed=true;break;
      case "start":
        hostOnly();requireThat(s.phase==="waiting","The game has already started.",409);
        start(s,at);changed=true;break;
      case "reset":
        hostOnly();requireThat(s.phase==="finished","Finish the current game first.",409);
        s.players=s.players.filter(p=>!p.left);
        if(s.settings.handicap&&!handicapMatches(s.settings.handicap,s.players))delete s.settings.handicap;
        for(const member of s.players){member.score=0;member.index=0;member.cooldownUntil=0;delete member.rankedForfeit;}
        delete s.rankedPlayers;delete s.rankedResult;delete s.rankedAborted;
        s.phase="waiting";s.sequence=[];s.speedHistory=[];s.survivalHistory=[];s.last=null;s.match=null;s.meme=null;s.memeResults=[];s.drawing=null;s.clock=null;
        s.startsAt=null;s.endsAt=null;s.nextAt=null;s.roundEndsAt=null;s.winners=[];changed=true;break;
      case "clock-ready":{
        if(!isClock(s)||s.phase!=="playing"||input.match!==s.match||s.clock.startedAt!==null)break;
        const round=current(s,p,at);
        if(!round||input.round!==round.token)break;
        startClockTurn(s.clock,at);
        changed=true;break;
      }
      case "guess":case "skip":case "reveal":{
        requireThat(s.mode!=="memeBattle"&&!isDrawing(s),"Use the editor in this mode.");
        if((isClock(s)||isRankedSpeed(s))&&s.phase!=="playing")break;
        requireThat(s.phase==="playing","The game is not running.",409);
        requireThat(at>=s.startsAt,"The countdown is still running.",409);
        const round=current(s,p,at);
        // A duplicate/late answer can never count against the next screenshot.
        if(!round||input.match!==s.match||input.round!==round.token){extra.notice="That round has already ended.";break;}
        if(isClock(s)){
          if(s.clock.startedAt===null||at<s.clock.startedAt)break;
          if(at<p.cooldownUntil)break;
        }
        requireThat(at>=p.cooldownUntil,"Wait for the answer lock to end.",429);
        const skip=input.action==="skip";
        requireThat(!skip||s.mode==="timeAttack","Skipping is only available in Time Attack.");
        const index=isClock(s)?clockFrameIndex(s):sharedRound(s)?s.index:p.index;
        const config=guessConfig(s),entry=s.sequence[index];
        if(input.action==="reveal"){
          requireThat(round.stage&&input.stage===round.stage&&round.stage<5&&
            (s.mode!=="survival"||p.lives>0&&p.survivalCorrect===undefined),"Cannot reveal more now.",409);
          p.reveal={token:round.token,stage:round.stage+1};
          changed=true;break;
        }
        let correct=false;
        if(!skip&&entry.timeline){
          correct=correctOrdering(config,entry,input.guess);
          requireThat(correct!==null,"Submit each screenshot exactly once.");
        }else if(!skip){
          requireThat(episodes.has(input.guess)&&(!config||eligible(config).includes(input.guess))&&
            !p.solved?.includes(input.guess)&&(!round.choices||round.choices.includes(input.guess)),
            "Choose an episode from the list.");
          correct=input.guess===entry.episode;
        }
        const statMode=isRankedSpeed(s)?"rankedSpeed":s.mode;
        if(!skip)recordAttempt(p,statMode,correct,entry.timeline?null:entry.episode);
        if(correct&&config?.features.hideSolved)(p.solved??=[]).push(entry.episode);
        if(s.mode==="survival"){
          requireThat(p.lives>0,"You have been eliminated.",409);
          requireThat(p.survivalCorrect===undefined,"You have already submitted a guess.",409);
        }
        if(correct&&p.accountId)correctModeGuesses.push({accountId:p.accountId,mode:"multi:"+statMode});
        if(p.accountId&&isTimelineBadgeFormat(config?.format)){
          p.timelineStreak=correct?(p.timelineStreak??0)+1:0;
          if(p.timelineStreak===INSPECTOR_ROUNDS)awards.push({accountId:p.accountId,badge:INSPECTOR});
        }
        if(s.mode==="survival"){
          p.survivalCorrect=correct;
          tick(s,at);
          changed=true;break;
        }
        extra.outcome={correct,skipped:skip};
        if(correct)p.score+=round.stage?6-round.stage:1;
        else p.cooldownUntil=at+1000*(s.mode==="speed"||isClock(s)?settingsFor(s).wrongGuessLock:3);
        if(isClock(s)){
          const clock=s.clock;
          if(clockCanWatch(s))clock.lastGuess={player:p.id,episode:input.guess,correct,at};
          if(correct){
            completeClockTurn(clock,at);
            ensureBuffer(s);
          }else clock.remaining[1-clock.turn%2]+=s.settings.clockWrongBonus*1000;
        }else if(s.mode==="speed"&&correct){
          completeSpeedRound(s,p);
          s.last={...roundAnswer(s,index),winner:p.id,until:at+SPEED_REVEAL_MS};
          s.index++;s.nextAt=at+SPEED_REVEAL_MS;s.roundEndsAt=s.nextAt+25000;
          for(const member of s.players)member.cooldownUntil=0;
          if(speedFinished(s))finish(s,at);else ensureBuffer(s);
        }else if(s.mode==="timeAttack"){
          Object.assign(extra.outcome,roundAnswer(s,index));
          p.index++;
          ensureBuffer(s);
          if(finiteSequence(s)&&s.players.every(member=>member.left||member.index>=s.sequence.length))finish(s,at);
        }
        changed=true;break;
      }
      case "meme-draft":case "meme-submit":case "meme-reroll":case "meme-vote":case "meme-favorite":
        requireThat(s.mode==="memeBattle","This lobby is not playing Meme Battle.");
        memeAction(s,p,input,at);tick(s,at);changed=true;break;
      case "drawing-draft":case "drawing-submit":
        drawingWrite=drawingAction(s,p,input,upload,at);changed=true;break;
      case "leave":{
        p.left=true;changed=true;
        if(s.phase==="waiting")delete s.settings.handicap;
        const remaining=s.players.filter(p=>!p.left);
        if(s.phase==="playing"&&isRankedSpeed(s)){
          if(p.id===s.host&&remaining.length)s.host=(remaining.find(member=>online(member,at))||remaining[0]).id;
          if(at<s.startsAt||rankedActive(s).length<=1){
            s.rankedAborted=at<s.startsAt||rankedActive(s).length===0;
            finish(s,at);
          }
        }else if(!remaining.length)s.phase="closed";
        else{
          if(p.id===s.host)s.host=(remaining.find(p=>online(p,at))||remaining[0]).id;
          if(s.phase==="playing"&&s.mode==="survival"&&survivors(s).length<=1)finish(s,at);
          else if(s.phase==="playing"&&remaining.length===1&&!isDrawing(s)&&s.mode!=="memeBattle")finish(s,at);
          else tick(s,at);
        }
        break;
      }
    }
    if(!changed)return snapshot(row,p,at,extra);
    if(isClock(s)&&oldPhase==="playing"&&s.phase==="finished"){
      const winner=s.players.find(player=>player.id===s.winners[0]);
      if(winner?.accountId&&clockWinnerReachedLowTime(s.clock,winner.id,at))
        awards.push({accountId:winner.accountId,badge:SECOND_CHANGCE});
    }
    if(oldMeme&&oldMemePhase!=="review"&&oldMeme.phase==="review"){
      for(const entry of oldMeme.entries){
        const author=s.players.find(player=>player.id===entry.author);
        if(entry.unanimous&&author?.accountId)awards.push({accountId:author.accountId,badge:LEONARD_LIKES_THIS});
      }
    }
    const storage=[];
    let rankedResult;
    if(oldPhase==="playing"&&s.phase==="finished"&&isRankedSpeed(s)&&!s.rankedAborted){
      rankedResult=await prepareSpeedResult(db,s);
      s.rankedResult=rankedResult.entries;
    }
    const discard=isDrawing(s)&&oldMatch&&(s.phase==="waiting"||s.phase==="closed");
    const renew=isDrawing(s)&&oldPhase==="playing"&&s.drawing&&s.drawing.step!==oldStep;
    if(drawingWrite||discard||renew){
      await setupDrawingStorage(db);
      if(drawingWrite)await cleanupDrawings(db,at);
      if(drawingWrite)storage.push(writeDrawing(db,code,s.match,row.version,drawingWrite,at));
      if(discard||renew)storage.push(drawingMatchStorage(db,code,oldMatch,row.version,discard?null:at+DRAWING_TTL));
    }
    if(s.drawing?.step>oldStep){
      for(const chain of s.drawing.chains){
        for(const entry of chain.history.slice(oldStep)){
          if(entry.value&&(s.mode!=="drawGuess"||entry.kind==="guess")){
            const author=s.players.find(player=>player.id===entry.author);
            recordAttempt(author,s.mode,entry.correct);
            if(s.mode==="drawGuess"&&entry.correct&&author?.accountId)
              correctModeGuesses.push({accountId:author.accountId,mode:"multi:drawGuess"});
          }
        }
      }
    }
    if(oldMemePhase==="create"&&oldMeme.phase!=="create"){
      for(const entry of oldMeme.entries)
        recordAttempt(s.players.find(player=>player.id===entry.author),s.mode);
    }
    const trackBadges=awards.length>0||correctModeGuesses.length>0;
    if(trackBadges)s.badgeAction=crypto.randomUUID();
    // Both the lobby and the rating snapshot must still be current at commit time.
    const update=db.prepare("UPDATE cg_mp_rooms SET state=?,version=version+1,updated_at=MAX(updated_at,?) WHERE code=? AND version=?"+
      (rankedResult?" AND (SELECT COALESCE(MAX(sequence),0) FROM cg_speed_matches)=?":""))
      .bind(JSON.stringify(s),at,code,row.version,...(rankedResult?[rankedResult.revision]:[]));
    const writes=[...storage,update];
    if(profileAttempts.length){
      await setupProfileStats(schemaDb);
      writes.push(recordProfileAttempts(db,profileAttempts));
    }
    // A ranked action can add at most one guess, preserving the changes() check for ratings.
    if(rankedResult)writes.push(...rankedResult.statements);
    if(trackBadges){
      const guard={sql:"EXISTS (SELECT 1 FROM cg_mp_rooms WHERE code=? AND json_extract(state,'$.badgeAction')=?)",
        args:[code,s.badgeAction]};
      const day=berlinDate(at);
      for(const guess of correctModeGuesses)
        writes.push(...await prepareCorrectModeGuess(db,guess,day,guard,schemaDb));
      if(awards.length){
        await setupProfileBadges(schemaDb);
        writes.push(recordLobbyBadges(db,awards,guard));
      }
    }
    const saved=writes.length===1?await update.run():(await db.batch(writes))[storage.length];
    if(saved.meta?.changes!==1)continue;
    row.version++;
    return snapshot(row,p,at,extra);
  }
  throw new GameError("The lobby is busy. Please try again.",409);
}
export async function multiplayerAction(db,input,at=Date.now(),upload=null,account=null,schemaDb=db){
  try{
    await setupMultiplayer(db);
    if(upload)requireThat(validDrawing(upload.bytes,upload.mime),"Invalid drawing image.");
    return json(await perform(db,input,at,upload,account,schemaDb));
  }catch(error){
    if(error instanceof GameError||error instanceof MemeError)return json({error:error.message},error.status);
    throw error;
  }
}
export function bearerToken(request) {
  return request.headers.get("Authorization")?.match(/^Bearer ([a-f0-9-]{36})$/i)?.[1];
}
function authenticatedPlayer(state,token) {
  return validToken(token) && state.players.find(p=>!p.left&&p.token===token);
}
export function allowedDrawing(state,id,at=Date.now(),credential) {
  if(!validToken(id)||!isDrawing(state)||!state.drawing) return false;
  const p=authenticatedPlayer(state,credential);
  if(!p) return false;
  if(state.phase==="finished"){
    return drawingResults(state.drawing)?.some(chain=>chain.history.some(entry=>entry.kind==="draw"&&entry.value===id));
  }
  const task=state.phase==="playing"&&drawingTask(state.drawing,p.id);
  return Boolean(task&&at<task.deadline&&(task.draft===id||(task.source.kind==="draw"&&task.source.value===id)));
}
export function allowedFrame(state,token,at=Date.now(),credential){
  if(!validToken(token)||!state.startsAt||!["playing","finished"].includes(state.phase))return null;
  if(isClock(state)){
    const p=authenticatedPlayer(state,credential),clock=state.clock;
    if(!p||state.phase!=="playing"||at>=clock.deadline)return null;
    const visible=p.id===clockPlayer(clock)||clockCanWatch(state)&&clock.startedAt!==null;
    const frame=state.sequence[clockFrameIndex(state)];
    return visible&&frame?.token===token?frame:null;
  }
  if(isRankedSpeed(state)){
    const p=authenticatedPlayer(state,credential);
    const frame=state.sequence[state.index];
    return p&&!p.rankedForfeit&&state.phase==="playing"&&at>=state.nextAt&&at<state.roundEndsAt&&frame?.token===token?frame:null;
  }
  if(isDrawing(state)||state.mode==="memeBattle"){
    const p=authenticatedPlayer(state,credential);
    if(!p) return null;
    if(state.mode==="memeBattle"){
      if(state.phase==="playing"&&state.meme?.phase!=="review"&&at>=state.meme?.endsAt) return null;
      return allowedMemeFrame(state,p,token)?state.sequence.find(frame=>frame.token===token)||null:null;
    }
    const task=drawingTask(state.drawing,p.id);
    const visible=state.phase==="finished"
      ? drawingResults(state.drawing)?.some(chain=>chain.frame.token===token)
      : task&&at<task.deadline&&task.source.kind==="frame"&&task.source.value===token;
    return visible?state.sequence.find(frame=>frame.token===token)||null:null;
  }
  const index=sharedRound(state)?state.index
    :Math.max(0,...state.players.map(p=>p.index));
  for(const round of state.sequence.slice(0,index+1+PREFETCH_COUNT)){
    if(round.timeline){
      const frame=round.timeline.find(item=>item.token===token);
      if(frame)return frame;
    }else{
      if(round.token===token)return round;
      const frame=round.additional?.find(item=>item.token===token);
      if(frame)return frame;
    }
  }
  return null;
}

