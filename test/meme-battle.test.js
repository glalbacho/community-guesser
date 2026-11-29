import test from "node:test";
import assert from "node:assert/strict";
import {database} from "./helpers/d1-sqlite.js";
import {multiplayerAction,loadRoom,allowedFrame} from "../src/server/multiplayer.js";
const at=Date.now();
async function call(db,input,t=at){const r=await multiplayerAction(db,input,t);return {status:r.status,...await r.json()};}
async function game(settings={},count=2){
  const db=database(),created=await call(db,{action:"create",mode:"memeBattle",name:"Host",settings});
  assert.equal(created.status,200);
  const host={code:created.room.code,token:created.credentials.token},people=[host];
  for(let i=1;i<count;i++){const joined=await call(db,{action:"join",code:host.code,name:"Guest "+i});people.push({code:host.code,token:joined.credentials.token});}
  const started=await call(db,{...host,action:"start"});
  return {db,host,people,state:started,t:started.meme.startsAt};
}
const action=(g,p,action,extra={},t=g.t)=>call(g.db,{...p,action,match:g.state.room.match,round:g.state.meme.id,...extra},t);
const caption=(text,count=1)=>({style:"impact",captions:Array.from({length:count},()=>({top:text,bottom:""}))});
async function submitAll(g){for(let i=0;i<g.people.length;i++)g.state=await action(g,g.people[i],"meme-submit",caption("Caption "+i,g.state.room.settings.memeFrames));}

test("Meme settings, opaque single/comic frames and draft privacy",async()=>{
  const g=await game({memeFrames:4});
  assert.equal(g.state.room.settings.memeRounds,3);assert.equal(g.state.room.settings.captionTime,90);
  assert.equal(g.state.meme.frames.length,4);assert.equal(g.state.pendingRound,null);assert.deepEqual(g.state.prefetch,[]);
  const hidden=(await loadRoom(g.db,g.host.code,g.t)).state;
  for(const frame of hidden.sequence){assert.equal(allowedFrame(hidden,frame.token,g.t).episode,frame.episode);assert.ok(!JSON.stringify(g.state).includes(frame.episode));}
  assert.equal(allowedFrame(hidden,crypto.randomUUID(),g.t),null);
  const saved=await action(g,g.host,"meme-draft",caption("Secret caption",4));assert.equal(saved.status,200);
  const guest=await action(g,g.people[1],"state");assert.deepEqual(guest.meme.entries,[]);assert.ok(!JSON.stringify(guest).includes("Secret caption"));
  const own=await action(g,g.host,"state");assert.equal(own.meme.own.captions[0].top,"Secret caption");
  for(const settings of [{memeRounds:0},{memeRounds:11},{captionTime:29},{captionTime:301},{memeFrames:2}])assert.equal((await call(g.db,{action:"create",name:"Invalid",mode:"memeBattle",settings})).status,400);
});

test("All submissions start anonymous voting, reject self votes, freeze submitted ballots and score once under concurrency",async()=>{
  const g=await game({memeRounds:1},3);await submitAll(g);assert.equal(g.state.meme.phase,"vote");
  assert.ok(g.state.meme.entries.every(e=>!('author'in e)&&!('points'in e)));
  for(const person of g.people){
    const state=await action(g,person,"state"),own=state.meme.entries.find(e=>e.mine);
    assert.equal((await action(g,person,"meme-vote",{meme:own.id,value:1})).status,403);
    for(const entry of state.meme.entries.filter(e=>!e.mine))assert.equal((await action(g,person,"meme-vote",{meme:entry.id,value:1})).status,200);
  }
  const done=await Promise.all(g.people.map(person=>action(g,person,"meme-vote-done")));
  assert.ok(done.every(x=>x.status===200));
  const review=await action(g,g.host,"state");assert.equal(review.meme.phase,"review");assert.ok(review.room.players.every(p=>p.score===1000));
  assert.ok(review.meme.entries.every(e=>e.author&&e.points===1000));
  assert.equal((await action(g,g.host,"meme-vote-done")).status,409);
  const finished=await action(g,g.host,"state",{},review.meme.endsAt);assert.equal(finished.room.phase,"finished");assert.equal(finished.room.winners.length,3);
  assert.ok(finished.room.players.every(p=>p.score===1000));
});

test("Creation/voting deadlines publish saved captions and default missing votes to neutral",async()=>{
  const g=await game({captionTime:30,memeRounds:1});
  assert.equal((await action(g,g.host,"meme-submit",caption("too early"),g.t-1)).status,409);
  assert.equal((await action(g,g.host,"meme-submit",caption(""))).status,400);
  assert.equal((await action(g,g.host,"meme-draft",caption("x".repeat(181)))).status,400);
  await action(g,g.host,"meme-draft",caption("Saved at deadline"));
  const vote=await action(g,g.people[1],"state",{},g.state.meme.endsAt);assert.equal(vote.meme.entries.length,1);assert.equal(vote.meme.entries[0].captions[0].top,"Saved at deadline");
  const review=await action(g,g.people[1],"state",{},vote.meme.endsAt);assert.equal(review.meme.phase,"review");assert.equal(review.meme.entries[0].points,0);
  assert.equal((await action(g,g.host,"meme-submit",caption("Late"),review.meme.endsAt-1)).status,409);
});

test("Three rounds accumulate negative scores, keep previous rounds immutable and choose the highest total",async()=>{
  const g=await game({memeRounds:3});
  for(let round=1;round<=3;round++){
    const previousId=g.state.meme.id;await submitAll(g);
    for(let i=0;i<g.people.length;i++){
      const state=await action(g,g.people[i],"state"),entry=state.meme.entries.find(e=>!e.mine);
      // Host's memes receive +1000; guest's memes receive -1000.
      await action(g,g.people[i],"meme-vote",{meme:entry.id,value:i?1:-1});
      g.state=await action(g,g.people[i],"meme-vote-done");
    }
    assert.equal(g.state.meme.phase,"review");
    assert.deepEqual(g.state.room.players.map(p=>p.score),[round*1000,-round*1000]);
    g.t=g.state.meme.endsAt;g.state=await action(g,g.host,"state");
    if(round<3){assert.equal(g.state.meme.number,round+1);g.t=g.state.meme.startsAt;assert.equal((await action(g,g.host,"meme-submit",{...caption("Stale"),round:previousId})).status,409);}
  }
  assert.equal(g.state.room.phase,"finished");assert.deepEqual(g.state.room.winners,[g.state.room.players[0].id]);
});

test("Empty rounds advance automatically and old lobby settings gain meme defaults",async()=>{
  const g=await game({memeRounds:1});g.state=await action(g,g.host,"state",{},g.state.meme.endsAt);
  assert.equal(g.state.meme.phase,"review");assert.deepEqual(g.state.meme.entries,[]);
  const finished=await action(g,g.host,"state",{},g.state.meme.endsAt);assert.equal(finished.room.phase,"finished");
  const db=database(),created=await call(db,{action:"create",name:"Host",mode:"speed"}),code=created.room.code;
  const stored=await loadRoom(db,code),legacy=stored.state;delete legacy.settings.memeRounds;delete legacy.settings.captionTime;delete legacy.settings.memeFrames;
  await db.prepare("UPDATE cg_mp_rooms SET state=? WHERE code=?").bind(JSON.stringify(legacy),code).run();
  await call(db,{action:"join",name:"Guest",code});const auth={code,token:created.credentials.token};
  await call(db,{...auth,action:"mode",mode:"memeBattle"});const started=await call(db,{...auth,action:"start"});assert.equal(started.meme.total,3);assert.equal(started.meme.frames.length,1);
});
