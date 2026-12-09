import test from "node:test";
import assert from "node:assert/strict";
import {database} from "./helpers/d1-sqlite.js";
import {saveProfile} from "../src/server/accounts.js";
import {allowedFrame,loadRoom,multiplayerAction} from "../src/server/multiplayer.js";
import {readSpeedProfile,speedRatings} from "../src/server/speed-ratings.js";
import {onRequest as publicProfile} from "../functions/api/public-profile.js";

const now=Date.now();
const atTest=now+1000;
const account=id=>({id,nickname:"Player "+id});
const send=async(db,args,at=now,who=null)=>{
  const response=await multiplayerAction(db,args,at,null,who);
  return {status:response.status,...await response.json()};
};
async function makeLobby(db,ids,options={}){
  const [host,...guests]=ids;
  const created=await send(db,{
    action:"create",mode:"speed",visibility:"public",
    settings:{ranked:true,rounds:1,wrongGuessLock:0,guess:{seasons:[3]}},...options
  },now,account(host));
  assert.equal(created.status,200);
  const code=created.room.code;
  const players=[{code,token:created.credentials.token}];
  for(const id of guests){
    const entered=await send(db,{action:"join",code},now,account(id));
    assert.equal(entered.status,200);
    players.push({code,token:entered.credentials.token});
  }
  const started=await send(db,{...players[0],action:"start"},atTest);
  assert.equal(started.status,200);
  return {db,players,started};
}

test("Speed Elo averages the pairwise results and ranks joint places and forfeits",()=>{
  const four=speedRatings([8,6,3,1].map(score=>({score,rating:1500})));
  assert.deepEqual(four.map(row=>row.place),[1,2,3,4]);
  assert.deepEqual(four.map(row=>Math.round(row.rating)),[1516,1505,1495,1484]);
  assert.equal(four.reduce((sum,row)=>sum+row.rating,0),6000);
  const tied=speedRatings([2,4,4,9].map((score,index)=>({score,forfeited:index===3})));
  assert.deepEqual(tied.map(row=>[row.place,row.outcome]),[[1,"draw"],[1,"draw"],[3,"loss"],[4,"loss"]]);
  const duel=speedRatings([{score:2,rating:1500},{score:1,rating:1500}]);
  assert.deepEqual(duel.map(row=>row.rating),[1516,1484]);
});

test("Ranked Speed uses fixed rules, gates images, and persists one group result across duplicate submissions",async()=>{
  const db=database();
  const ids=["A","B","C","D"];
  const profiles=await Promise.all(ids.map(id=>saveProfile(db,id,account(id).nickname)));
  assert.equal((await send(db,{action:"create",mode:"speed",settings:{ranked:true}})).status,403);
  const {players,started}=await makeLobby(db,ids);
  const matchesAt=started.room.startsAt;
  const code=players[0].code;
  assert.equal(started.room.settings.rounds,10);
  assert.equal(started.room.settings.wrongGuessLock,3);
  assert.equal(started.room.settings.guess,undefined);
  assert.equal(started.pendingRound,null);
  assert.deepEqual(started.prefetch,[]);
  const state=(await loadRoom(db,code,matchesAt)).state;
  assert.equal(allowedFrame(state,state.sequence[0].token,matchesAt),null);
  assert.equal(allowedFrame(state,state.sequence[0].token,matchesAt-1,players[0].token),null);
  assert.equal(allowedFrame(state,state.sequence[1].token,matchesAt,players[0].token),null);
  assert.equal(allowedFrame(state,state.sequence[0].token,matchesAt,players[0].token),state.sequence[0]);
  let at=matchesAt;
  const winners=[0,0,0,0,1,1,1,2,2,3];
  let finalEpisode;
  for(let i=0;i<winners.length;i++){
    const current=(await loadRoom(db,code,at)).state;
    const frame=current.sequence[i];
    const answer={...players[winners[i]],action:"guess",match:current.match,round:frame.token,guess:frame.episode};
    const responses=await Promise.all(Array.from({length:i===9?3:1},()=>send(db,answer,at)));
    assert.equal(responses.filter(response=>response.outcome?.correct).length,1);
    if(i===9){
      assert.ok(responses.every(response=>response.room.phase==="finished"));
      finalEpisode=frame.episode;
    }
    at=responses[0].room.nextAt;
  }
  const {results}=await db.prepare("SELECT sequence,player_count FROM cg_speed_matches").all();
  assert.deepEqual(results.map(row=>[row.sequence,row.player_count]),[[1,4]]);
  const res=await publicProfile({env:{DB:db},
    request:new Request("https://example.test/api/public-profile?id="+profiles[1].profileId)});
  assert.equal(res.status,200);
  const {speed}=await res.json();
  assert.equal(Math.round(speed.rating),1505);
  assert.equal(speed.matches[0].place,2);
  assert.equal(speed.matches[0].opponents.length,3);
  assert.equal(speed.matches[0].opponents[0].profileId,profiles[0].profileId);
  assert.equal(speed.history.length,1);
  assert.ok(speed.matches[0].opponents.every(row=>!Object.hasOwn(row,"account_id")));
  const details=await publicProfile({env:{DB:db},
    request:new Request("https://example.test/api/public-profile?id="+profiles[3].profileId+"&view=stats")});
  assert.equal(details.status,200);
  const {stats}=await details.json();
  assert.deepEqual(stats.multiplayer.filter(row=>row.attempts),[{label:"Ranked Speed",attempts:1,correct:1}]);
  const episodes=await publicProfile({env:{DB:db},
    request:new Request("https://example.test/api/public-profile?id="+profiles[3].profileId+"&view=episode-stats")});
  assert.equal(episodes.status,200);
  assert.deepEqual((await episodes.json()).stats,{
    [finalEpisode]:[{mode:"multi:rankedSpeed",label:"Ranked Speed",attempts:1,correct:1}]
  });
});

