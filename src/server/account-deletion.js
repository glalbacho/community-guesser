import {DELETION_WINDOW, deletionHash, setupDeletion} from "./deletion-state.js";

const retryInterval=60_000;
const workerFreshness=60*60_000;
const unavailablePlayer="Unavailable player";
const recoveryPattern=/^[a-f0-9]{64}$/;

export class DeletionError extends Error {
  constructor(message,status){
    super(message);
    this.status=status;
  }
}

export async function deletionWorkerReady(db,now=Date.now()){
  await setupDeletion(db);
  const heartbeat=await db.prepare("SELECT checked_at FROM cg_deletion_worker WHERE id=1").first();
  return Boolean(heartbeat&&heartbeat.checked_at>now-workerFreshness);
}

function recoveryToken(){
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,"0")).join("");
}

export async function scheduleDeletion(db,account,sendEmail,{resend=false,now=Date.now()}={}){
  await setupDeletion(db);
  if(!resend&&!await deletionWorkerReady(db,now))
    throw new DeletionError("Account deletion is temporarily unavailable.",503);
  const row=await db.prepare("SELECT * FROM cg_account_deletions WHERE account_id=?").bind(account.id).first();
  if(row?.activated&&!resend)return row.deadline;
  if(resend&&(!row?.activated||row.deadline<=now))
    throw new DeletionError("There is no account deletion that you can still cancel.",409);
  if(row&&now-row.changed_at<retryInterval)
    throw new DeletionError("Please wait a minute before requesting another recovery email.",429);

  const token=recoveryToken(),hash=await deletionHash(token);
  if(resend){
    const updated=await db.prepare(`UPDATE cg_account_deletions SET changed_at=?
      WHERE account_id=? AND activated=1 AND deadline>? AND changed_at=?`)
      .bind(now,account.id,now,row.changed_at).run();
    if(!updated.meta?.changes)throw new DeletionError("The deletion request changed. Please retry.",409);
    await sendEmail(account.email,token);
    const changed=await db.prepare(`UPDATE cg_account_deletions SET recovery_hash=?
      WHERE account_id=? AND activated=1 AND deadline>? AND changed_at=?`)
      .bind(hash,account.id,Date.now(),now).run();
    if(!changed.meta?.changes)throw new DeletionError("The deletion request is no longer active.",409);
    return row.deadline;
  }

  const deadline=now+DELETION_WINDOW;
  const reserved=await db.prepare(`INSERT INTO cg_account_deletions(account_id,recovery_hash,deadline,changed_at)
    VALUES (?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET recovery_hash=excluded.recovery_hash,
      deadline=excluded.deadline,changed_at=excluded.changed_at
    WHERE activated=0 AND changed_at<=?`).bind(account.id,hash,deadline,now,now-retryInterval).run();
  if(!reserved.meta?.changes)throw new DeletionError("Another deletion request is already in progress.",409);
  try{
    await sendEmail(account.email,token);
  }catch(error){
    await db.prepare("DELETE FROM cg_account_deletions WHERE account_id=? AND recovery_hash=? AND activated=0")
      .bind(account.id,hash).run();
    throw error;
  }
  const activated=await db.prepare(`UPDATE cg_account_deletions SET activated=1
    WHERE account_id=? AND recovery_hash=? AND activated=0`).bind(account.id,hash).run();
  if(!activated.meta?.changes)throw new DeletionError("The deletion request changed. Please retry.",409);
  return deadline;
}

export async function validRecovery(db,token,now=Date.now()){
  if(typeof token!=="string"||!recoveryPattern.test(token))return false;
  await setupDeletion(db);
  const row=await db.prepare("SELECT 1 FROM cg_account_deletions WHERE recovery_hash=? AND activated=1 AND deadline>?")
    .bind(await deletionHash(token),now).first();
  return Boolean(row);
}

export async function restoreAccount(db,id,token,now=Date.now()){
  if(typeof token!=="string"||!recoveryPattern.test(token))return false;
  await setupDeletion(db);
  const restored=await db.prepare(`DELETE FROM cg_account_deletions
    WHERE account_id=? AND recovery_hash=? AND activated=1 AND deadline>?`).bind(id,await deletionHash(token),now).run();
  return restored.meta?.changes===1;
}

async function existingTables(db){
  const {results}=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'cg_%'").all();
  return new Set(results.map(row=>row.name));
}

async function accountRooms(db,id){
  const {results}=await db.prepare(`SELECT code,version,state FROM cg_mp_rooms
    WHERE EXISTS(SELECT 1 FROM json_each(state,'$.players') WHERE json_extract(value,'$.accountId')=?)
      OR EXISTS(SELECT 1 FROM json_each(state,'$.challengeAccounts') WHERE value=?)`).bind(id,id).all();
  return results;
}

