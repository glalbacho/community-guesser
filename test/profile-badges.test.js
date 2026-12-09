import test from "node:test";
import assert from "node:assert/strict";
import {database} from "./helpers/d1-sqlite.js";
import {saveProfile} from "../src/server/accounts.js";
import {action, berlinDate, EPISODES, load, setup, start} from "../src/server/engine.js";
import {setupProfileBadges} from "../src/server/profile-badges.js";
import {setupFinishers} from "../src/server/rankings-db.js";
import {readClaimedScores} from "../src/server/ranking-claims.js";
import {onRequest} from "../functions/api/public-profile.js";

async function view(db,profileId) {
  const response=await onRequest({env:{DB:db},
    request:new Request("https://example.test/api/public-profile?id="+profileId)});
  assert.equal(response.status,200);
  return response.json();
}

async function answer(db,session,accountId,correct=true) {
  const {state}=await load(db,session);
  const episode=state.current.episode;
  const guess=correct?episode:EPISODES.find(id=>id!==episode);
  const response=await action(db,{action:"guess",session,guess,autoNext:true},accountId);
  assert.equal(response.status,200);
  return response.json();
}

async function seedDailyHistory(db,accountId,mode,firstOffset) {
  await setupProfileBadges(db);
  await db.prepare(`WITH RECURSIVE offsets(n) AS (
    SELECT ? UNION ALL SELECT n+1 FROM offsets WHERE n<?+363
  )
  INSERT INTO cg_profile_daily_completions(account_id,mode,day)
  SELECT ?,?,date(?,'-' || n || ' days') FROM offsets`)
    .bind(firstOffset,firstOffset,accountId,mode,berlinDate()).run();
}

async function finishDailyWithNoPoints(db,accountId) {
  const {session}=await start(db,{challenge:"daily"});
  for(let i=0;i<4;i++){
    assert.equal((await answer(db,session,accountId,false)).finished,false);
    assert.equal((await action(db,{action:"next",session})).status,200);
  }
  return answer(db,session,accountId,false);
}

test("Both daily streak badges unlock separately on the 365th completed day, including losses",async()=>{
  const db=database();
  await setup(db);
  const accountId="daily-player";
  const {profileId}=await saveProfile(db,accountId,"Daily Player");
  await seedDailyHistory(db,accountId,"daily",1);
  await seedDailyHistory(db,accountId,"communityle",1);
  const daily=await finishDailyWithNoPoints(db,accountId);
  assert.equal(daily.finished,true);
  assert.equal(daily.score,0);
  assert.equal(daily.dailyBadgeUnlocked,true);
  assert.equal((await view(db,profileId)).badges.seizeTheDay,true);
  assert.equal((await view(db,profileId)).badges.communityleStreak,undefined);

  const {session}=await start(db,{challenge:"communityle"});
  const {state}=await load(db,session);
  const guesses=EPISODES.filter(id=>id!==state.current.episode).slice(0,6);
  for(const guess of guesses.slice(0,5)){
    const response=await action(db,{action:"guess",session,guess},accountId);
    assert.equal((await response.json()).dailyBadgeUnlocked,undefined);
  }
  const request={action:"guess",session,guess:guesses.at(-1)};
  const responses=await Promise.all([action(db,request,accountId),action(db,request,accountId)]);
  assert.deepEqual(responses.map(response=>response.status).sort(),[200,409]);
  const result=await responses.find(response=>response.ok).json();
  assert.equal(result.finished,true);
  assert.equal(result.score,0);
  assert.equal(result.dailyBadgeUnlocked,true);
  assert.equal((await view(db,profileId)).badges.communityleStreak,true);
  assert.equal((await finishDailyWithNoPoints(db,accountId)).dailyBadgeUnlocked,undefined);
});

test("A missed day and repeated finishes cannot fill a daily streak gap",async()=>{
  const db=database();
  await setup(db);
  const accountId="missed-day";
  const {profileId}=await saveProfile(db,accountId,"Missed Day");
  await seedDailyHistory(db,accountId,"daily",2);
  assert.equal((await finishDailyWithNoPoints(db,null)).dailyBadgeUnlocked,undefined);
  for(let i=0;i<2;i++)
    assert.equal((await finishDailyWithNoPoints(db,accountId)).dailyBadgeUnlocked,undefined);
  const count=await db.prepare("SELECT COUNT(*) AS days FROM cg_profile_daily_completions WHERE mode='daily'").first();
  assert.equal(count.days,365);
  assert.equal((await view(db,profileId)).badges.seizeTheDay,undefined);
});

test("A signed-in One Life run awards the 50 and 55 milestones immediately and permanently",async()=>{
  const db=database();
  await setup(db);
  const {profileId}=await saveProfile(db,"one-life","One Life Player");
  const {session}=await start(db,{challenge:"one110"});
  const status=async()=>((await view(db,profileId)).badges);
  for(let i=0;i<49;i++)await answer(db,session,"one-life");
  assert.deepEqual(await status(),{halfwayThrough:false,streetsAhead:false,streetsBehind:false});

  const {state}=await load(db,session);
  const request={action:"guess",session,guess:state.current.episode,autoNext:true};
  const results=await Promise.all([action(db,request,"one-life"),action(db,request,"one-life")]);
  assert.deepEqual(results.map(result=>result.status).sort(),[200,409]);
  assert.deepEqual(await status(),{halfwayThrough:false,streetsAhead:true,streetsBehind:false});
  for(let i=0;i<5;i++)await answer(db,session,"one-life");
  assert.deepEqual(await status(),{halfwayThrough:true,streetsAhead:true,streetsBehind:false});
  assert.equal((await view(db,profileId)).one110,false);

  assert.equal((await answer(db,session,"one-life",false)).finished,true);
  await db.prepare("DELETE FROM cg_sessions WHERE id=?").bind(session).run();
  assert.deepEqual(await status(),{halfwayThrough:true,streetsAhead:true,streetsBehind:false});
});