test("Concurrent ranked finishes use the latest Elo and countdown cancellations award no rating",async()=>{
  const db=database();
  await Promise.all(["A","B","C"].map(id=>saveProfile(db,id,account(id).nickname)));
  const cancelled=await makeLobby(db,["A","B"]);
  const cancelledAt=cancelled.started.room.startsAt-1;
  const left=await send(db,{...cancelled.players[1],action:"leave"},cancelledAt);
  assert.equal(left.room.rankedAborted,true);
  assert.equal(await readSpeedProfile(db,"A"),null);
  const first=await makeLobby(db,["A","B"]);
  const second=await makeLobby(db,["A","C"]);
  const finished=await Promise.all([first,second].map(lobby=>send(db,{...lobby.players[1],action:"leave"},lobby.started.room.startsAt+1)));
  assert.ok(finished.every(match=>match.room.rankedResult.length===2));
  const player=await readSpeedProfile(db,"A");
  assert.equal(player.games,2);
  assert.equal(player.wins,2);
  assert.equal(player.history[0].rating,1516);
  assert.equal(player.history[1].before,1516);
  assert.equal(player.matches[0].opponents[0].forfeited,1);
  assert.ok(player.rating>1531&&player.rating<1532);
});

test("Private Speed challenges accept the invited account, including when the challenge is Casual",async()=>{
  const db=database();
  await saveProfile(db,"A",account("A").nickname);
  const opponent=await saveProfile(db,"B",account("B").nickname);
  const defaultChallenge=await send(db,{action:"create",mode:"speed",opponentProfileId:opponent.profileId},now,account("A"));
  assert.equal(defaultChallenge.room.settings.ranked,true);
  const invitation={action:"create",mode:"speed",opponentProfileId:opponent.profileId,visibility:"public",
    settings:{ranked:false,rounds:6}};
  const created=await send(db,invitation,now,account("A"));
  assert.equal(created.room.challenge,true);
  assert.equal(created.room.visibility,"private");
  assert.equal(created.room.settings.ranked,undefined);
  assert.equal(created.room.settings.rounds,6);
  const code=created.room.code;
  assert.equal((await send(db,{action:"join",code},now,account("C"))).status,403);
  assert.equal((await send(db,{action:"join",code},now,account("B"))).status,200);
});

test("A ranked disconnect permits reconnection during the grace period and cancels if everyone has gone",async()=>{
  const db=database();
  await Promise.all(["A","B"].map(id=>saveProfile(db,id,account(id).nickname)));
  const {players,started}=await makeLobby(db,["A","B"]);
  const at=started.room.startsAt;
  await send(db,{...players[0],action:"state"},at+30000);
  const reconnected=await send(db,{...players[1],action:"state"},at+48000);
  assert.equal(reconnected.room.phase,"playing");
  assert.equal(reconnected.room.players.some(player=>player.forfeited),false);
  const abandoned=await send(db,{...players[0],action:"state"},at+110000);
  assert.equal(abandoned.room.rankedAborted,true);
  assert.equal(await readSpeedProfile(db,"A"),null);
});
