import { COMMUNITY_FRAME_NUMBERS, ASSET_BASES, ASSET_REPO_BY_SEASON } from "./frames.js";
import {recordProfileAttempts, setupProfileStats, soloStatMode} from "./profile-stats.js";
import {claimOne110Celebration, prepareCorrectModeGuess, prepareDailyCompletion, prepareSoloNemesis, recordProfileBadges,
  setupProfileBadges, trackProfileStreak} from "./profile-badges.js";
import {prepareGameHighScore} from "./personal-high-scores.js";

export const EPISODES = Object.keys(COMMUNITY_FRAME_NUMBERS).sort();
const EPISODE_SET = new Set(EPISODES);
export const isEpisode = value => EPISODE_SET.has(value);
const END_TAG_START = {
  // Season 1 (pilot excluded)
  S01E02:410, S01E03:413, S01E04:413, S01E05:414, S01E06:413, S01E07:412, S01E08:411, S01E09:412, S01E10:414, S01E11:411, S01E12:411, S01E13:409, S01E14:399, S01E15:408, S01E16:410, S01E17:413, S01E18:406, S01E19:414, S01E20:400, S01E21:411, S01E22:410, S01E23:401, S01E24:412, S01E25:414,
  // Season 2
  S02E01:406, S02E02:414, S02E03:413, S02E04:412, S02E05:407, S02E06:414, S02E07:409, S02E08:413, S02E09:413, S02E10:402, S02E11:417, S02E12:411, S02E13:403, S02E14:414, S02E15:409, S02E16:408, S02E17:399, S02E18:412, S02E19:400, S02E20:412, S02E21:386, S02E22:380, S02E23:416, S02E24:394,
  // Season 3
  S03E01:414, S03E02:416, S03E03:414, S03E04:381, S03E05:410, S03E06:412, S03E07:410, S03E08:419, S03E09:412, S03E10:413, S03E11:413, S03E12:416, S03E13:415, S03E14:420, S03E15:402, S03E16:405, S03E17:399, S03E18:400, S03E19:406, S03E20:409, S03E21:412, S03E22:413,
  // Season 4
  S04E01:415, S04E02:418, S04E03:411, S04E04:412, S04E05:420, S04E06:417, S04E07:416, S04E08:418, S04E09:402, S04E10:415, S04E11:416, S04E12:419, S04E13:407,
  // Season 5
  S05E01:420, S05E02:407, S05E03:415, S05E04:385, S05E05:420, S05E06:406, S05E07:415, S05E08:415, S05E09:407, S05E10:416, S05E11:401, S05E12:400, S05E13:419,
  // Season 6
  S06E01:500, S06E02:497, S06E03:443, S06E04:579, S06E05:520, S06E06:527, S06E07:533, S06E08:526, S06E09:545, S06E10:465, S06E11:523, S06E12:489, S06E13:495
};
const formats=["timeline","episodeTimeline","endTagPairs","episodeGroups"];
const formatFor=c=>c.challenge==="custom" ? c.format : c.challenge;
const grouping=c=>["endTagPairs","episodeGroups"].includes(formatFor(c));
const ordering=c=>formats.includes(formatFor(c));
const noEndTags=c=>c.challenge==="noEndTags" || (c.challenge==="custom" && c.features.noEndTags===true);
const bodyFrames=episode=>COMMUNITY_FRAME_NUMBERS[episode].filter(n=>END_TAG_START[episode]===undefined||n<END_TAG_START[episode]);
const tagFrames=episode=>COMMUNITY_FRAME_NUMBERS[episode].filter(n=>END_TAG_START[episode]!==undefined&&n>=END_TAG_START[episode]);
const endTagsEnabled = c => c.challenge==="endTags" || (c.challenge==="custom" && c.features.endTags===true);

const now = () => Date.now();
const uuid = () => crypto.randomUUID();
const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: {"content-type":"application/json; charset=utf-8","cache-control":"no-store",
    "x-content-type-options":"nosniff"}
});
export { json };

