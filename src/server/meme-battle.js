import {EPISODES,secureRandomInt} from "./engine.js";
import {COMMUNITY_FRAME_NUMBERS} from "./frames.js";

export class MemeError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const check=(value,message,status=400)=>{if(!value)throw new MemeError(message,status);};
const players=s=>s.players.filter(p=>!p.left);
const hasText=draft=>draft?.captions.some(text=>text.top.trim()||text.bottom.trim());
function frames(count){
  const pool=EPISODES.slice(),result=[];
  for(let i=0;i<count;i++){
    const index=secureRandomInt(pool.length),episode=pool.splice(index,1)[0];
    const list=COMMUNITY_FRAME_NUMBERS[episode];
    result.push({token:crypto.randomUUID(),episode,frame:list[secureRandomInt(list.length)]});
  }
  return result;
}
export function beginMemeRound(s,at){
  const number=(s.meme?.number||0)+1,images=frames(s.settings.memeFrames);
  s.sequence.push(...images);
  s.meme={id:crypto.randomUUID(),number,phase:"create",startsAt:at+3000,
    endsAt:at+3000+s.settings.captionTime*1000,frames:images,drafts:{},submitted:[],entries:[],ballots:{},done:[],points:{}};
}
function score(s,at){
  const m=s.meme;
  if(m.phase!=="vote")return;
  for(const entry of m.entries){
    const owner=players(s).find(p=>p.id===entry.author);
    if(!owner){m.points[entry.id]=0;continue;}
    const voters=players(s).filter(p=>p.id!==owner.id);
    const total=voters.reduce((sum,p)=>sum+(m.ballots[p.id]?.[entry.id]||0),0);
    const points=voters.length?Math.round(1000*total/voters.length):0;
    owner.score+=points;m.points[entry.id]=points;
  }
  m.phase="review";m.endsAt=at+8000;
}
function voting(s,at){
  const m=s.meme;
  m.entries=players(s).filter(p=>hasText(m.drafts[p.id])).map(p=>({id:crypto.randomUUID(),author:p.id,...m.drafts[p.id]}));
  for(let i=m.entries.length-1;i>0;i--){const j=secureRandomInt(i+1);[m.entries[i],m.entries[j]]=[m.entries[j],m.entries[i]];}
  m.phase="vote";m.startsAt=at;m.endsAt=at+Math.max(30,m.entries.length*15)*1000;
  if(!m.entries.length)score(s,at);
}
export function tickMeme(s,at,finish){
  const m=s.meme;
  if(!m)return false;
  const allReady=m.phase==="create"?at>=m.startsAt&&players(s).every(p=>m.submitted.includes(p.id))
    :m.phase==="vote"&&players(s).every(p=>m.done.includes(p.id));
  if(at<m.endsAt&&!allReady)return false;
  if(m.phase==="create")voting(s,at);
  else if(m.phase==="vote")score(s,at);
  else if(m.number>=s.settings.memeRounds)finish(s,at);
  else beginMemeRound(s,at);
  return true;
}
function draftFrom(input,count){
  check(["impact","bars"].includes(input.style),"Choose a valid caption style.");
  check(Array.isArray(input.captions)&&input.captions.length===count,"Add captions for each panel.");
  const captions=input.captions.map(text=>{
    check(text&&typeof text.top==="string"&&typeof text.bottom==="string"&&text.top.length<=180&&text.bottom.length<=180,"Each caption can contain at most 180 characters.");
    return {top:text.top,bottom:text.bottom};
  });
  return {captions,style:input.style};
}
export function memeAction(s,p,input,at){
  const m=s.meme;
  check(s.phase==="playing"&&m,"The meme game is not running.",409);
  check(input.match===s.match&&input.round===m.id,"That meme round has already ended.",409);
  if(input.action==="meme-draft"||input.action==="meme-submit"){
    check(m.phase==="create"&&at>=m.startsAt&&at<m.endsAt,"The creation time has ended.",409);
    check(!m.submitted.includes(p.id),"Your meme is already submitted.",409);
    const draft=draftFrom(input,s.settings.memeFrames);
    if(input.action==="meme-submit")check(hasText(draft),"Add at least one caption before submitting.");
    m.drafts[p.id]=draft;
    if(input.action==="meme-submit")m.submitted.push(p.id);
    if(players(s).every(p=>m.submitted.includes(p.id)))voting(s,at);
  }else{
    check(m.phase==="vote"&&at<m.endsAt,"Voting has ended.",409);
    check(!m.done.includes(p.id),"Your votes are already submitted.",409);
    if(input.action==="meme-vote"){
      const entry=m.entries.find(entry=>entry.id===input.meme);
      check(entry,"That meme is not in this round.");
      check(entry.author!==p.id,"You cannot vote for your own meme.",403);
      check([-1,0,1].includes(input.value),"Choose Like, Neutral or Dislike.");
      (m.ballots[p.id]??={})[entry.id]=input.value;
    }else if(input.action==="meme-vote-done")m.done.push(p.id);
    else throw new MemeError("Invalid meme action.");
    if(players(s).every(p=>m.done.includes(p.id)))score(s,at);
  }
}
export function publicMeme(s,p){
  const m=s.meme;
  if(!m)return null;
  const reveal=m.phase==="review";
  return {id:m.id,number:m.number,total:s.settings.memeRounds,phase:m.phase,startsAt:m.startsAt,endsAt:m.endsAt,
    frames:m.frames.map(frame=>({token:frame.token,image:"/api/multiplayer/frame/"+s.code+"/"+frame.token})),
    own:m.drafts[p.id]||{captions:Array.from({length:s.settings.memeFrames},()=>({top:"",bottom:""})),style:"impact"},
    submitted:m.submitted.includes(p.id),submittedCount:m.submitted.filter(id=>players(s).some(p=>p.id===id)).length,
    playerCount:players(s).length,voted:m.done.includes(p.id),votes:m.ballots[p.id]||{},
    entries:m.phase==="create"?[]:m.entries.map(entry=>({id:entry.id,captions:entry.captions,style:entry.style,mine:entry.author===p.id,
      ...(reveal?{author:s.players.find(p=>p.id===entry.author)?.name||"Player",points:m.points[entry.id]||0}:{})}))};
}