export function retireLobbyAccount(state,id,permanent=false){
  const players=state.players.filter(player=>player.accountId===id);
  const playerIds=new Set(players.map(player=>player.id)),names=new Set(players.map(player=>player.name));
  const invited=state.challengeAccounts?.includes(id);
  for(const player of players){
    player.left=true;
    player.name=unavailablePlayer;
    delete player.token;
    if(permanent)delete player.accountId;
  }
  for(const round of state.speedHistory??[]){
    if(playerIds.has(round.winner))round.winnerName=unavailablePlayer;
  }
  for(const round of state.survivalHistory??[]){
    round.correctPlayers=round.correctPlayers.map(name=>names.has(name)?unavailablePlayer:name);
  }
  if(permanent){
    if(state.meme){
      for(const playerId of playerIds){
        for(const field of ["framesByAuthor","drafts","ballots","favorites","rerolls"]){
          if(state.meme[field])delete state.meme[field][playerId];
        }
      }
      state.meme.submitted=state.meme.submitted.filter(author=>!playerIds.has(author));
      state.meme.entries=state.meme.entries.filter(entry=>!playerIds.has(entry.author));
    }
    for(const round of state.memeResults??[])round.entries=round.entries.filter(entry=>!playerIds.has(entry.author));
    if(state.drawing){
      for(const playerId of playerIds){
        delete state.drawing.drafts?.[playerId];
        delete state.drawing.submissions?.[playerId];
      }
      for(const chain of state.drawing.chains)for(const entry of chain.history){
        if(playerIds.has(entry.author))entry.value=null;
      }
    }
  }
  if(invited){
    state.phase="closed";
    if(permanent)delete state.challengeAccounts;
  }else if(state.phase==="playing"&&state.settings?.ranked){
    state.phase="finished";
    state.rankedAborted=true;
    state.winners=[];
  }else if(state.phase==="playing"&&state.mode==="onTheClock"){
    state.phase="finished";
    state.winners=state.players.filter(player=>!player.left).map(player=>player.id);
  }
  return players.map(player=>player.id);
}

export async function retireAccountLobbies(db,id,{permanent=false}={}){
  const tables=await existingTables(db);
  if(!tables.has("cg_mp_rooms"))return;
  for(let attempt=0;attempt<5;attempt++){
    const rooms=await accountRooms(db,id);
    if(!rooms.length)return;
    const states=rooms.map(room=>({...room,state:JSON.parse(room.state)}));
    const statements=[];
    for(const room of states){
      const authors=retireLobbyAccount(room.state,id,permanent);
      if(permanent&&authors.length&&tables.has("cg_mp_drawings")){
        statements.push(db.prepare(`DELETE FROM cg_mp_drawings
          WHERE room=? AND author IN (SELECT value FROM json_each(?))`).bind(room.code,JSON.stringify(authors)));
      }
    }
    const writes=states.map(room=>db.prepare("UPDATE cg_mp_rooms SET state=?,version=version+1 WHERE code=? AND version=?")
      .bind(JSON.stringify(room.state),room.code,room.version));
    const results=await db.batch([...writes,...statements]);
    if(results.slice(0,writes.length).every(result=>result.meta?.changes===1))return;
  }
  throw new DeletionError("The remaining data could not be retired yet. Please retry.",503);
}

async function purgeData(db,id,now){
  const tables=await existingTables(db);
  const profile=tables.has("cg_profiles")?await db.prepare("SELECT public_id FROM cg_profiles WHERE account_id=?").bind(id).first():null;
  const profileId=profile?.public_id;
  const statements=[];
  if(tables.has("cg_sessions")){
    const sessions=["json_extract(state,'$.ownerAccountId')=?","json_extract(state,'$.profileStreak.accountId')=?"];
    const values=[id,id];
    if(profileId&&tables.has("cg_one110_finishers")){
      sessions.push("id IN (SELECT session_id FROM cg_one110_finishers WHERE profile_id=?)");
      values.push(profileId);
    }
    if(profileId&&tables.has("cg_ranking_claims")){
      sessions.push("id IN (SELECT session_id FROM cg_ranking_claims WHERE claimed_profile_id=?)");
      values.push(profileId);
    }
    statements.push(db.prepare("DELETE FROM cg_sessions WHERE "+sessions.join(" OR ")).bind(...values));
  }
  for(const table of ["cg_profile_badges","cg_profile_daily_completions","cg_profile_nemesis_progress",
    "cg_profile_daily_mode_progress","cg_profile_episode_stats","cg_speed_results","cg_speed_ratings","cg_profile_routes","cg_profiles"]){
    if(tables.has(table))statements.push(db.prepare("DELETE FROM "+table+" WHERE account_id=?").bind(id));
  }
  if(tables.has("cg_speed_matches")&&tables.has("cg_speed_results")){
    statements.push(db.prepare("DELETE FROM cg_speed_matches WHERE sequence NOT IN (SELECT DISTINCT sequence FROM cg_speed_results)"));
  }
  if(profileId){
    for(const table of ["cg_leaderboard","cg_one110_finishers","cg_claimed_scores","cg_ranking_claims"]){
      const column=table==="cg_ranking_claims"?"claimed_profile_id":"profile_id";
      if(tables.has(table))statements.push(db.prepare("DELETE FROM "+table+" WHERE "+column+"=?").bind(profileId));
    }
  }
  statements.push(db.prepare("INSERT OR REPLACE INTO cg_deleted_accounts(fingerprint,expires_at) VALUES (?,?)")
    .bind(await deletionHash(id),now+2*60*60_000));
  statements.push(db.prepare("DELETE FROM cg_account_deletions WHERE account_id=? AND activated=1 AND deadline<=?").bind(id,now));
  await db.batch(statements);
}

export async function purgeExpiredAccounts(db,deleteFirebaseUser,now=Date.now()){
  await setupDeletion(db);
  await db.prepare("DELETE FROM cg_deleted_accounts WHERE expires_at<=?").bind(now).run();
  await db.prepare("DELETE FROM cg_account_deletions WHERE activated=0 AND changed_at<=?").bind(now-60*60_000).run();
  const {results}=await db.prepare("SELECT account_id FROM cg_account_deletions WHERE activated=1 AND deadline<=? ORDER BY deadline LIMIT 25")
    .bind(now).all();
  let failures=0;
  for(const {account_id:id} of results){
    try{
      await deleteFirebaseUser(id);
      await retireAccountLobbies(db,id,{permanent:true});
      await purgeData(db,id,now);
    }catch(_){failures++;}
  }
  if(failures)throw new Error("Permanent account deletion failed for "+failures+" account(s); the scheduled job will retry.");
}