export function berlinDate(at=Date.now()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone:"Europe/Berlin",year:"numeric",month:"2-digit",day:"2-digit",
    hour:"2-digit",hourCycle:"h23"
  }).formatToParts(new Date(at)).filter(p=>p.type!=="literal").map(p=>[p.type,p.value]));
  const day = new Date(Date.UTC(Number(parts.year),Number(parts.month)-1,
    Number(parts.day)-(Number(parts.hour)<6?1:0)));
  return day.toISOString().slice(0,10);
}

export function configFrom(input) {
  const c = typeof input === "object" && input !== null ? input : {};
  const challenge = ["classic","custom","daily","communityle","one110","endTags","noEndTags","endTagPairs","episodeGroups","four","timeline","episodeTimeline","progressive"].includes(c.challenge)
    ? c.challenge : "classic";
  const mode = ["easy","normal","hard","impossible"].includes(c.mode) ? c.mode : "normal";
  const lives = Number.isInteger(c.lives) && c.lives>=1 && c.lives<=10 ? c.lives : 3;
  const seasons = Array.isArray(c.seasons)
    ? [...new Set(c.seasons.filter(n=>Number.isInteger(n)&&n>=1&&n<=6))].sort((a,b)=>a-b)
    : [1,2,3,4,5,6];
  if (!seasons.length) throw new Error("Choose at least one season.");
  const f = c.features && typeof c.features==="object" ? c.features : {};
  const features = Object.fromEntries(["four","numbers","three","reveal","distort","once"].map(k=>[k,f[k]===true]));
  const format=challenge==="custom"&&formats.includes(c.format)?c.format:null;
  if(format)for(const k of Object.keys(features))features[k]=false;
  features.endTags=challenge==="custom"&&!format&&f.endTags===true;
  features.noEndTags=challenge==="custom"&&!features.endTags&&!["endTagPairs","episodeGroups"].includes(format)&&f.noEndTags===true;
  // Hiding solved answers is exclusively a Custom Game sub-option of Once.
  features.hideSolved=challenge==="custom"&&features.once&&f.hideSolved===true;
  return {challenge,mode,lives,seasons,features,...(format?{format}:{})};
}
export function keyFor(c,date=berlinDate()) {
  switch(c.challenge) {
    case "classic":return "classic:"+c.mode;
    case "custom":return "custom:"+c.lives+":"+c.seasons.join("-")+":"+
      ["four","numbers","three","reveal","distort","once"].map(k=>c.features[k]?"1":"0").join("")+
      (c.features.hideSolved?"h":"")+(c.features.endTags?"e":"")+(c.features.noEndTags?"n":"")+(c.format?":"+c.format:"");
    case "daily":return "daily:"+date;
    case "communityle":return "communityle:"+date;
    default:return "challenge:"+c.challenge;
  }
}
export function eligible(c) {
  return EPISODES.filter(e=>(c.challenge!=="custom"||c.seasons.includes(Number(e.slice(1,3))))&&
    (!endTagsEnabled(c)||tagFrames(e).length>0)&&(!noEndTags(c)||bodyFrames(e).length>0));
}
// Rejection sampling prevents modulo bias.
export function secureRandomInt(maxExclusive) {
  if(!Number.isInteger(maxExclusive)||maxExclusive<1||maxExclusive>0x100000000)
    throw new RangeError("Invalid random range.");
  const limit=Math.floor(0x100000000/maxExclusive)*maxExclusive;
  const values=new Uint32Array(1);
  do{crypto.getRandomValues(values);}while(values[0]>=limit);
  return values[0]%maxExclusive;
}
export const secureChance=(numerator,denominator)=>secureRandomInt(denominator)<numerator;
function oneOf(arr) {return arr[secureRandomInt(arr.length)];}
// Integer relative weights avoid floating point and modulo bias.
export const COOLDOWN_TIMEOUT=3*60*60*1000;
const ageWeight=age=>age===1?10:age<=3?25:age<=5?50:age<=7?75:100;
export function cooldownWeight(recent,episode){
  const age=Math.min(...recent.filter(x=>x.episode===episode).map(x=>x.age),Infinity);
  return ageWeight(age);
}
export function compressCooldown(recent){
  const seen=new Set(),result=[];
  for(const item of recent.slice().sort((a,b)=>a.age-b.age)){
    if(seen.has(item.episode))continue;
    seen.add(item.episode);result.push({episode:item.episode,age:1+2*(result.length)});
    if(result.length===4)break;
  }
  return result;
}
function recentFrom(s){
  if(Array.isArray(s.cooldown))return s.cooldown;
  // Migrate sessions created before the cooldown release without exposing answers.
  const rounds=(s.history||[]).map(h=>h.images||[]);
  if(s.current&&!s.awaitingNext&&!s.finished)rounds.push(s.current.images||[]);
  let recent=[];
  for(const images of rounds)for(const episode of new Set(images.map(im=>im.episode))){
    recent=recent.map(x=>({...x,age:x.age+1})).filter(x=>x.age<=7&&x.episode!==episode);
    recent.unshift({episode,age:1});
  }
  return recent;
}
function currentCooldown(s){
  return s.cooldownAt&&now()-s.cooldownAt>=COOLDOWN_TIMEOUT?[]:recentFrom(s);
}
function rememberEpisodes(s,episodes){
  let recent=currentCooldown(s);
  for(const episode of episodes){
    recent=recent.map(x=>({...x,age:x.age+1})).filter(x=>x.age<=7&&x.episode!==episode);
    recent.unshift({episode,age:1});
  }
  s.cooldown=recent;s.cooldownAt=now();
}
function weightedPicks(s,pool,count){
  const remaining=pool.slice(),selected=[],recent=currentCooldown(s);
  for(let i=0;i<count;i++){
    const weights=remaining.map(ep=>cooldownWeight(recent,ep));
    let ticket=secureRandomInt(weights.reduce((a,b)=>a+b,0)),index=0;
    while(ticket>=weights[index])ticket-=weights[index++];
    selected.push(remaining.splice(index,1)[0]);
  }
  rememberEpisodes(s,selected);
  return selected;
}
export function shuffled(array) {
  const a=array.slice();
  for(let i=a.length-1;i>0;i--){const j=secureRandomInt(i+1);[a[i],a[j]]=[a[j],a[i]];}
  return a;
}
export function chooseFrames(episode,three=false,endTags=false,excludeTags=false) {
  const all=COMMUNITY_FRAME_NUMBERS[episode];
  const frames=endTags?tagFrames(episode):excludeTags?bodyFrames(episode):all;
  if(!Array.isArray(frames)||!frames.length)throw new Error("Frame catalogue is empty.");
  if(three&&frames.length>=3)return [0,1,2].map(part=>{
    const begin=Math.floor(part*frames.length/3),end=Math.floor((part+1)*frames.length/3);
    return frames[begin+secureRandomInt(end-begin)];
  });
  return [oneOf(frames)];
}
function episodeTimelineFrames(episode,excludeTags=false) {
  const frames=excludeTags?bodyFrames(episode):COMMUNITY_FRAME_NUMBERS[episode];
  // Widely separated moments, sampled afresh for every round. No new assets.
  const spans=[[0.05,0.28],[0.39,0.61],[0.72,0.95]];
  return spans.map(([low,high])=>{
    const begin=Math.floor(frames.length*low);
    const end=Math.max(begin+1,Math.ceil(frames.length*high));
    return frames[begin+secureRandomInt(end-begin)];
  });
}
function imageEntry(episode,frame) {return {token:uuid(),episode,frame};}
function threeEnabled(c) {return c.challenge==="classic"&&c.mode==="easy" ||
  c.challenge==="custom"&&c.features.three;}
