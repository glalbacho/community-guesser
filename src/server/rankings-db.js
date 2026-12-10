import {AccountError, readProfile, requireActiveAccount, setupProfiles, verifiedAccountId} from "./accounts.js";
import {addTextColumn, oncePerDatabase} from "./schema.js";

export const setupLeaderboard = oncePerDatabase(async db => {
  await setupProfiles(db);
  await db.prepare("CREATE TABLE IF NOT EXISTS cg_leaderboard (id INTEGER PRIMARY KEY AUTOINCREMENT, mode TEXT NOT NULL, name TEXT NOT NULL, score INTEGER NOT NULL, created_at INTEGER NOT NULL, profile_id TEXT)").run();
  await addTextColumn(db, "cg_leaderboard", "profile_id");
  await db.prepare("CREATE INDEX IF NOT EXISTS cg_leaderboard_rank ON cg_leaderboard(mode,score DESC,created_at ASC,id ASC)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS cg_leaderboard_profile ON cg_leaderboard(profile_id) WHERE profile_id IS NOT NULL").run();
});

export const setupFinishers = oncePerDatabase(async db => {
  await db.prepare("CREATE TABLE IF NOT EXISTS cg_one110_finishers (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, created_at INTEGER NOT NULL, profile_id TEXT)").run();
  await addTextColumn(db, "cg_one110_finishers", "profile_id");
  await db.prepare("CREATE INDEX IF NOT EXISTS cg_one110_profile ON cg_one110_finishers(profile_id) WHERE profile_id IS NOT NULL").run();
  // Preserve any verified winners registered under the old Top 3 system.
  await setupLeaderboard(db);
  await db.prepare("INSERT OR IGNORE INTO cg_one110_finishers (session_id,name,created_at) SELECT 'legacy:' || id,name,created_at FROM cg_leaderboard WHERE mode='challenge:one110' AND score=110").run();
});

export async function rankingIdentity(db, request, guestName) {
  if (request.headers.has("Authorization")) {
    const accountId = await requireActiveAccount(db,await verifiedAccountId(request));
    const profile = await readProfile(db, accountId);
    if (!profile) throw new AccountError("Save your profile nickname in Account, then retry.", 409);
    return {name: profile.nickname, profileId: profile.profileId};
  }

  const name = typeof guestName === "string" ? guestName.normalize("NFC").trim().replace(/\s+/g, " ") : "";
  if (!/^[\p{L}\p{N} _.-]{1,20}$/u.test(name))
    throw new AccountError("Use a nickname of 1–20 letters, numbers, spaces, dots, underscores or hyphens.", 400);
  return {name, profileId: null};
}

export function profileLink(row,slugs) {
  if(!row.profile_id)return {};
  const profileSlug=slugs.get(row.profile_id);
  return {profileId:row.profile_id,...(profileSlug?{profileSlug}:{})};
}
