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

export async function prepareGameHighScore(db,row) {
  await setupPersonalHighScores(db);
  const {ownerAccountId,score}=row.state;
  const fingerprint=await deletionHash(ownerAccountId);
  // Read the committed session in the same batch. A stale guess cannot write
  // a score that the session did not actually reach for this account.
  return db.prepare(`INSERT INTO cg_personal_high_scores (account_id,mode,score,fingerprint)
    SELECT ?,mode,?,? FROM cg_sessions WHERE id=? AND version=?
      AND json_extract(state,'$.ownerAccountId')=? AND json_extract(state,'$.score')>=?
      AND NOT EXISTS (SELECT 1 FROM cg_deleted_accounts WHERE fingerprint=? AND expires_at>?)
    ON CONFLICT(account_id,mode) DO UPDATE SET score=excluded.score, fingerprint=excluded.fingerprint
    WHERE excluded.score>cg_personal_high_scores.score`)
    .bind(ownerAccountId,score,fingerprint,row.id,row.version+1,ownerAccountId,score,fingerprint,Date.now());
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