function fourEnabled(c) {return c.challenge==="four"||c.challenge==="custom"&&c.features.four;}
function revealEnabled(c) {return c.challenge==="progressive"||c.challenge==="custom"&&c.features.reveal;}
function imageUrl(s, entry) {return "/api/frame/"+s.id+"/"+entry.token;}
export function imageKey(episode,frame) {
  return episode+"/"+episode+"_"+String(frame).padStart(4,"0")+".webp";
}
export function imagePath(episode,frame) {
  const base=ASSET_BASES[ASSET_REPO_BY_SEASON[episode.slice(0,3)]];
  return base+imageKey(episode,frame);
}
function wordleHint(guess,answer) {
  const g=[Number(guess.slice(1,3)),Number(guess.slice(4))];
  const a=[Number(answer.slice(1,3)),Number(answer.slice(4))];
  const r=["absent","absent"];
  for(let i=0;i<2;i++)if(g[i]===a[i]) {r[i]="correct";a[i]=null;}
  for(let i=0;i<2;i++)if(r[i]!=="correct"){
    const j=a.indexOf(g[i]);if(j!==-1){r[i]="present";a[j]=null;}
  }
  return r;
}
export async function setup(db) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS cg_sessions (id TEXT PRIMARY KEY, mode TEXT NOT NULL, state TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0, submitted INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS cg_daily (key TEXT PRIMARY KEY, episode TEXT NOT NULL, frame INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS cg_sessions_updated ON cg_sessions(updated_at)")
  ]);
}
export async function load(db,id) {
  if(typeof id!=="string"||!/^[a-f0-9-]{36}$/i.test(id))return null;
  const row=await db.prepare("SELECT id,mode,state,version,submitted,updated_at FROM cg_sessions WHERE id=?").bind(id).first();
  if(!row)return null;
  return {...row, state:JSON.parse(row.state)};
}
export async function persist(db,row,profileGuess,badgeAward,saveHighScore=false) {
  const trackBadges=profileGuess&&row.state.config.challenge!=="communityle";
  if(trackBadges)row.state.badgeAction=uuid();
  const update=db.prepare("UPDATE cg_sessions SET state=?,version=version+1,updated_at=? WHERE id=? AND version=?")
    .bind(JSON.stringify(row.state),now(),row.id,row.version);
  const statements=[update];
  if(profileGuess){
    await setupProfileStats(db);
    statements.push(recordProfileAttempts(db,[profileGuess]));
  }
  if(badgeAward){
    await setupProfileBadges(db);
    statements.push(recordProfileBadges(db,badgeAward.accountId,badgeAward.badges,true));
  }
  if(saveHighScore)statements.push(await prepareGameHighScore(db,
    row.state.ownerAccountId,row.id,row.mode,row.state.badgeAction));
  const dailyCompletion=profileGuess&&row.state.finished
    ?await prepareDailyCompletion(db,profileGuess.accountId,row.state.config.challenge,row.state.date):[];
  const dailyBadgeIndex=dailyCompletion.length?statements.length+1:-1;
  statements.push(...dailyCompletion);
  if(trackBadges){
    // Identify this exact accepted update even if a concurrent guess read the same version.
    const guard={sql:"EXISTS (SELECT 1 FROM cg_sessions WHERE id=? AND json_extract(state,'$.badgeAction')=?)",
      args:[row.id,row.state.badgeAction]};
    statements.push(...await prepareSoloNemesis(db,profileGuess,guard));
    if(profileGuess.correct){
      const day=row.state.config.challenge==="daily"?row.state.date:berlinDate();
      statements.push(...await prepareCorrectModeGuess(db,profileGuess,day,guard));
    }
  }
  const results=statements.length===1?[await update.run()]:await db.batch(statements);
  if(results[0].meta?.changes!==1)return false;
  row.dailyBadgeUnlocked=results[dailyBadgeIndex]?.meta?.changes===1;
  row.version++;
  return true;
}
async function dailyEpisode(db,key,excluded=[]) {
  const old=await db.prepare("SELECT episode,frame FROM cg_daily WHERE key=?").bind(key).first();
  if(old)return {episode:old.episode,frame:Number(old.frame)};
  const pool=EPISODES.filter(id=>!excluded.includes(id));
  const episode=oneOf(pool.length?pool:EPISODES);
  const frame=oneOf(COMMUNITY_FRAME_NUMBERS[episode]);
  await db.prepare("INSERT OR IGNORE INTO cg_daily (key,episode,frame) VALUES (?,?,?)").bind(key,episode,frame).run();
  const actual=await db.prepare("SELECT episode,frame FROM cg_daily WHERE key=?").bind(key).first();
  return {episode:actual.episode,frame:Number(actual.frame)};
}
export function makeOrderingRound(s){
  const c=s.config;
  if(grouping(c)){
    const count=formatFor(c)==="endTagPairs"?4:3;
    const pool=eligible(c).filter(ep=>bodyFrames(ep).length>=9&&tagFrames(ep).length>0);
    if(pool.length<count)throw new Error("Choose seasons with at least "+count+" eligible episodes.");
    const picks=weightedPicks(s,pool,count);
    const items=shuffled(picks.flatMap(ep=>{
      const scenes=count===4?[oneOf(bodyFrames(ep))]:episodeTimelineFrames(ep,true);
      return [...scenes,oneOf(tagFrames(ep))].map(frame=>imageEntry(ep,frame));
    }));
    return {timeline:items,images:items};
  }
  if(formatFor(c)==="episodeTimeline"){
    const pool=eligible(c).filter(episode=>(noEndTags(c)?bodyFrames(episode):COMMUNITY_FRAME_NUMBERS[episode]).length>=9);
    const episode=weightedPicks(s,pool,1)[0];
    const chronological=episodeTimelineFrames(episode,noEndTags(c));
    const items=chronological.map(frame=>imageEntry(episode,frame));
    let order;
    if(secureChance(1,10))order=items.slice();
    else{
      order=shuffled(items);
      if(order.every((entry,i)=>entry.token===items[i].token))
        [order[0],order[1]]=[order[1],order[0]];
    }
    return {episode,timeline:order,images:order};
  }
  if(formatFor(c)==="timeline"){
    const pool=eligible(c);
    if(pool.length<3)throw new Error("Choose at least three eligible episodes.");
    const picks=weightedPicks(s,pool,3);
    const chronological=picks.slice().sort((a,b)=>EPISODES.indexOf(a)-EPISODES.indexOf(b));
    let order;
    if(secureChance(1,10))order=chronological.slice();
    else {
      order=shuffled(picks);
      if(order.every((id,i)=>id===chronological[i]))
        [order[0],order[1]]=[order[1],order[0]];
    }
    const items=order.map(episode=>imageEntry(episode,chooseFrames(episode,false,false,noEndTags(c))[0]));
    return {timeline:items,images:items};
  }
}
async function makeRound(db,s) {
  const c=s.config;
  if(c.challenge==="communityle"){
    const selected=await dailyEpisode(db,"communityle:"+s.date);
    s.current={episode:selected.episode,images:[imageEntry(selected.episode,selected.frame)]};
    return;
  }
  if(c.challenge==="daily"){
    const earlier=[];
    for(let i=0;i<s.answered;i++){
      const p=await db.prepare("SELECT episode FROM cg_daily WHERE key=?").bind("daily:"+s.date+":"+i).first();
      if(p)earlier.push(p.episode);
    }
    const selected=await dailyEpisode(db,"daily:"+s.date+":"+s.answered,earlier);
    s.current={episode:selected.episode,images:[imageEntry(selected.episode,selected.frame)]};
    return;
  }
  if(ordering(c)){s.current=makeOrderingRound(s);return;}
  const pool=eligible(c);
  const neverRepeat=c.challenge==="one110"||c.challenge==="custom"&&c.features.once;
  let episode;
  if(neverRepeat){
    const available=pool.filter(id=>!s.seen.includes(id));
    if(!available.length){s.finished=true;s.current=null;return;}
    episode=oneOf(available);
    s.seen.push(episode);
    rememberEpisodes(s,[episode]);
  }else{
    // All eligible episodes remain possible, including the immediately previous one.
    episode=weightedPicks(s,pool,1)[0];
  }
  s.previous=episode;
  const frames=chooseFrames(episode,threeEnabled(c),endTagsEnabled(c),noEndTags(c)).map(frame=>imageEntry(episode,frame));
  const solved=c.challenge==="custom"&&c.features.hideSolved
    ?new Set(s.history.filter(h=>h.correct).map(h=>h.episode)):null;
  const choices=fourEnabled(c)?shuffled([
    episode,...shuffled(pool.filter(id=>id!==episode&&(!solved||!solved.has(id)))).slice(0,3)
  ]):undefined;
  s.current={episode,images:frames,...(choices?{choices}:{})};
}
export function timelineSolution(s){
  return s.current.timeline.slice().sort((a,b)=>formatFor(s.config)==="episodeTimeline"?a.frame-b.frame:
    EPISODES.indexOf(a.episode)-EPISODES.indexOf(b.episode)||a.frame-b.frame)
    .map(im=>({token:im.token,episode:im.episode}));
}
// A null result denotes a malformed submission, as distinct from a wrong order.
export function correctOrdering(config,round,guess){
  const tokens=round.timeline.map(item=>item.token);
  if(!Array.isArray(guess)||guess.length!==tokens.length||
    new Set(guess).size!==tokens.length||!guess.every(token=>tokens.includes(token)))return null;
  if(!grouping(config)){
    return timelineSolution({config,current:round}).every((item,i)=>item.token===guess[i]);
  }
  const size=formatFor(config)==="endTagPairs"?2:4;
  const byToken=new Map(round.timeline.map(item=>[item.token,item]));
  for(let i=0;i<guess.length;i+=size){
    const group=guess.slice(i,i+size).map(token=>byToken.get(token));
    if(!group.every(item=>item.episode===group[0].episode)||
      (size===4&&!group.every((item,k)=>k===0||item.frame>group[k-1].frame)))return false;
  }
  return true;
}
export function publicState(s) {
  const current=s.current;
  const result={
    session:s.id,mode:s.mode,challenge:s.config.challenge,score:s.score,lives:s.lives,
    ...(s.ownerAccountId?{accountRun:true}:{}),
    answered:s.answered,finished:s.finished,awaitingNext:s.awaitingNext,
    lastCorrect:s.awaitingNext?s.history.at(-1)?.correct:null,stage:s.stage||1,
    history:s.config.challenge==="daily" ? s.history.map(h=>({
      id:h.episode,guess:h.guess,correct:h.correct,
      url:h.images[0]?imageUrl(s,h.images[0]):null
    })) : undefined,
    guesses:s.config.challenge==="communityle"?s.guesses.map(g=>({id:g.id,hints:g.hints})):undefined,
    solvedEpisodes:s.config.challenge==="custom"&&s.config.features.hideSolved
      ?s.history.filter(h=>h.correct).map(h=>h.episode):undefined
  };
  if(current){
    result.round={
      images:current.images.map(im=>imageUrl(s,im)),
      ...(formatFor(s.config)==="episodeTimeline"&&current.episodeHintShown
        ?{episodeHint:current.episode}:{}),
      ...(current.choices?{choices:current.choices}:{}),
      ...(current.timeline?{timeline:current.timeline.map(im=>({token:im.token,url:imageUrl(s,im)}))}:{})
    };
    if(s.finished||s.awaitingNext) {
      if(current.episode)result.revealedEpisode=current.episode;
      if(current.timeline)result.timelineSolution=timelineSolution(s);
    }
  }
  if(s.finished&&s.config.challenge==="communityle")result.revealedEpisode=current?.episode;
  return result;
}
export async function start(db,settings,resumeId,previousSessionId,accountId=null) {
  const config=configFrom(settings),date=berlinDate(),mode=keyFor(config,date);
  if(resumeId){
    const existing=await load(db,resumeId);
    if(existing?.mode===mode&&(!existing.state.ownerAccountId||existing.state.ownerAccountId===accountId)&&
      existing.state.config.challenge===config.challenge&&
      existing.state.mode===mode&&now()-existing.updated_at<7*86400e3&&
      // Completed regular games must never reopen as a new high-score offer
      // simply because the user visited or refreshed the website.
      (!existing.state.finished||config.challenge==="daily"||
        config.challenge==="communityle"||config.challenge==="one110"))
      return {...publicState(existing.state),submitted:existing.submitted===1};
  }
  const previous=await load(db,previousSessionId);
  let cooldown=[];
  if(previous&&now()-(previous.state.cooldownAt||previous.updated_at)<COOLDOWN_TIMEOUT){
    cooldown=recentFrom(previous.state);
    if(previous.state.finished&&previous.state.history?.at(-1)?.correct===false)cooldown=compressCooldown(cooldown);
  }
  const s={id:uuid(),config,date,mode,score:0,lives:config.challenge==="custom"?config.lives:1,
    answered:0,seen:[],previous:null,current:null,finished:false,awaitingNext:false,
    history:[],guesses:[],stage:1,cooldown,cooldownAt:now()};
  if(accountId)s.ownerAccountId=accountId;
  await makeRound(db,s);
  await db.prepare("INSERT INTO cg_sessions (id,mode,state,updated_at) VALUES (?,?,?,?)")
    .bind(s.id,mode,JSON.stringify(s),now()).run();
  // Small opportunistic batches prevent abandoned anonymous sessions from
  // consuming the free D1 storage quota indefinitely.
  if(secureChance(1,50)){
    try {await db.prepare("DELETE FROM cg_sessions WHERE id IN (SELECT id FROM cg_sessions WHERE updated_at<? ORDER BY updated_at LIMIT 200)")
      .bind(now()-30*86400e3).run();}catch(_){/* cleanup is best effort */}
  }
  return {...publicState(s),submitted:false};
}
export async function action(db,payload,accountId=null) {
  if(!payload||typeof payload!=="object")return json({error:"Invalid request."},400);
  if(payload.action==="start"){
    let result;
    try{result=await start(db,payload.settings,payload.resume,payload.previousSession,accountId);}catch(e){return json({error:e.message},400);}
    if(result.challenge==="one110"&&payload.one110Celebration){
      try{
        if(await claimOne110Celebration(db,accountId,payload.one110Celebration))result.one110Celebration=true;
      }catch(error){console.error("Could not check the One Life, 110 celebration",error);}
    }
    return json(result);
  }
  const row=await load(db,payload.session);
  if(!row)return json({error:"Session not found. Start a new game."},404);
  const s=row.state,c=s.config;
  if((c.challenge==="daily"||c.challenge==="communityle")&&s.date!==berlinDate())
    return json({error:"The daily puzzle has reset. Start today's game."},409);
  if(payload.action==="state")return json({...publicState(s),submitted:row.submitted===1});
  if(s.finished)return json({error:"This game is finished.",...publicState(s),submitted:row.submitted===1},409);
  if(payload.action==="episodeHint"){
    // Only reveal the episode's identity, never its internal scene order.
    if(formatFor(c)!=="episodeTimeline"||!s.current||s.awaitingNext)
      return json({error:"Episode hint is unavailable."},409);
    if(!s.current.episodeHintShown){
      s.current.episodeHintShown=true;
      if(!await persist(db,row))return json({error:"Please retry."},409);
    }
    return json({episode:s.current.episode});
  }
  if(payload.action==="reveal"){
    if(!revealEnabled(c)||s.awaitingNext||s.stage>=5)return json({error:"Cannot reveal now."},409);
    s.stage++;
    if(!await persist(db,row))return json({error:"Please retry."},409);
    return json({stage:s.stage});
  }
  if(payload.action==="next"){
    if(!s.awaitingNext)return json({error:"Complete the current round first."},409);
    s.awaitingNext=false;s.stage=1;
    await makeRound(db,s);
    if(!await persist(db,row))return json({error:"Please retry."},409);
    return json(publicState(s));
  }
  if(payload.action!=="guess")return json({error:"Unsupported action."},400);
  if(s.awaitingNext||!s.current)return json({error:"Complete or advance the current round first."},409);
  if(s.ownerAccountId&&s.ownerAccountId!==accountId)
    return json({error:"Start a new game after switching accounts.",restartGame:true},409);
  if(accountId&&!s.ownerAccountId)s.ownerAccountId=accountId;
  // Inactivity is measured from the last actual play, not a stale page view.
  if(s.cooldownAt&&now()-s.cooldownAt>=COOLDOWN_TIMEOUT)s.cooldown=[];
  s.cooldownAt=now();
  if(c.challenge==="communityle"){
    const guess=payload.guess;
    if(typeof guess!=="string"||!EPISODE_SET.has(guess)||s.guesses.some(g=>g.id===guess))
      return json({error:"Invalid or repeated episode."},400);
    const hints=wordleHint(guess,s.current.episode);
    s.guesses.push({id:guess,hints});
    const correct=guess===s.current.episode;
    if(correct||s.guesses.length>=6){
      s.finished=true;
      s.score=correct?7-s.guesses.length:0;
    }
    const profileGuess=accountId?{accountId,mode:soloStatMode(c),episode:s.current.episode,correct}:null;
    if(!await persist(db,row,profileGuess))return json({error:"Please retry."},409);
    return json({...publicState(s),correct,hints,
      ...(row.dailyBadgeUnlocked?{dailyBadgeUnlocked:true}:{}),
      ...(s.finished?{answer:s.current.episode}:{})});
  }
  let correct=false,guess=payload.guess;
  if(ordering(c)){
    correct=correctOrdering(s.config,s.current,guess);
    if(correct===null)return json({error:"Invalid timeline order."},400);
  } else {
    if(typeof guess!=="string"||!EPISODE_SET.has(guess)||
      c.challenge==="custom"&&!eligible(c).includes(guess)||
      c.challenge==="custom"&&c.features.hideSolved&&
        s.history.some(h=>h.correct&&h.episode===guess)||
      s.current.choices&&!s.current.choices.includes(guess))
      return json({error:"Invalid episode selection."},400);
    correct=guess===s.current.episode;
  }
  const completedEpisode=s.current.episode||null;
  s.answered++;
  s.history.push({episode:completedEpisode,images:s.current.images,
    guess,correct});
  if(correct) s.score+=c.challenge==="daily"?1:revealEnabled(c)?6-s.stage:1;
  if(c.challenge==="daily") {
    if(s.answered>=5)s.finished=true;
    else s.awaitingNext=true;
  }
  else if(c.challenge==="one110"&&s.answered>=EPISODES.length)s.finished=true;
  else if(c.challenge==="custom"&&c.features.once&&s.answered>=eligible(c).length)s.finished=true;
  else if(!correct){
    if(c.challenge==="custom"&&--s.lives>0)s.awaitingNext=true;
    else s.finished=true;
  } else if(!s.finished)s.awaitingNext=true;
  // Normal correct answers can select the next frame in the SAME API call.
  // Timeline and incorrect guesses retain their deliberate reveal/Next step.
  let autoAdvanced=false;
  if(payload.autoNext===true&&correct&&s.awaitingNext&&!ordering(c)){
    s.awaitingNext=false;s.stage=1;
    await makeRound(db,s);
    autoAdvanced=true;
  }
  const profileGuess=accountId
    ?{accountId,mode:soloStatMode(c),episode:ordering(c)?null:completedEpisode,correct}:null;
  const badges=c.challenge==="daily"?[]:trackProfileStreak(s,accountId,correct);
  const saveHighScore=Boolean(accountId&&s.ownerAccountId===accountId&&correct&&c.challenge!=="daily");
  if(!await persist(db,row,profileGuess,badges.length?{accountId,badges}:null,saveHighScore))
    return json({error:"Please retry."},409);
  return json({...publicState(s),correct,answer:completedEpisode,autoAdvanced,
    ...(row.dailyBadgeUnlocked?{dailyBadgeUnlocked:true}:{}),
    ...(saveHighScore?{accountScore:s.score}:{}),
    ...(s.current.timeline?{timelineSolution:timelineSolution(s)}:{})});
}
