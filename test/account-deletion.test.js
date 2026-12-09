import test from "node:test";
import assert from "node:assert/strict";
import {database} from "./helpers/d1-sqlite.js";
import {accountRecentlyDeleted, DELETION_WINDOW, deletionHash, deletionStatus, setupDeletion} from "../src/server/deletion-state.js";
import {purgeExpiredAccounts, restoreAccount, retireAccountLobbies, scheduleDeletion, validRecovery} from "../src/server/account-deletion.js";
import {readProfile, saveProfile} from "../src/server/accounts.js";
import {setup as setupGame} from "../src/server/engine.js";
import {setupFinishers} from "../src/server/rankings-db.js";
import {setupProfileBadges} from "../src/server/profile-badges.js";
import {setupProfileStats} from "../src/server/profile-stats.js";
import {readSpeedProfile} from "../src/server/speed-ratings.js";
import {setupPersonalHighScores} from "../src/server/personal-high-scores.js";
import {onRequest as viewProfile} from "../functions/api/public-profile.js";
import {onRequest as searchPlayers} from "../functions/api/player-search.js";
import {onRequest as rankings} from "../functions/api/leaderboard.js";

const user={id:"test-player",email:"player@example.test"};
const get=(handler,db,path)=>handler({env:{DB:db},request:new Request("https://example.test/api/"+path)});
async function workerReady(db,now=Date.now()){
  await setupDeletion(db);
  await db.prepare("INSERT OR REPLACE INTO cg_deletion_worker(id,checked_at) VALUES (1,?)").bind(now).run();
}

test("A working recovery email precedes hiding the profile from public views and its owner can restore it",async()=>{
  const db=database();
  const profile=await saveProfile(db,user.id,"Test Player");
  await setupFinishers(db);
  await db.prepare("INSERT INTO cg_leaderboard(mode,name,score,created_at,profile_id) VALUES (?,?,?,?,?)")
    .bind("classic:normal","Test Player",12,Date.now(),profile.profileId).run();
  const now=Date.now();
  await assert.rejects(scheduleDeletion(db,user,()=>assert.fail("no email before the Worker is available"),{now}),/unavailable/);
  await workerReady(db,now);
  await assert.rejects(scheduleDeletion(db,user,()=>{throw new Error("email failed");},{now}),/email failed/);
  assert.equal(await deletionStatus(db,user.id),null);
  let token;
  const deadline=await scheduleDeletion(db,user,async(email,value)=>{
    assert.equal(email,user.email);
    assert.equal(await deletionStatus(db,user.id),null);
    token=value;
  },{now});
  assert.equal(deadline,now+DELETION_WINDOW);
  assert.equal(await deletionStatus(db,user.id),deadline);
  assert.equal(await readProfile(db,user.id),null);
  assert.equal((await get(viewProfile,db,"public-profile?id="+profile.profileId)).status,404);
  assert.deepEqual((await (await get(searchPlayers,db,"player-search?q=Test")).json()).players,[]);
  assert.deepEqual((await (await get(rankings,db,"leaderboard?mode=classic:normal")).json()).entries,[]);
  await assert.rejects(saveProfile(db,user.id,"Changed Patiently"),/scheduled for deletion/);
  assert.equal(await validRecovery(db,token,deadline-1),true);
  assert.equal(await restoreAccount(db,"wrong-account",token,deadline-1),false);
  assert.equal(await restoreAccount(db,user.id,token,deadline),false);
  assert.equal(await restoreAccount(db,user.id,token,deadline-1),true);
  assert.equal(await restoreAccount(db,user.id,token,deadline-1),false);
  assert.equal((await readProfile(db,user.id)).profileId,profile.profileId);
  assert.equal((await (await get(rankings,db,"leaderboard?mode=classic:normal")).json()).entries[0].name,"Test Player");
});

