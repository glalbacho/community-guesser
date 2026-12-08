import {oncePerDatabase} from "./schema.js";

export const DELETION_WINDOW = 30 * 24 * 60 * 60 * 1000;
const encoder = new TextEncoder();

export async function deletionHash(value) {
  const hash = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(hash), byte=>byte.toString(16).padStart(2,"0")).join("");
}

export const setupDeletion = oncePerDatabase(async db => {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS cg_account_deletions (
      account_id TEXT PRIMARY KEY NOT NULL,
      recovery_hash TEXT NOT NULL UNIQUE,
      deadline INTEGER NOT NULL,
      activated INTEGER NOT NULL DEFAULT 0,
      changed_at INTEGER NOT NULL
    )`),
    db.prepare("CREATE INDEX IF NOT EXISTS cg_account_deletions_due ON cg_account_deletions(activated,deadline)"),
    db.prepare("CREATE TABLE IF NOT EXISTS cg_deleted_accounts (fingerprint TEXT PRIMARY KEY NOT NULL, expires_at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS cg_deletion_worker (id INTEGER PRIMARY KEY, checked_at INTEGER NOT NULL)")
  ]);
});

export const visibleAccount = column=>`NOT EXISTS (
  SELECT 1 FROM cg_account_deletions deletion WHERE deletion.account_id=`+column+" AND deletion.activated=1)";
export const visibleProfile = column=>`NOT EXISTS (
  SELECT 1 FROM cg_profiles hidden_profile JOIN cg_account_deletions deletion USING(account_id)
  WHERE hidden_profile.public_id=`+column+" AND deletion.activated=1)";

export async function deletionStatus(db,id) {
  await setupDeletion(db);
  return (await db.prepare("SELECT deadline FROM cg_account_deletions WHERE account_id=? AND activated=1")
    .bind(id).first())?.deadline??null;
}

export async function accountRecentlyDeleted(db,id,at=Date.now()) {
  await setupDeletion(db);
  const tombstone=await db.prepare("SELECT 1 FROM cg_deleted_accounts WHERE fingerprint=? AND expires_at>?")
    .bind(await deletionHash(id),at).first();
  return Boolean(tombstone);
}
