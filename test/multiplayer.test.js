import test from "node:test";
import assert from "node:assert/strict";
import {database} from "./helpers/d1-sqlite.js";
import {multiplayerAction,loadRoom,allowedFrame} from "../src/server/multiplayer.js";
import {onRequest as multiplayerApi} from "../functions/api/multiplayer.js";
import {onRequestGet as multiplayerFrame} from "../functions/api/multiplayer/frame/[room]/[token].js";
import {timelineSolution} from "../src/server/engine.js";

const BASE=Date.now();
async function call(db,input,at=BASE){
  const response=await multiplayerAction(db,input,at);
  return {status:response.status,...await response.json()};
}
async function lobby(mode="speed",settings){
  const db=database();
  const a=await call(db,{action:"create",name:"Host",mode,settings});
  assert.equal(a.status,200);
  const b=await call(db,{action:"join",code:a.room.code,name:"Guest"});
  assert.equal(b.status,200);
  const host={code:a.room.code,token:a.credentials.token},guest={code:a.room.code,token:b.credentials.token};
  return {db,host,guest,created:a,joined:b};
}
const hidden=async(db,code,at=BASE)=>(await loadRoom(db,code,at)).state;
async function playing(mode="speed",settings){
  const h=await lobby(mode,settings);
  const started=await call(h.db,{...h.host,action:"start"});
  assert.equal(started.status,200);
  return {...h,started,at:started.room.startsAt};
}

test("Advanced Speed settings filter the season, enforce Four Choices and score the player's reveal stage",async()=>{
  const {db,host,guest,at}=await playing("speed",{
    rounds:1,guess:{seasons:[6],features:{four:true,three:true,noEndTags:true,reveal:true}}
  });
  const a=await call(db,{...host,action:"state"},at),b=await call(db,{...guest,action:"state"},at);
  const state=await hidden(db,host.code,at),first=state.sequence[0];
  assert.ok(state.sequence.every(frame=>frame.episode.startsWith("S06")));
  assert.equal(first.additional.length,2);
  assert.equal(new Set([first.frame,...first.additional.map(frame=>frame.frame)]).size,3);
  assert.ok(first.additional.every(frame=>allowedFrame(state,frame.token,at)?.episode===first.episode));
  assert.equal(a.round.choices.length,4);
  assert.deepEqual(a.round.choices,b.round.choices);
  assert.ok(a.round.choices.every(answer=>answer.startsWith("S06")));
  assert.ok(a.round.choices.includes(first.episode));
  assert.equal(a.round.images.length,3);
  assert.equal(a.prefetch[0].images.length,3);
  assert.equal(a.prefetch[0].choices,undefined);
  const answer={match:state.match,round:first.token};
  const unlisted=state.sequence.find(round=>!a.round.choices.includes(round.episode)).episode;
  assert.equal((await call(db,{...host,...answer,action:"guess",guess:unlisted},at)).status,400);
  const revealed=await call(db,{...host,...answer,action:"reveal",stage:1},at);
  assert.equal(revealed.round.stage,2);
  assert.equal((await call(db,{...guest,action:"state"},at)).round.stage,1);
  const results=await Promise.all([host,guest].map(player=>
    call(db,{...player,...answer,action:"guess",guess:first.episode},at)));
  const winner=results.findIndex(result=>result.outcome?.correct);
  assert.ok(winner>=0);
  assert.equal(results.filter(result=>result.outcome?.correct).length,1);
  assert.equal(results[winner].room.players.reduce((sum,p)=>sum+p.score,0),winner===0?4:5);
  assert.equal(results[winner].room.phase,"finished");
});

test("All Custom Game order and matching formats play as timed multiplayer challenges",async()=>{
  for(const [format,count] of [["timeline",3],["episodeTimeline",3],["endTagPairs",8],["episodeGroups",12]]){
    const {db,host,guest,at}=await playing("timeAttack",{guess:{format,seasons:[4]}});
    const a=await call(db,{...host,action:"state"},at),b=await call(db,{...guest,action:"state"},at);
    const state=await hidden(db,host.code,at),first=state.sequence[0];
    assert.equal(a.round.timeline.length,count);
    assert.deepEqual(a.round,b.round);
    assert.ok(first.timeline.every(frame=>frame.episode.startsWith("S04")));
    assert.ok(!JSON.stringify(a.round).includes("S04E"));
    const order=timelineSolution({config:state.settings.guess,current:first}).map(frame=>frame.token);
    const action={...host,action:"guess",match:state.match,round:first.token};
    assert.equal((await call(db,{...action,guess:order.map(()=>order[0])},at)).status,400);
    const won=await call(db,{...action,guess:order},at);
    assert.equal(won.outcome.correct,true);
    assert.equal(won.round.number,2);
    assert.equal((await call(db,{...guest,action:"state"},at)).round.number,1);
  }
});

test("Survival resolves simultaneous submissions early and reveals the completed ordering round once",async()=>{
  const {db,host,guest,at}=await playing("survival",{survivalLives:2,survivalTime:7,guess:{format:"episodeTimeline",seasons:[2]}});
  const state=await hidden(db,host.code,at),first=state.sequence[0];
  const action={action:"guess",match:state.match,round:first.token};
  const solution=timelineSolution({config:state.settings.guess,current:first}).map(frame=>frame.token);
  const submissions=await Promise.all([
    call(db,{...host,...action,guess:solution},at),
    call(db,{...guest,...action,guess:solution.slice().reverse()},at)
  ]);
  assert.ok(submissions.every(result=>result.status===200));
  assert.equal(submissions.filter(result=>result.room.last?.number===1).length,1);
  const next=await call(db,{...host,action:"state"},at+1);
  assert.equal(next.room.phase,"playing");
  assert.equal(next.room.last.number,1);
  assert.equal(next.room.nextAt,at+3000);
  assert.equal(next.room.roundEndsAt,next.room.nextAt+7000);
  assert.equal(next.pendingRound.number,2);
  assert.deepEqual(next.room.survivalHistory.map(({number,order,correctPlayers,timeline})=>
    ({number,order,correctPlayers,tokens:timeline.map(frame=>frame.token)})),[
    {number:1,order:next.room.last.order,correctPlayers:["Host"],tokens:first.timeline.map(frame=>frame.token)}
  ]);
  assert.equal((await call(db,{...guest,...action,guess:solution},next.room.nextAt)).notice,"That round has already ended.");
  assert.equal(next.room.players.find(player=>player.id===next.me.id).lives,2);
  assert.equal(next.room.players.find(player=>player.id!==next.me.id).lives,1);
});