test("Purge retries Firebase failures and removes only the overdue account and linked data",async()=>{
  const db=database();
  const [profile,other]=await Promise.all([saveProfile(db,user.id,"Test Player"),saveProfile(db,"other","Other Player")]);
  await setupFinishers(db);
  await setupGame(db);
  await setupProfileStats(db);
  await setupProfileBadges(db);
  await readSpeedProfile(db,user.id);
  await setupPersonalHighScores(db);
  const noProfile={id:"no-profile",email:"no-profile@example.test"};
  const insertHigh=db.prepare("INSERT INTO cg_personal_high_scores(account_id,mode,score,fingerprint) VALUES (?,?,?,?)");
  await insertHigh.bind(user.id,"classic:normal",12,null).run();
  await insertHigh.bind(noProfile.id,"classic:normal",5,await deletionHash(noProfile.id)).run();
  const now=Date.now();
  const session=crypto.randomUUID();
  await db.prepare("INSERT INTO cg_sessions(id,mode,state,updated_at) VALUES (?,?,?,?)")
    .bind(session,"classic:normal",JSON.stringify({ownerAccountId:user.id}),now).run();
  await db.prepare("INSERT INTO cg_leaderboard(mode,name,score,created_at,profile_id) VALUES (?,?,?,?,?)")
    .bind("classic:normal","Test Player",12,now,profile.profileId).run();
  await db.prepare("INSERT INTO cg_profile_badges(account_id,badge) VALUES (?,?)").bind(user.id,"test-badge").run();
  await db.prepare("INSERT INTO cg_profile_daily_completions(account_id,mode,day) VALUES (?,?,?)")
    .bind(user.id,"daily","2026-12-09").run();
  await db.prepare("INSERT INTO cg_profile_nemesis_progress(account_id,episode,streak) VALUES (?,?,?)")
    .bind(user.id,"S01E01",2).run();
  await db.prepare("INSERT INTO cg_profile_daily_mode_progress(account_id,mode,day,correct,episodes) VALUES (?,?,?,?,?)")
    .bind(user.id,"solo:classic:normal","2026-12-09",3,"[]").run();
  await db.prepare("INSERT INTO cg_profile_episode_stats(account_id,episode,correct,missed) VALUES (?,?,?,?)")
    .bind(user.id,"S01E01",2,1).run();
  await db.prepare("INSERT INTO cg_profile_episode_stats(account_id,episode,correct,missed,mode,answer_episode) VALUES (?,?,?,?,?,?)")
    .bind(user.id,"solo:classic:normal/S01E01",2,1,"solo:classic:normal","S01E01").run();
  await db.prepare("INSERT INTO cg_speed_ratings(account_id,rating,peak,games,wins,draws,losses) VALUES (?, ?, ?, 1, 1, 0, 0)")
    .bind(user.id,1516,1516).run();
  await db.prepare("CREATE TABLE cg_mp_rooms(code TEXT PRIMARY KEY, version INTEGER, state TEXT)").run();
  const room={mode:"speed",phase:"playing",settings:{ranked:true},players:[
    {id:"seat",accountId:user.id,name:"Test Player",token:"test-token"},
    {id:"other-seat",accountId:"other",name:"Other Player",token:"other-token"}
  ],winners:[]};
  await db.prepare("INSERT INTO cg_mp_rooms(code,version,state) VALUES ('TEST23',0,?)").bind(JSON.stringify(room)).run();

  await workerReady(db,now);
  const deadline=await scheduleDeletion(db,user,()=>{},{now});
  await scheduleDeletion(db,noProfile,()=>{},{now});
  await retireAccountLobbies(db,user.id);
  const waiting=JSON.parse((await db.prepare("SELECT state FROM cg_mp_rooms").first()).state);
  assert.equal(waiting.rankedAborted,true);
  assert.equal(waiting.players[0].name,"Unavailable player");
  await purgeExpiredAccounts(db,()=>assert.fail("must not delete early"),deadline-1);
  await assert.rejects(purgeExpiredAccounts(db,async()=>{throw new Error("Firebase down");},deadline),/will retry/);
  assert.equal(await deletionStatus(db,user.id),deadline);
  assert.ok(await db.prepare("SELECT id FROM cg_sessions WHERE id=?").bind(session).first());
  const firebaseCalls=[];
  await purgeExpiredAccounts(db,id=>{firebaseCalls.push(id);},deadline+1);
  assert.deepEqual(firebaseCalls.sort(),[noProfile.id,user.id]);
  for(const [table,column,value] of [
    ["cg_profiles","account_id",user.id],["cg_profile_badges","account_id",user.id],
    ["cg_profile_daily_completions","account_id",user.id],
    ["cg_profile_nemesis_progress","account_id",user.id],["cg_profile_daily_mode_progress","account_id",user.id],
    ["cg_profile_episode_stats","account_id",user.id],["cg_speed_ratings","account_id",user.id],
    ["cg_personal_high_scores","account_id",user.id],["cg_personal_high_scores","account_id",noProfile.id],
    ["cg_sessions","id",session],["cg_leaderboard","profile_id",profile.profileId],
    ["cg_account_deletions","account_id",user.id]
  ]){
    assert.equal(await db.prepare("SELECT 1 FROM "+table+" WHERE "+column+"=?").bind(value).first(),null);
  }
  assert.equal((await readProfile(db,"other")).profileId,other.profileId);
  assert.equal(await accountRecentlyDeleted(db,user.id,deadline+1),true);
  const data=(await db.prepare("SELECT state FROM cg_mp_rooms").first()).state;
  assert.doesNotMatch(data,/test-player|Test Player|test-token/);
  assert.match(data,/Other Player/);
});
