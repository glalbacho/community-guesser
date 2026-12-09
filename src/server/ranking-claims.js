import {AccountError, isPublicProfileId} from "./accounts.js";
import {oncePerDatabase} from "./schema.js";

export const ONE110_MODE = "challenge:one110";
const CLAIM_LIFETIME = 24 * 60 * 60 * 1000;

export const setupClaims = oncePerDatabase(async db => {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS cg_ranking_claims (
      code_hash TEXT PRIMARY KEY NOT NULL,
      session_id TEXT NOT NULL UNIQUE,
      entry_id INTEGER NOT NULL,
      mode TEXT NOT NULL,
      score INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      claimed_profile_id TEXT
    ) WITHOUT ROWID`),
    db.prepare("CREATE INDEX IF NOT EXISTS cg_ranking_claims_expiry ON cg_ranking_claims(expires_at)"),
    db.prepare(`CREATE TABLE IF NOT EXISTS cg_claimed_scores (
      profile_id TEXT NOT NULL,
      mode TEXT NOT NULL,
      score INTEGER NOT NULL,
      PRIMARY KEY (profile_id,mode)
    ) WITHOUT ROWID`)
  ]);
});

export async function rankingClaimHash(value) {
  const code = typeof value === "string" && value.trim().toLowerCase();
  if (!isPublicProfileId(code)) throw new AccountError("Enter a valid score claim code.", 400);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function prepareRankingClaim(db, hash, sessionId, mode, score, createdAt) {
  if (!hash) return {statements: [], receipt: {}};
  await setupClaims(db);
  const expiresAt = createdAt + CLAIM_LIFETIME;
  // Immediately after the guarded session update, changes() indicates acceptance
  // and last_insert_rowid() still points at the leaderboard or 110 Club entry.
  return {receipt: {claimExpiresAt: expiresAt}, statements: [
    db.prepare(`INSERT INTO cg_ranking_claims (code_hash,session_id,entry_id,mode,score,expires_at)
      SELECT ?,?,last_insert_rowid(),?,?,? WHERE changes()=1`).bind(hash, sessionId, mode, score, expiresAt),
    db.prepare(`DELETE FROM cg_ranking_claims WHERE code_hash IN (
      SELECT code_hash FROM cg_ranking_claims WHERE expires_at<=? ORDER BY expires_at LIMIT 100
    )`).bind(createdAt)
  ]};
}

export async function existingRankingClaim(db, hash, sessionId) {
  if (!hash) return {};
  await setupClaims(db);
  const row = await db.prepare(`SELECT expires_at FROM cg_ranking_claims
    WHERE code_hash=? AND session_id=? AND expires_at>? AND claimed_profile_id IS NULL`)
    .bind(hash, sessionId, Date.now()).first();
  return row ? {claimExpiresAt: row.expires_at} : {};
}

export async function redeemRankingClaim(db, hash, profileId) {
  await setupClaims(db);
  const getReceipt = () => db.prepare(`SELECT entry_id,mode,score,claimed_profile_id
    FROM cg_ranking_claims WHERE code_hash=? AND expires_at>?`).bind(hash, Date.now()).first();
  const receipt = await getReceipt();
  if (!receipt) throw new AccountError("This score code is invalid or expired.", 404);
  if (receipt.claimed_profile_id === profileId) return receipt.mode;
  if (receipt.claimed_profile_id) throw new AccountError("This score code has already been used.", 409);

  const one110 = receipt.mode === ONE110_MODE;
  const table = one110 ? "cg_one110_finishers" : "cg_leaderboard";
  const updateEntry = db.prepare(`UPDATE ${table} SET profile_id=? WHERE id=? AND profile_id IS NULL AND changes()=1`)
    .bind(profileId, receipt.entry_id);
  const statements = [db.prepare(`UPDATE cg_ranking_claims SET claimed_profile_id=?
    WHERE code_hash=? AND expires_at>? AND claimed_profile_id IS NULL`).bind(profileId, hash, Date.now()), updateEntry];
  if (!one110) {
    // The score may already have left the Top 3. Keep the best redeemed result independently.
    statements.push(db.prepare(`INSERT INTO cg_claimed_scores (profile_id,mode,score)
      SELECT claimed_profile_id,mode,score FROM cg_ranking_claims WHERE code_hash=? AND claimed_profile_id=?
      ON CONFLICT(profile_id,mode) DO UPDATE SET score=MAX(score,excluded.score)`).bind(hash, profileId));
  }
  const [claimed] = await db.batch(statements);
  if (claimed.meta?.changes === 1) return receipt.mode;
  const current = await getReceipt();
  if (current?.claimed_profile_id === profileId) return receipt.mode;
  if (!current) throw new AccountError("This score code is invalid or expired.", 404);
  throw new AccountError("This score code has already been used.", 409);
}

export async function readClaimedScores(db, profileId) {
  await setupClaims(db);
  const scores = await db.prepare(`SELECT claimed.mode,claimed.score FROM cg_claimed_scores AS claimed
    WHERE claimed.profile_id=? AND claimed.score>COALESCE((SELECT MAX(ranked.score) FROM cg_leaderboard AS ranked
      WHERE ranked.profile_id=claimed.profile_id AND ranked.mode=claimed.mode),0)
    ORDER BY claimed.mode`).bind(profileId).all();
  return scores.results;
}
