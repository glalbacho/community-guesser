import {setupProfiles} from "./accounts.js";
import {deletionHash} from "./deletion-state.js";
import {ONE110_MODE, setupClaims} from "./ranking-claims.js";
import {setupFinishers} from "./rankings-db.js";
import {oncePerDatabase} from "./schema.js";

export const setupPersonalHighScores=oncePerDatabase(async db=>{
  await setupProfiles(db);
  // The separately deployed deletion worker already removes profiles and writes
  // tombstones. A tombstone also covers signed-in players without a profile.
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS cg_personal_high_scores (
      account_id TEXT NOT NULL, mode TEXT NOT NULL, score INTEGER NOT NULL,
      fingerprint TEXT, PRIMARY KEY (account_id,mode)
    ) WITHOUT ROWID`),
    db.prepare("CREATE INDEX IF NOT EXISTS cg_personal_high_scores_fingerprint ON cg_personal_high_scores(fingerprint)"),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS cg_remove_profile_high_scores AFTER DELETE ON cg_profiles
      BEGIN DELETE FROM cg_personal_high_scores WHERE account_id=OLD.account_id; END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS cg_remove_deleted_account_high_scores AFTER INSERT ON cg_deleted_accounts
      BEGIN DELETE FROM cg_personal_high_scores WHERE fingerprint=NEW.fingerprint; END`)
  ]);
});

export async function prepareGameHighScore(db,accountId,sessionId,mode,guessId) {
  await setupPersonalHighScores(db);
  const fingerprint=await deletionHash(accountId);
  // Use the server's stored score. Live guesses must match the exact accepted update.
  return db.prepare(`INSERT INTO cg_personal_high_scores (account_id,mode,score,fingerprint)
    SELECT ?,mode,json_extract(state,'$.score'),? FROM cg_sessions
    WHERE id=? AND mode=? AND json_extract(state,'$.ownerAccountId')=?
      AND json_extract(state,'$.score')>0
      AND json_extract(state,'$.badgeAction')=?
      AND NOT EXISTS (SELECT 1 FROM cg_deleted_accounts WHERE fingerprint=? AND expires_at>?)
    ON CONFLICT(account_id,mode) DO UPDATE SET score=excluded.score, fingerprint=excluded.fingerprint
    WHERE excluded.score>cg_personal_high_scores.score`)
    .bind(accountId,fingerprint,sessionId,mode,accountId,guessId,fingerprint,Date.now());
}

const indexAccountRuns=oncePerDatabase(async db=>{
  await db.prepare(`CREATE INDEX IF NOT EXISTS cg_sessions_account_score
    ON cg_sessions(json_extract(state,'$.ownerAccountId'),mode,json_extract(state,'$.score') DESC)
    WHERE json_extract(state,'$.ownerAccountId') IS NOT NULL AND json_extract(state,'$.score')>0`).run();
});

async function recoverPersonalHighScore(db,accountId,mode) {
  await indexAccountRuns(db);
  const fingerprint=await deletionHash(accountId);
  // Recover runs that are still retained even after a new session replaces them in the browser.
  await db.prepare(`INSERT INTO cg_personal_high_scores (account_id,mode,score,fingerprint)
    SELECT ?,mode,json_extract(state,'$.score'),? FROM cg_sessions
    WHERE json_extract(state,'$.ownerAccountId')=? AND mode=? AND json_extract(state,'$.score')>0
      AND NOT EXISTS (SELECT 1 FROM cg_deleted_accounts WHERE fingerprint=? AND expires_at>?)
    ORDER BY json_extract(state,'$.score') DESC LIMIT 1
    ON CONFLICT(account_id,mode) DO UPDATE SET score=excluded.score, fingerprint=excluded.fingerprint
    WHERE excluded.score>cg_personal_high_scores.score`)
    .bind(accountId,fingerprint,accountId,mode,fingerprint,Date.now()).run();
}

export function preserveRankedHighScores(db,mode) {
  // Save linked scores before the Top 3 cleanup can remove a historical best.
  return db.prepare(`INSERT INTO cg_personal_high_scores (account_id,mode,score)
    SELECT profile.account_id,ranked.mode,MAX(ranked.score)
    FROM cg_leaderboard ranked JOIN cg_profiles profile ON profile.public_id=ranked.profile_id
    WHERE ranked.mode=? GROUP BY profile.account_id,ranked.mode
    ON CONFLICT(account_id,mode) DO UPDATE SET score=excluded.score
    WHERE excluded.score>cg_personal_high_scores.score`).bind(mode);
}

export async function readPersonalHighScore(db,accountId,mode,episodeCount) {
  await Promise.all([setupPersonalHighScores(db),setupFinishers(db),setupClaims(db)]);
  if(!mode.startsWith("daily:")&&!mode.startsWith("communityle:"))
    await recoverPersonalHighScore(db,accountId,mode);
  const row=await db.prepare(`WITH player AS (SELECT public_id FROM cg_profiles WHERE account_id=?)
    SELECT COALESCE(MAX(score),0) AS score FROM (
      SELECT score FROM cg_personal_high_scores WHERE account_id=? AND mode=?
      UNION ALL SELECT score FROM cg_leaderboard WHERE profile_id=(SELECT public_id FROM player) AND mode=?
      UNION ALL SELECT score FROM cg_claimed_scores WHERE profile_id=(SELECT public_id FROM player) AND mode=?
      UNION ALL SELECT ? WHERE ?=? AND EXISTS (
        SELECT 1 FROM cg_one110_finishers WHERE profile_id=(SELECT public_id FROM player)
      )
    )`).bind(accountId,accountId,mode,mode,mode,episodeCount,mode,ONE110_MODE).first();
  return row.score;
}