test("Every episode once finishes a short season without refilling the sequence",async()=>{
  const {db,host,guest,at}=await playing("timeAttack",{guess:{seasons:[6],features:{once:true,four:true,hideSolved:true}}});
  const state=await hidden(db,host.code,at);
  const sequence=state.sequence;
  assert.equal(sequence.length,13);
  assert.equal(new Set(sequence.map(frame=>frame.episode)).size,13);
  for(const [i,frame] of sequence.entries()){
    const result=await call(db,{...host,action:"guess",match:state.match,round:frame.token,guess:frame.episode},at+i);
    assert.equal(result.outcome.correct,true);
    assert.ok(!result.round?.choices.some(id=>result.me.solved.includes(id)));
  }
  const waiting=await call(db,{...host,action:"state"},at+14);
  assert.equal(waiting.me.done,true);
  assert.equal(waiting.room.phase,"playing");
  for(const [i,frame] of sequence.entries()){
    const result=await call(db,{...guest,action:"guess",match:state.match,round:frame.token,guess:frame.episode},at+20+i);
    assert.equal(result.outcome.correct,true);
  }
  assert.equal((await call(db,{...host,action:"state"},at+34)).room.phase,"finished");
});

test("Lobby creation/joining authenticates private seats and never publishes their credentials",async()=>{
  const {db,host,guest,created}=await lobby();
  assert.match(host.code,/^[A-HJ-NP-Z2-9]{6}$/);
  assert.notEqual(host.token,guest.token);
  const state=await call(db,{...host,action:"state"});
  assert.equal(state.room.players.length,2);
  const serialized=JSON.stringify(state);
  for(const secret of [host.token,guest.token])assert.ok(!serialized.includes(secret));
  assert.equal(state.round,null);
  assert.ok(!serialized.includes('"sequence"'));
  assert.equal((await call(db,{code:host.code,token:crypto.randomUUID(),action:"state"})).status,403);
  assert.equal((await call(db,{...guest,action:"start"})).status,403);
  assert.equal((await call(db,{...guest,action:"mode",mode:"timeAttack"})).status,403);
  assert.equal((await call(db,{...guest,action:"settings",mode:"timeAttack",settings:{duration:120}})).status,403);
  assert.equal((await call(db,{...guest,action:"reset"})).status,403);
  assert.equal((await call(db,{action:"join",code:host.code,name:"host"})).status,409);
  assert.equal((await call(db,{action:"join",code:host.code,name:"<script>"})).status,400);
  assert.equal((await call(db,{action:"create",mode:"fake",name:"Player"})).status,400);
  assert.equal((await call(db,{action:"create",mode:"speed",name:"x".repeat(65)})).status,400);
  assert.equal(created.room.phase,"waiting");
});

test("Concurrent joins retain all eight seats and reject a ninth without lost players",async()=>{
  const db=database(),owner=await call(db,{action:"create",name:"Host",mode:"speed"});
  const code=owner.room.code;
  const joined=await Promise.all(Array.from({length:7},(_,i)=>call(db,{action:"join",code,name:"Player "+i})));
  assert.ok(joined.every(x=>x.status===200));
  const state=await hidden(db,code);
  assert.equal(state.players.length,8);assert.equal(new Set(state.players.map(p=>p.id)).size,8);
  assert.equal((await call(db,{action:"join",code,name:"Ninth"})).status,409);
});

test("Only a host with two connected players can start; countdown buffers images but rejects early answers",async()=>{
  const db=database(),a=await call(db,{action:"create",name:"Host",mode:"speed"});
  const auth={code:a.room.code,token:a.credentials.token};
  assert.equal((await call(db,{...auth,action:"start"})).status,400);
  await call(db,{action:"join",code:auth.code,name:"Guest"});
  const started=await call(db,{...auth,action:"start"});
  assert.equal(started.round,null);
  const s=await hidden(db,auth.code),frame=s.sequence[0];
  assert.equal(started.pendingRound.token,frame.token);
  assert.equal(started.prefetch.length,5);
  assert.equal(allowedFrame(s,frame.token,BASE)?.token,frame.token);
  assert.equal((await call(db,{...auth,action:"guess",match:s.match,round:frame.token,guess:frame.episode},BASE+1000)).status,409);
  assert.equal((await call(db,{action:"join",code:auth.code,name:"Late"})).status,409);
});

test("Speed shows the same protected frame; simultaneous correct answers award one point only",async()=>{
  const {db,host,guest,at}=await playing();
  const a=await call(db,{...host,action:"state"},at),b=await call(db,{...guest,action:"state"},at);
  assert.equal(a.round.token,b.round.token);assert.equal(a.round.image,b.round.image);
  assert.doesNotMatch(a.round.image,/S\d\dE\d\d/);
  const s=await hidden(db,host.code,at),first=s.sequence[0];
  assert.ok(!JSON.stringify(a).includes(first.episode));
  const results=await Promise.all([host,guest].map(auth=>call(db,{...auth,action:"guess",match:s.match,round:first.token,guess:first.episode},at+100)));
  assert.equal(results.filter(x=>x.outcome?.correct).length,1);
  const after=await hidden(db,host.code,at+100);
  assert.equal(after.players.reduce((n,p)=>n+p.score,0),1);assert.equal(after.index,1);
  assert.equal((await call(db,{...host,action:"state"},at+200)).round,null);
  assert.equal(allowedFrame(after,after.sequence[1].token,at+200)?.token,after.sequence[1].token);
  const next=await call(db,{...guest,action:"state"},at+1700);
  assert.equal(next.round.token,after.sequence[1].token);
  assert.equal(allowedFrame(after,after.sequence[7].token,at+1700),null);
});