test("Streets Ahead counts consecutive correct rounds, regardless of earlier points and misses",async()=>{
  const db=database();
  await setup(db);
  const {profileId}=await saveProfile(db,"custom-run","Custom Player");
  const {session}=await start(db,{challenge:"custom",features:{reveal:true}});
  const status=async()=>((await view(db,profileId)).badges);
  for(let i=0;i<10;i++)await answer(db,session,"custom-run");
  assert.equal((await load(db,session)).state.score,50);
  assert.equal((await status()).streetsAhead,false);
  await answer(db,session,"custom-run",false);
  assert.equal((await action(db,{action:"next",session})).status,200);
  for(let i=0;i<49;i++)await answer(db,session,"custom-run");
  assert.deepEqual(await status(),{halfwayThrough:false,streetsAhead:false,streetsBehind:false});
  await answer(db,session,"custom-run");
  assert.deepEqual(await status(),{halfwayThrough:false,streetsAhead:true,streetsBehind:false});
});

test("Historical records and the owner-confirmed 55 are kept against account identities",async()=>{
  const db=database();
  await setupFinishers(db);
  const manual=await saveProfile(db,"manual","Vaughnlentin");
  const stableId="938dc1d6-edd3-4627-887a-4262a7a5d3c2";
  await db.prepare("UPDATE cg_profiles SET public_id=? WHERE public_id=?").bind(stableId,manual.profileId).run();
  const namesake=await saveProfile(db,"namesake","Vaughnlentin");
  const half=await saveProfile(db,"half","Previous Halfway");
  const streak=await saveProfile(db,"streak","Previous Streak");
  const progressive=await saveProfile(db,"reveal","Progressive Player");
  const full=await saveProfile(db,"full","Previous Finisher");
  await readClaimedScores(db,streak.profileId);
  await db.prepare("INSERT INTO cg_claimed_scores(profile_id,mode,score) VALUES (?,?,?)")
    .bind(streak.profileId,"classic:normal",50).run();
  await db.prepare("INSERT INTO cg_leaderboard(mode,name,score,created_at,profile_id) VALUES (?,?,?,?,?)")
    .bind("challenge:one110",half.nickname,55,Date.now(),half.profileId).run();
  await db.prepare("INSERT INTO cg_leaderboard(mode,name,score,created_at,profile_id) VALUES (?,?,?,?,?)")
    .bind("challenge:progressive",progressive.nickname,245,Date.now(),progressive.profileId).run();
  await db.prepare("INSERT INTO cg_one110_finishers(session_id,name,created_at,profile_id) VALUES (?,?,?,?)")
    .bind("old-one110",full.nickname,Date.now(),full.profileId).run();

  assert.deepEqual((await view(db,stableId)).badges,{halfwayThrough:true,streetsAhead:true,streetsBehind:false});
  await db.prepare("DELETE FROM cg_leaderboard WHERE profile_id=?").bind(half.profileId).run();
  assert.deepEqual((await view(db,namesake.profileId)).badges,{halfwayThrough:false,streetsAhead:false,streetsBehind:false});
  assert.deepEqual((await view(db,half.profileId)).badges,{halfwayThrough:true,streetsAhead:true,streetsBehind:false});
  assert.deepEqual((await view(db,streak.profileId)).badges,{halfwayThrough:false,streetsAhead:true,streetsBehind:false});
  assert.deepEqual((await view(db,progressive.profileId)).badges,{halfwayThrough:false,streetsAhead:false,streetsBehind:false});
  const finisher=await view(db,full.profileId);
  assert.equal(finisher.one110,true);
  assert.deepEqual(finisher.badges,{halfwayThrough:true,streetsAhead:true,streetsBehind:false});
});


test("Streets Behind starts at 4,000 solo guesses and disappears on a 50-round streak",async()=>{
  const db=database();
  await setup(db);
  await db.prepare(`CREATE TABLE cg_profile_episode_stats (
    account_id TEXT NOT NULL, episode TEXT NOT NULL, correct INTEGER NOT NULL,
    missed INTEGER NOT NULL, PRIMARY KEY (account_id,episode)
  ) WITHOUT ROWID`).run();
  const accountId="regular-player";
  const {profileId}=await saveProfile(db,accountId,"Regular Player");
  await db.prepare("INSERT INTO cg_profile_episode_stats(account_id,episode,correct,missed) VALUES (?,?,?,?)")
    .bind(accountId,EPISODES[0],2999,1000).run();
  const status=async()=>(await view(db,profileId)).badges;
  assert.equal((await status()).streetsBehind,false);
  const {session}=await start(db,{challenge:"classic",mode:"easy"});
  await answer(db,session,accountId);
  assert.deepEqual(await status(),{halfwayThrough:false,streetsAhead:false,streetsBehind:true});
  for(let i=1;i<50;i++)await answer(db,session,accountId);
  assert.deepEqual(await status(),{halfwayThrough:false,streetsAhead:true,streetsBehind:false});
});
