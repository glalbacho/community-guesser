import {createRemoteJWKSet, errors, jwtVerify} from "jose";
import {firebaseConfig} from "../../js/firebase-project.js";
import {MAX_NICKNAME_LENGTH, normalizeNickname} from "./nicknames.js";
import {addTextColumn, oncePerDatabase} from "./schema.js";
import {accountRecentlyDeleted, deletionHash, deletionStatus, setupDeletion, visibleAccount} from "./deletion-state.js";
import {setupProfileRoutes, withProfileSlugs} from "./profile-routes.js";

export {isPublicProfileId} from "./profile-routes.js";

const issuer = "https://securetoken.google.com/" + firebaseConfig.projectId;
const keys = createRemoteJWKSet(new URL(
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
), {timeoutDuration: 4000});

export class AccountError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function verifiedAccount(request) {
  const authorization = request.headers.get("Authorization");
  const token = authorization?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i)?.[1];
  if (!token || token.length > 4096) throw new AccountError("Sign in to your account first.", 401);

  let claims;
  try {
    ({payload: claims} = await jwtVerify(token, keys, {
      algorithms: ["RS256"],
      issuer,
      audience: firebaseConfig.projectId,
      requiredClaims: ["sub", "exp", "iat", "auth_time"],
      maxTokenAge: "1h"
    }));
  } catch (error) {
    if (error instanceof errors.JWKSTimeout || error instanceof TypeError ||
        error.code === "ERR_JOSE_GENERIC") {
      throw new AccountError("Account sign-in is temporarily unavailable.", 503);
    }
    throw new AccountError("Your account session is invalid or expired. Sign in again.", 401);
  }

  if (typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 128 || claims.aud !== firebaseConfig.projectId ||
      !Number.isInteger(claims.auth_time) || claims.auth_time > claims.iat) {
    throw new AccountError("Your account session is invalid. Sign in again.", 401);
  }
  if (claims.email_verified !== true) throw new AccountError("Confirm your email address first.", 403);
  return {id:claims.sub,email:claims.email,authenticatedAt:claims.auth_time*1000};
}

export async function verifiedAccountId(request) {
  return (await verifiedAccount(request)).id;
}

export async function requireActiveAccount(db,id) {
  if (await deletionStatus(db,id)) throw new AccountError("This account is scheduled for deletion. Use the recovery email to restore it.",423);
  if (await accountRecentlyDeleted(db,id)) throw new AccountError("This account was deleted. Sign out to continue.",401);
  return id;
}

export const setupProfiles = oncePerDatabase(async db => {
  await setupDeletion(db);
  await setupProfileRoutes(db);
  await db.prepare(`CREATE TABLE IF NOT EXISTS cg_profiles (
    account_id TEXT PRIMARY KEY NOT NULL,
    nickname TEXT NOT NULL,
    public_id TEXT
  )`).run();
  for (const column of ["public_id", "favorite_episode", "least_favorite_episode", "favorite_character", "share_stats"]) {
    await addTextColumn(db, "cg_profiles", column);
  }
  await db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS cg_profiles_public ON cg_profiles(public_id)").run();
});

export async function readProfile(db, accountId) {
  await setupProfiles(db);
  const query = "SELECT account_id,nickname,public_id,favorite_episode,least_favorite_episode,favorite_character,share_stats FROM cg_profiles WHERE account_id=? AND "+visibleAccount("cg_profiles.account_id");
  let profile = await db.prepare(query).bind(accountId).first();
  if (profile && !profile.public_id) {
    await db.prepare("UPDATE cg_profiles SET public_id=? WHERE account_id=? AND public_id IS NULL")
      .bind(crypto.randomUUID(), accountId).run();
    profile = await db.prepare(query).bind(accountId).first();
  }
  if(!profile)return null;
  const [named]=await withProfileSlugs(db,[profile]);
  return {nickname:profile.nickname,profileId:profile.public_id,profileSlug:named.profile_slug,
    favoriteEpisode:profile.favorite_episode,leastFavoriteEpisode:profile.least_favorite_episode,favoriteCharacter:profile.favorite_character,shareStats:profile.share_stats==="1"};
}

export async function saveProfile(db, accountId, value, {favoriteEpisode, leastFavoriteEpisode, favoriteCharacter, shareStats} = {}) {
  const nickname = normalizeNickname(value);
  if (!nickname) {
    throw new AccountError(`Use a nickname of 1–${MAX_NICKNAME_LENGTH} characters with letters, numbers, spaces or _ . ' -.`, 400);
  }
  await setupProfiles(db);
  await requireActiveAccount(db,accountId);
  const sharingPreference = shareStats === undefined ? null : shareStats ? "1" : "0";
  const fingerprint=await deletionHash(accountId);
  const saved=await db.prepare(`INSERT INTO cg_profiles (account_id,nickname,public_id,favorite_episode,least_favorite_episode,favorite_character,share_stats)
    SELECT ?,?,?,?,?,?,? WHERE `+visibleAccount("?")+`
      AND NOT EXISTS (SELECT 1 FROM cg_deleted_accounts WHERE fingerprint=? AND expires_at>?)
    ON CONFLICT(account_id) DO UPDATE SET nickname=excluded.nickname,
      public_id=COALESCE(cg_profiles.public_id,excluded.public_id),
      favorite_episode=CASE WHEN ? THEN excluded.favorite_episode ELSE cg_profiles.favorite_episode END,
      least_favorite_episode=CASE WHEN ? THEN excluded.least_favorite_episode ELSE cg_profiles.least_favorite_episode END,
      favorite_character=CASE WHEN ? THEN excluded.favorite_character ELSE cg_profiles.favorite_character END,
      share_stats=COALESCE(?,cg_profiles.share_stats)`)
    .bind(accountId, nickname, crypto.randomUUID(), favoriteEpisode ?? null, leastFavoriteEpisode ?? null, favoriteCharacter ?? null,
      sharingPreference ?? "1", accountId, fingerprint, Date.now(), Number(favoriteEpisode !== undefined),
      Number(leastFavoriteEpisode !== undefined), Number(favoriteCharacter !== undefined), sharingPreference).run();
  if (!saved.meta?.changes) await requireActiveAccount(db,accountId);
  return readProfile(db, accountId);
}

export async function lobbyAccount(db, request) {
  const id = await requireActiveAccount(db,await verifiedAccountId(request));
  const profile = await readProfile(db, id);
  if (!profile) throw new AccountError("Save your profile nickname before entering a lobby with your account.", 409);
  return {id, nickname: profile.nickname};
}