test("Speed wrong answers apply a server lock without revealing the answer; first to 10 wins",async()=>{
  const {db,host,guest,at}=await playing();
  let s=await hidden(db,host.code,at),first=s.sequence[0];
  const wrong=s.sequence[1].episode;
  const result=await call(db,{...host,action:"guess",match:s.match,round:first.token,guess:wrong},at);
  assert.equal(result.outcome.correct,false);assert.equal(result.outcome.answer,undefined);
  assert.equal(result.me.cooldownUntil,at+3000);
  assert.equal((await call(db,{...host,action:"guess",match:s.match,round:first.token,guess:first.episode},at+100)).status,429);
  let t=at+3100;
  for(let i=0;i<10;i++){
    s=await hidden(db,host.code,t);
    const frame=s.sequence[s.index];
    const response=await call(db,{...guest,action:"guess",match:s.match,round:frame.token,guess:frame.episode},t);
    assert.equal(response.status,200);assert.equal(response.outcome.correct,true);
    if(i<9)assert.equal(response.room.phase,"playing");
    else{assert.equal(response.room.phase,"finished");assert.deepEqual(response.room.winners,[response.me.id]);}
    t+=1600;
  }
  const before=await hidden(db,host.code,t);
  assert.equal((await call(db,{...host,action:"guess",match:before.match,round:before.sequence[before.index].token,guess:wrong},t)).status,409);
});

test("An unsolved Speed round times out, reveals only that answer, and continues",async()=>{
  const {db,host,at}=await playing();
  const before=await hidden(db,host.code,at);
  const timed=await call(db,{...host,action:"state"},at+25000);
  assert.equal(timed.room.last.answer,before.sequence[0].episode);assert.equal(timed.round,null);
  const next=await call(db,{...host,action:"state"},at+26600);
  assert.equal(next.round.number,2);assert.equal(next.room.players[0].score,0);
});

test("Time Attack has a shared sequence but independent progress; stale guesses cannot score twice",async()=>{
  const {db,host,guest,at}=await playing("timeAttack");
  const s=await hidden(db,host.code,at),first=s.sequence[0];
  const one=await call(db,{...host,action:"guess",match:s.match,round:first.token,guess:first.episode},at+100);
  assert.equal(one.outcome.correct,true);assert.equal(one.round.number,2);
  const other=await call(db,{...guest,action:"state"},at+200);
  assert.equal(other.round.token,first.token);assert.equal(other.round.number,1);
  const repeat=await call(db,{...host,action:"guess",match:s.match,round:first.token,guess:first.episode},at+300);
  assert.equal(repeat.notice,"That round has already ended.");
  assert.equal(repeat.room.players.find(p=>p.id===one.me.id).score,1);
  const skip=await call(db,{...guest,action:"skip",match:s.match,round:first.token},at+400);
  assert.equal(skip.outcome.skipped,true);assert.equal(skip.outcome.answer,first.episode);
  assert.equal(skip.round.token,one.round.token);assert.equal(skip.me.cooldownUntil,at+3400);
  const wrong=await call(db,{...host,action:"guess",match:s.match,round:s.sequence[1].token,guess:first.episode},at+500);
  assert.equal(wrong.outcome.correct,false);assert.equal(wrong.round.number,3);
  assert.equal(wrong.room.players.find(p=>p.id===one.me.id).score,1);
});

test("Both modes expose exactly five upcoming opaque images, no solutions, and reject guessing a future image",async()=>{
  for(const mode of ["speed","timeAttack"]){
    const {db,host,at}=await playing(mode);
    const response=await call(db,{...host,action:"state"},at);
    const s=await hidden(db,host.code,at);
    assert.equal(response.prefetch.length,5);
    assert.deepEqual(response.prefetch.map(frame=>frame.token),s.sequence.slice(1,6).map(frame=>frame.token));
    for(const frame of [response.round,...response.prefetch]){
      assert.deepEqual(Object.keys(frame).sort(),["image","number","token"]);
      assert.doesNotMatch(frame.image,/S\d\dE\d\d/);
    }
    for(const frame of s.sequence.slice(0,6))assert.ok(!JSON.stringify(response).includes(frame.episode));
    assert.equal(allowedFrame(s,s.sequence[5].token,at)?.token,s.sequence[5].token);
    assert.equal(allowedFrame(s,s.sequence[6].token,at),null);
    const future=await call(db,{...host,action:"guess",match:s.match,round:s.sequence[1].token,guess:s.sequence[1].episode},at);
    assert.equal(future.outcome,undefined);assert.equal(future.round.token,s.sequence[0].token);
    assert.ok(future.room.players.every(p=>p.score===0));
  }
});

test("Time Attack ends at the server deadline, freezes points, and supports a host-controlled rematch",async()=>{
  const {db,host,guest,at}=await playing("timeAttack");
  const s=await hidden(db,host.code,at),frame=s.sequence[0];
  await call(db,{...host,action:"guess",match:s.match,round:frame.token,guess:frame.episode},at+89999);
  const late=await call(db,{...guest,action:"guess",match:s.match,round:frame.token,guess:frame.episode},at+90000);
  assert.equal(late.status,409);
  const final=await call(db,{...guest,action:"state"},at+90001);
  assert.equal(final.room.phase,"finished");assert.equal(final.round,null);
  assert.equal(final.room.players.find(p=>p.id===final.me.id).score,0);
  // Keep the host connected before requesting the rematch.
  await call(db,{...host,action:"state"},at+90002);
  const room=await hidden(db,host.code,at+90002);
  const hostAuth=room.host===s.players[0].id?host:guest;
  const restored=await call(db,{...hostAuth,action:"reset"},at+90003);
  assert.equal(restored.room.phase,"waiting");assert.ok(restored.room.players.every(p=>p.score===0));
  const newGame=await call(db,{...hostAuth,action:"start"},at+90004);
  assert.equal(newGame.status,200);assert.notEqual(newGame.room.match,s.match);
  const replay=await call(db,{...host,action:"guess",match:s.match,round:frame.token,guess:frame.episode},newGame.room.startsAt);
  assert.equal(replay.outcome,undefined);assert.ok(replay.room.players.every(p=>p.score===0));
});

test("Refresh resumes the same player; host departure transfers ownership and does not duplicate seats",async()=>{
  const {db,host,guest}=await lobby();
  const resume=await call(db,{...guest,action:"join",name:"Guest"});
  assert.equal(resume.room.players.length,2);
  await call(db,{...host,action:"leave"});
  const state=await call(db,{...guest,action:"state"});
  assert.equal(state.room.host,state.me.id);
  assert.equal((await call(db,{...host,action:"state"})).status,403);
  assert.equal((await call(db,{...guest,action:"mode",mode:"timeAttack"})).room.mode,"timeAttack");
  await call(db,{...guest,action:"leave"});
  assert.equal((await call(db,{action:"join",code:host.code,name:"Late"})).status,410);
});

test("An abandoned host is replaced, disconnected seats expire, and old lobbies stop accepting requests",async()=>{
  const {db,host,guest}=await lobby();
  const state=await call(db,{...guest,action:"state"},BASE+61000);
  assert.equal(state.room.host,state.me.id);
  const fresh=await call(db,{action:"join",code:host.code,name:"New"},BASE+121000);
  assert.equal(fresh.status,200);assert.equal(fresh.room.players.length,2);
  assert.equal((await call(db,{...guest,action:"state"},BASE+3*60*60*1000)).status,404);
});

test("Multiplayer API rejects missing infrastructure, malformed requests, and unsupported methods",async()=>{
  const db=database();
  const send=(body,method="POST",env={DB:db})=>multiplayerApi({env,request:new Request("https://example.test/api/multiplayer",{
    method,headers:{"content-type":"application/json"},...(method==="POST"?{body}: {})})});
  assert.equal((await send("{}","POST",{})).status,503);
  assert.equal((await send("","GET")).status,405);
  assert.equal((await send("{" )).status,400);
  assert.equal((await send("null")).status,400);
  const created=await send(JSON.stringify({action:"create",name:"Host",mode:"speed"}));
  assert.equal(created.status,200);
});

test("Frame endpoint serves the current image and five buffered images through the secure image pipeline",async()=>{
  const {db,host,at}=await playing();
  const s=await hidden(db,host.code,at),frame=s.sequence[0],future=s.sequence[6];
  // Frame route uses the actual clock; move the saved countdown into the past.
  s.startsAt=Date.now()-1000;s.nextAt=s.startsAt;s.roundEndsAt=Date.now()+25000;
  await db.prepare("UPDATE cg_mp_rooms SET state=?,version=version+1,updated_at=? WHERE code=? AND version=?")
    .bind(JSON.stringify(s),Date.now(),host.code,(await loadRoom(db,host.code,at)).version).run();
  const env={DB:db,FRAME_SOURCE:"r2",FRAME_SECURITY_REQUIRED:"true",
    FRAME_BUCKET:{async get(key){assert.match(key,new RegExp(frame.episode));return {body:new Uint8Array([1,2,3])};}},
    FRAME_ENCODER:{async fetch(){return new Response(new Uint8Array([4,5,6]),{headers:{"content-type":"image/webp"}});}}};
  const request=new Request("https://example.test/api/multiplayer/frame/"+host.code+"/"+frame.token);
  const valid=await multiplayerFrame({params:{room:host.code,token:frame.token},env,request});
  assert.equal(valid.status,200);assert.equal(valid.headers.get("content-type"),"image/webp");
  assert.equal((await multiplayerFrame({params:{room:host.code,token:future.token},env,request})).status,404);
  assert.equal((await multiplayerFrame({params:{room:host.code,token:"bad"},env,request})).status,404);
});

test("Lobby settings are validated, shared with guests, and keep existing defaults",async()=>{
  const {db,host,created,joined}=await lobby("speed",{winCondition:"rounds",rounds:7});
  assert.equal(created.room.settings.winCondition,"rounds");assert.equal(created.room.settings.rounds,7);
  assert.deepEqual(joined.room.settings,created.room.settings);
  const invalid=[{winCondition:"fake"},{rounds:0},{rounds:101},{rounds:2.5},{targetScore:-1},{targetScore:101},{duration:14},{duration:601},{survivalLives:0},{survivalTime:121}];
  for(const settings of invalid)assert.equal((await call(db,{action:"create",mode:"speed",name:"Host",settings})).status,400);
  const state=await hidden(db,host.code);delete state.settings;
  const row=await loadRoom(db,host.code);
  await db.prepare("UPDATE cg_mp_rooms SET state=?,version=version+1,updated_at=? WHERE code=? AND version=?")
    .bind(JSON.stringify(state),BASE,host.code,row.version).run();
  const old=await call(db,{...host,action:"state"});
  assert.deepEqual(old.room.settings,{winCondition:"rounds",targetScore:10,rounds:10,duration:90,wrongGuessLock:3,survivalLives:3,survivalTime:15,memeRounds:3,captionTime:90,memeFrames:1,sameMemeFrames:false,memeReroll:false,memeRerollLimit:3,drawingRounds:3,drawingTime:60,decreasingTime:false});
});

test("A custom Speed points goal ends exactly when that goal is reached",async()=>{
  const {db,host,at}=await playing("speed",{winCondition:"points",targetScore:3});
  for(let i=0;i<3;i++){
    const s=await hidden(db,host.code,at+i*600),frame=s.sequence[s.index];
    const response=await call(db,{...host,action:"guess",match:s.match,round:frame.token,guess:frame.episode},at+i*600);
    assert.equal(response.room.players.find(p=>p.id===response.me.id).score,i+1);
    assert.equal(response.room.phase,i===2?"finished":"playing");
  }
});

test("Fixed-round Speed counts solved and timed-out rounds, chooses the best score, and supports draws",async()=>{
  const h=await playing("speed",{winCondition:"rounds",rounds:3});
  for(let i=0;i<3;i++){
    const s=await hidden(h.db,h.host.code,h.at+i*600),frame=s.sequence[s.index];
    const auth=i===1?h.guest:h.host;
    const response=await call(h.db,{...auth,action:"guess",match:s.match,round:frame.token,guess:frame.episode},h.at+i*600);
    assert.equal(response.room.phase,i===2?"finished":"playing");
    if(i===2)assert.deepEqual(response.room.winners,[s.players[0].id]);
  }
  const timed=await playing("speed",{winCondition:"rounds",rounds:1});
  const end=await call(timed.db,{...timed.host,action:"state"},timed.at+25000);
  assert.equal(end.room.phase,"finished");assert.equal(end.room.winners.length,2);
  assert.deepEqual(end.prefetch,[]);
});

test("Time Attack uses the configured duration and ignores later answers",async()=>{
  const {db,host,guest,at,started}=await playing("timeAttack",{duration:30});
  assert.equal(started.room.endsAt-started.room.startsAt,30000);
  const s=await hidden(db,host.code,at),frame=s.sequence[0];
  const score=await call(db,{...host,action:"guess",match:s.match,round:frame.token,guess:frame.episode},at+29999);
  assert.equal(score.outcome.correct,true);
  assert.equal((await call(db,{...guest,action:"guess",match:s.match,round:frame.token,guess:frame.episode},at+30000)).status,409);
  const end=await call(db,{...host,action:"state"},at+30001);
  assert.equal(end.room.phase,"finished");assert.deepEqual(end.room.winners,[end.me.id]);
});

test("Larger points goals keep the five-image buffer across the original 110-image sequence",async()=>{
  const {db,host,guest,at}=await playing("speed",{winCondition:"points",targetScore:75});
  for(let i=0;i<149;i++){
    const time=at+i*600,s=await hidden(db,host.code,time),frame=s.sequence[s.index];
    assert.ok(frame);
    const response=await call(db,{...(i%2?guest:host),action:"guess",match:s.match,round:frame.token,guess:frame.episode},time);
    assert.equal(response.status,200);
    assert.equal(response.room.phase,i===148?"finished":"playing");
    if(i<148)assert.equal(response.prefetch.length,5);
  }
});

test("Speed clears wrong-answer locks when another player wins or the round times out",async()=>{
  for(const timeout of [false,true]){
    const {db,host,guest,at}=await playing();
    const s=await hidden(db,host.code,at),first=s.sequence[0];
    const t=timeout?at+24900:at+100;
    const wrong=await call(db,{...host,action:"guess",match:s.match,round:first.token,guess:s.sequence[1].episode},t);
    assert.equal(wrong.me.cooldownUntil,t+3000);
    const nextAt=timeout?at+25000:t+100;
    if(timeout)await call(db,{...guest,action:"state"},nextAt);
    else await call(db,{...guest,action:"guess",match:s.match,round:first.token,guess:first.episode},nextAt);
    const next=await call(db,{...host,action:"state"},nextAt+500);
    assert.equal(next.me.cooldownUntil,0);
    assert.equal(next.round.number,2);
    const answer=await call(db,{...host,action:"guess",match:s.match,round:next.round.token,guess:s.sequence[1].episode},nextAt+501);
    assert.equal(answer.outcome.correct,true);
  }
});

test("Speed defaults to fixed rounds and reports only completed rounds in order",async()=>{
  const {db,host,guest,at,started}=await playing();
  assert.equal(started.room.settings.winCondition,"rounds");
  assert.equal(started.room.settings.rounds,10);
  assert.deepEqual(started.room.speedHistory,[]);
  const s=await hidden(db,host.code,at);
  const first=s.sequence[0],second=s.sequence[1];
  const won=await call(db,{...host,action:"guess",match:s.match,round:first.token,guess:first.episode},at);
  assert.deepEqual(won.room.speedHistory,[{number:1,episode:first.episode,winner:won.me.id,winnerName:"Host",frame:{token:first.token,image:"/api/multiplayer/frame/"+host.code+"/"+first.token,number:1}}]);
  const guestView=await call(db,{...guest,action:"state"},at+500);
  assert.deepEqual(guestView.room.speedHistory,won.room.speedHistory);
  assert.ok(!JSON.stringify(guestView).includes(second.episode));
  const timeout=await call(db,{...guest,action:"state"},at+25500);
  assert.deepEqual(timeout.room.speedHistory[1],{number:2,episode:second.episode,winner:null,winnerName:null,frame:{token:second.token,image:"/api/multiplayer/frame/"+host.code+"/"+second.token,number:2}});
  assert.equal(timeout.room.speedHistory.length,2);
  assert.equal(allowedFrame(await hidden(db,host.code,at+25500),first.token,at+25500)?.frame,first.frame);
});

test("Survival uses shared rounds, conceals guesses until the deadline and gives a life advantage to correct guesses",async()=>{
  const {db,host,guest,at,started}=await playing("survival");
  assert.equal(started.room.settings.survivalLives,3);
  assert.equal(started.room.roundEndsAt-at,15000);
  const first=(await hidden(db,host.code,at)).sequence[0];
  const submit={action:"guess",match:started.room.match,round:first.token,guess:first.episode};
  const submitted=await call(db,{...host,...submit},at+100);
  assert.equal(submitted.me.submitted,true);
  assert.equal(submitted.outcome,undefined);
  assert.equal(submitted.room.last,null);
  assert.deepEqual(submitted.room.survivalHistory,[]);
  assert.ok(!JSON.stringify(submitted).includes(first.episode));
  assert.equal((await call(db,{...host,...submit},at+101)).status,409);
  const other=await call(db,{...guest,action:"state"},at+102);
  assert.equal(other.round.token,first.token);
  assert.equal(other.me.submitted,false);
  const reveal=await call(db,{...guest,action:"state"},at+15000);
  assert.equal(reveal.room.last.answer,first.episode);
  assert.deepEqual(reveal.room.players.map(p=>p.lives),[3,2]);
  assert.equal(reveal.round,null);
  assert.equal(reveal.pendingRound.number,2);
  assert.deepEqual(reveal.room.survivalHistory,[
    {number:1,episode:first.episode,tiebreak:false,correctPlayers:["Host"],
      frame:{token:first.token,image:"/api/multiplayer/frame/"+host.code+"/"+first.token,number:1}}
  ]);
  assert.equal(reveal.room.roundEndsAt-reveal.room.nextAt,15000);
});

test("Survival breaks simultaneous elimination ties and awards the match to the sole remaining player",async()=>{
  const {db,host,guest,at,started}=await playing("survival",{survivalLives:1,survivalTime:5});
  const first=(await hidden(db,host.code,at)).sequence[0];
  const wrong=(await hidden(db,host.code,at)).sequence[1].episode;
  await call(db,{...host,action:"guess",match:started.room.match,round:first.token,guess:wrong},at);
  const tied=await call(db,{...guest,action:"state"},at+5000);
  assert.equal(tied.room.last.tiebreak,true);
  assert.deepEqual(tied.room.players.map(p=>p.lives),[1,1]);
  const second=(await hidden(db,host.code,at+5000)).sequence[1];
  await call(db,{...guest,action:"guess",match:started.room.match,round:second.token,guess:second.episode},tied.room.nextAt);
  const final=await call(db,{...host,action:"state"},tied.room.roundEndsAt);
  assert.equal(final.room.phase,"finished");
  assert.equal(final.room.last.answer,second.episode);
  assert.equal(final.me.eliminated,true);
  assert.deepEqual(final.room.winners,[tied.me.id]);
  assert.deepEqual(final.room.survivalHistory.map(({number,tiebreak,correctPlayers})=>
    ({number,tiebreak,correctPlayers})),[
    {number:1,tiebreak:true,correctPlayers:[]},{number:2,tiebreak:false,correctPlayers:["Guest"]}
  ]);
  const reset=await call(db,{...host,action:"reset"},tied.room.roundEndsAt);
  assert.equal(reset.room.phase,"waiting");
  assert.deepEqual(reset.room.survivalHistory,[]);
});

test("Survival advances as soon as the remaining players submit after an elimination",async()=>{
  const {db,host,guest}=await lobby("survival",{survivalLives:1});
  const joined=await call(db,{code:host.code,action:"join",name:"Third player"});
  const spectator={code:host.code,token:joined.credentials.token};
  const started=await call(db,{...host,action:"start"});
  const at=started.room.startsAt;
  const {sequence}=await hidden(db,host.code,at);
  const submit=(player,frame,guess,time)=>call(db,{...player,action:"guess",match:started.room.match,round:frame.token,guess},time);
  const [first,second]=sequence;
  await Promise.all([submit(host,first,first.episode,at),submit(guest,first,first.episode,at)]);
  const reveal=await submit(spectator,first,second.episode,at);
  assert.equal(reveal.me.eliminated,true);
  assert.equal(reveal.room.phase,"playing");
  await submit(host,second,second.episode,reveal.room.nextAt);
  const next=await submit(guest,second,second.episode,reveal.room.nextAt);
  assert.equal(next.room.last.number,2);
  assert.equal(next.pendingRound.number,3);
  assert.deepEqual(next.room.survivalHistory[1].correctPlayers,["Host","Guest"]);
});

test("Only joinable public lobbies are listed and locked rooms require their password",async()=>{
  const db=database();
  const privateRoom=await call(db,{action:"create",name:"Private",mode:"speed"});
  assert.equal(privateRoom.room.visibility,"private");
  const created=await call(db,{action:"create",name:"Host",mode:"speed",visibility:"public",password:"the study room"});
  const code=created.room.code;
  const host={code,token:created.credentials.token};
  const list=()=>call(db,{action:"list"});
  const join={action:"join",code,name:"Guest"};
  assert.deepEqual((await list()).rooms,[{code,mode:"speed",locked:true,players:1}]);
  assert.ok(!JSON.stringify(created).includes("passwordHash"));
  assert.ok(!JSON.stringify(await hidden(db,code)).includes("the study room"));
  assert.equal((await call(db,join)).status,403);
  assert.equal((await call(db,{...join,password:"wrong"})).status,403);
  const joined=await call(db,{...join,password:"the study room"});
  assert.equal(joined.status,200);
  const guest={code,token:joined.credentials.token};
  assert.equal((await call(db,{...guest,action:"settings",mode:"speed",password:""})).status,403);
  const edited=await call(db,{...host,action:"settings",mode:"speed",visibility:"private"});
  assert.equal(edited.room.locked,true);
  assert.deepEqual((await list()).rooms,[]);
  assert.equal((await call(db,{...guest,action:"join"})).status,200);
  assert.equal((await call(db,{...host,action:"settings",mode:"speed",visibility:"public",password:""})).room.locked,false);
  assert.equal((await list()).rooms[0].locked,false);
  assert.equal((await call(db,{...join,name:"New guest"})).status,200);
  assert.equal((await call(db,{...host,action:"start"})).status,200);
  assert.deepEqual((await list()).rooms,[]);
});


test("Blank nicknames create unique Community identities and authenticated rejoining keeps them", async () => {
  const db=database();
  const created=await call(db,{action:"create",mode:"speed",name:"   "});
  assert.equal(created.status,200);
  const code=created.room.code;
  const guests=await Promise.all(Array.from({length:7},(_,i)=>call(db,{action:"join",code,...(i%2?{name:" \t "}:{})})));
  assert.ok(guests.every(guest=>guest.status===200));
  const state=(await loadRoom(db,code,BASE)).state;
  assert.equal(new Set(state.players.map(p=>p.name.toLowerCase())).size,8);
  assert.ok(state.players.every(p=>/^[\p{L}\p{N} _.'-]{1,64}$/u.test(p.name)));
  const guest=guests[0], original=guest.room.players.find(p=>p.id===guest.me.id).name;
  const resumed=await call(db,{action:"join",code,token:guest.credentials.token,name:""});
  assert.equal(resumed.status,200);
  assert.equal(resumed.room.players.find(p=>p.id===resumed.me.id).name,original);
  assert.equal((await call(db,{action:"join",code})).status,409);
});

test("Random naming preserves lobby password checks and explicit nickname validation", async () => {
  const db=database();
  const room=await call(db,{action:"create",mode:"speed",password:"pop pop"});
  assert.equal(room.status,200);
  const join={action:"join",code:room.room.code,name:""};
  assert.equal((await call(db,join)).status,403);
  assert.equal((await call(db,{...join,password:"wrong"})).status,403);
  assert.equal((await call(db,{...join,password:"pop pop",name:42})).status,400);
  assert.equal((await call(db,{...join,password:"pop pop",name:"<script>"})).status,400);
  const guest=await call(db,{...join,password:"pop pop",name:"Suspicious Jeffrey Winger"});
  assert.equal(guest.status,200);
  assert.equal(guest.room.players.find(p=>p.id===guest.me.id).name,"Suspicious Jeffrey Winger");
  assert.equal((await call(db,{...join,password:"pop pop"})).status,200);
});

test("Generated gag names can be reused intact when entering another lobby", async () => {
  const db=database();
  const longName="Hector The Well-Endowed in the Darkest Timeline";
  const created=await call(db,{action:"create",mode:"speed",name:longName});
  assert.equal(created.status,200);
  assert.equal(created.room.players[0].name,longName);
  const joined=await call(db,{action:"join",code:created.room.code,name:"Pierce - That's Nice"});
  assert.equal(joined.status,200);
  assert.equal(joined.room.players.find(p=>p.id===joined.me.id).name,"Pierce - That's Nice");
  const next=await call(db,{action:"create",mode:"speed",name:"Pierce - That's Nice"});
  assert.equal(next.status,200);
  assert.equal(next.room.players[0].name,"Pierce - That's Nice");
});

test("Only the host can configure a handicap for the two connected episode guessers",async()=>{
  const {db,host,guest,created,joined}=await lobby("timeAttack");
  const handicap=[{playerId:created.me.id,preset:"hard"},{playerId:joined.me.id,preset:"four"}];
  const edit={action:"settings",mode:"timeAttack",settings:{handicap,guess:{seasons:[6],features:{numbers:true,four:true}}}};
  assert.equal((await call(db,{...guest,...edit})).status,403);
  assert.equal((await call(db,{...host,...edit,settings:{handicap,guess:{format:"episodeTimeline"}}})).status,400);
  assert.equal((await call(db,{...host,...edit,settings:{handicap:[handicap[0],handicap[0]]}})).status,400);
  assert.deepEqual((await call(db,{...host,...edit})).room.settings.handicap,handicap);
  const started=await call(db,{...host,action:"start"});
  const at=started.room.startsAt;
  const a=await call(db,{...host,action:"state"},at),b=await call(db,{...guest,action:"state"},at);
  const s=await hidden(db,host.code,at);
  assert.equal(a.round.token,b.round.token);
  assert.equal(a.me.numbersOnly,true);
  assert.equal(b.me.numbersOnly,false);
  assert.equal(a.round.choices,undefined);
  assert.equal(b.round.choices.length,4);
  assert.ok(b.round.choices.includes(s.sequence[0].episode));
  assert.ok(b.prefetch.every(round=>!round.choices));
  const unlisted=s.sequence.find(round=>!b.round.choices.includes(round.episode)).episode;
  const answer={action:"guess",match:s.match,round:a.round.token};
  assert.equal((await call(db,{...guest,...answer,guess:unlisted},at)).status,400);
  assert.equal((await call(db,{...host,...answer,guess:unlisted},at)).outcome.correct,false);
  const correct=await call(db,{...guest,...answer,guess:s.sequence[0].episode},at);
  assert.equal(correct.outcome.correct,true);
  assert.equal(correct.round.choices.length,4);
});

test("Joining as a third player clears the two-player handicap before the match",async()=>{
  const {db,host,created,joined}=await lobby();
  const handicap=[{playerId:created.me.id,preset:"hard"},{playerId:joined.me.id,preset:"four"}];
  const edit={...host,action:"settings",mode:"speed",settings:{handicap}};
  assert.equal((await call(db,edit)).status,200);
  const third=await call(db,{action:"join",code:host.code,name:"Third"});
  assert.equal(third.status,200);
  assert.equal(third.room.settings.handicap,undefined);
  assert.equal((await call(db,edit)).status,400);
  const started=await call(db,{...host,action:"start"});
  assert.equal(started.status,200);
  assert.equal(started.room.settings.handicap,undefined);
});

test("On the Clock hands off the same private frame, applies both penalties and settles at zero",async()=>{
  const {db,host,guest,at,started}=await playing("onTheClock",{
    clockTime:60,clockStartBonus:3,wrongGuessLock:4,clockWrongBonus:2,clockSameFrame:true,clockWatch:true
  });
  const state=await hidden(db,host.code,at);
  const [starter,opponent]=state.clock.order[0]===state.host?[host,guest]:[guest,host];
  const [first,second]=state.sequence;
  const request={match:state.match,round:first.token};
  assert.equal(started.room.settings.clockWatch,false);
  assert.deepEqual(started.room.clock.remaining,[63000,60000]);
  assert.equal(started.room.clock.startedAt,null);
  assert.equal(allowedFrame(state,first.token,at,opponent.token),null);
  assert.equal(allowedFrame(state,first.token,at,starter.token).episode,first.episode);
  assert.equal(allowedFrame(state,second.token,at,starter.token),null);
  assert.equal((await call(db,{...starter,...request,action:"guess",guess:first.episode},at)).outcome,undefined);
  assert.equal((await call(db,{...opponent,...request,action:"clock-ready"},at)).room.clock.startedAt,null);
  assert.equal((await call(db,{...opponent,action:"state"},at)).spectatorRound,null);
  const ready=await call(db,{...starter,...request,action:"clock-ready"},at+1000);
  assert.equal(ready.room.clock.startedAt,at+1000);
  assert.equal(ready.room.clock.deadline,at+64000);
  const wrong=await call(db,{...starter,...request,action:"guess",guess:second.episode},at+2000);
  assert.deepEqual(wrong.outcome,{correct:false,skipped:false});
  assert.equal(wrong.me.cooldownUntil,at+6000);
  assert.deepEqual(wrong.room.clock.remaining,[63000,62000]);
  const locked=await call(db,{...starter,...request,action:"guess",guess:second.episode},at+3000);
  assert.equal(locked.outcome,undefined);
  assert.deepEqual(locked.room.clock.remaining,[63000,62000]);
  const solved=await call(db,{...starter,...request,action:"guess",guess:first.episode},at+6000);
  assert.equal(solved.outcome.correct,true);
  assert.equal(solved.round,null);
  assert.equal(solved.room.clock.lastGuess,undefined);
  assert.deepEqual(solved.room.clock.remaining,[58000,62000]);
  const next=await call(db,{...opponent,action:"state"},at+6500);
  assert.equal(next.round.token,first.token);
  assert.equal(next.room.clock.startedAt,null);
  assert.equal(next.prefetch.length,0);
  const opponentReady=await call(db,{...opponent,...request,action:"clock-ready"},at+7000);
  const deadline=opponentReady.room.clock.deadline;
  for(const player of [host,guest])await call(db,{...player,action:"state"},deadline-30000);
  const expired=await call(db,{...opponent,...request,action:"guess",guess:first.episode},deadline);
  assert.equal(expired.room.phase,"finished");
  assert.deepEqual(expired.room.winners,[next.room.clock.order[0]]);
  assert.deepEqual(expired.room.clock.remaining,[58000,0]);
  assert.equal((await hidden(db,host.code,deadline)).phase,"finished");

  await call(db,{...host,action:"reset"},deadline);
  const replay=await call(db,{...host,action:"start"},deadline);
  assert.deepEqual(replay.room.clock.order,next.room.clock.order.slice().reverse());
});

test("On the Clock spectating shares the live guess, and the next player gets a different frame",async()=>{
  const {db,host,guest,at}=await playing("onTheClock",{clockWatch:true});
  const state=await hidden(db,host.code,at);
  const [starter,opponent]=state.clock.order[0]===state.host?[host,guest]:[guest,host];
  const [first,second]=state.sequence;
  const request={match:state.match,round:first.token};
  await call(db,{...starter,...request,action:"clock-ready"},at);
  await call(db,{...starter,...request,action:"guess",guess:second.episode},at+1000);
  const watch=await call(db,{...opponent,action:"state"},at+1000);
  assert.equal(watch.round,null);
  assert.equal(watch.spectatorRound.token,first.token);
  assert.equal(watch.room.clock.lastGuess.episode,second.episode);
  assert.equal(watch.room.clock.lastGuess.correct,false);
  const live=await hidden(db,host.code,at+1000);
  assert.ok(allowedFrame(live,first.token,at+1000,opponent.token));
  assert.equal(allowedFrame(live,first.token,at+1000),null);
  await call(db,{...starter,...request,action:"guess",guess:first.episode},at+4000);
  const next=await call(db,{...opponent,action:"state"},at+4000);
  assert.equal(next.round.token,second.token);
  const loadTimeout=await call(db,{...starter,action:"state"},next.room.clock.deadline);
  assert.equal(loadTimeout.room.clock.reason,"loading");
  assert.deepEqual(loadTimeout.room.winners,[watch.room.clock.order[0]]);
});

test("Second Changce is awarded only to a signed-in clock winner who fell below five seconds",async()=>{
  for(const [remaining,earned] of [[5000,false],[4999,true]]){
    const db=database();
    const people=[];
    for(let i=0;i<2;i++){
      const account={id:"clock-player-"+i,nickname:"Clock Player "+i};
      const request=i===0?{action:"create",mode:"onTheClock",settings:{clockTime:15,clockStartBonus:0}}:
        {action:"join",code:people[0].code};
      const response=await multiplayerAction(db,request,BASE,null,account);
      assert.equal(response.status,200);
      const {room,credentials,me}=await response.json();
      people.push({account:account.id,id:me.id,code:room.code,token:credentials.token});
    }
    const started=await call(db,{...people[0],action:"start"},BASE);
    const at=started.room.startsAt;
    const state=await hidden(db,people[0].code,at);
    const [starter,opponent]=state.clock.order.map(id=>people.find(player=>player.id===id));
    const first={match:state.match,round:state.sequence[0].token};
    await call(db,{...starter,...first,action:"clock-ready"},at);
    const handoff=at+15000-remaining;
    const solved=await call(db,{...starter,...first,action:"guess",guess:state.sequence[0].episode},handoff);
    assert.equal(solved.outcome.correct,true);
    const next=await call(db,{...opponent,action:"state"},handoff);
    const ready=await call(db,{...opponent,match:state.match,round:next.round.token,action:"clock-ready"},handoff);
    const finished=await call(db,{...opponent,action:"state"},ready.room.clock.deadline);
    assert.deepEqual(finished.room.winners,[starter.id]);
    const rows=await db.prepare("SELECT account_id FROM cg_profile_badges WHERE badge='second-changce'").all();
    assert.deepEqual(rows.results.map(row=>row.account_id),earned?[starter.account]:[]);
  }
});

test("A missed multiplayer Timeline round breaks the match streak for Inspector Spacetime",async()=>{
  const db=database();
  const account={id:"timeline-player",nickname:"Timeline Player"};
  const response=await multiplayerAction(db,{action:"create",mode:"speed",settings:{rounds:32,
    guess:{format:"timeline"}}},BASE,null,account);
  assert.equal(response.status,200);
  const created=await response.json();
  const host={code:created.room.code,token:created.credentials.token};
  await call(db,{code:host.code,action:"join",name:"Guest"});
  const started=await call(db,{...host,action:"start"});
  let at=started.room.startsAt;
  async function solve(){
    const state=await hidden(db,host.code,at);
    const round=state.sequence[state.index];
    const guess=timelineSolution({config:state.settings.guess,current:round}).map(frame=>frame.token);
    const result=await call(db,{...host,action:"guess",match:state.match,round:round.token,guess},at);
    assert.equal(result.outcome.correct,true);
    at+=500;
  }
  await solve();
  at=(await hidden(db,host.code,at)).roundEndsAt;
  await call(db,{...host,action:"state"},at);
  at+=500;
  for(let i=0;i<29;i++)await solve();
  const badge=()=>db.prepare("SELECT badge FROM cg_profile_badges WHERE account_id=?").bind(account.id).first();
  assert.equal(await badge(),null);
  await solve();
  assert.equal((await badge()).badge,"inspector-spacetime");
});

test("On the Clock caps lobbies at two and Speed can turn off the wrong guess lock",async()=>{
  const {db,host}=await lobby("onTheClock");
  const extra={action:"join",code:host.code,name:"Third"};
  assert.equal((await call(db,extra)).status,409);
  await call(db,{...host,action:"settings",mode:"onTheClock",visibility:"public",settings:{}});
  assert.equal((await call(db,{action:"list"})).rooms.length,0);
  const speed=await playing("speed",{wrongGuessLock:0});
  const state=await hidden(speed.db,speed.host.code,speed.at);
  const [first,second]=state.sequence;
  const request={...speed.host,action:"guess",match:state.match,round:first.token};
  const wrong=await call(speed.db,{...request,guess:second.episode},speed.at);
  assert.equal(wrong.outcome.correct,false);
  assert.equal(wrong.me.cooldownUntil,speed.at);
  assert.equal((await call(speed.db,{...request,guess:first.episode},speed.at)).outcome.correct,true);
});
