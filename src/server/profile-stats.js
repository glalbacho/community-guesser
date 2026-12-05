import {oncePerDatabase} from "./schema.js";

export const setupProfileStats = oncePerDatabase(async db => {
  await db.prepare(`CREATE TABLE IF NOT EXISTS cg_profile_episode_stats (
    account_id TEXT NOT NULL,
    episode TEXT NOT NULL,
    correct INTEGER NOT NULL,
    missed INTEGER NOT NULL,
    PRIMARY KEY (account_id, episode)
  ) WITHOUT ROWID`).run();
});

export function recordProfileGuess(db, accountId, episode, correct) {
  // This goes immediately after the session update in the same D1 batch.
  return db.prepare(`INSERT INTO cg_profile_episode_stats (account_id,episode,correct,missed)
    SELECT ?,?,?,? WHERE changes()=1
    ON CONFLICT(account_id,episode) DO UPDATE SET
      correct=correct+excluded.correct, missed=missed+excluded.missed`)
    .bind(accountId, episode, Number(correct), Number(!correct));
}

export async function readProfileStats(db, accountId) {
  await setupProfileStats(db);
  const row = await db.prepare(`SELECT episode, missed, correct+missed AS episode_attempts,
      SUM(correct) OVER () AS total_correct, SUM(correct+missed) OVER () AS total_attempts
    FROM cg_profile_episode_stats WHERE account_id=?
    ORDER BY missed DESC, CAST(missed AS REAL)/(correct+missed) DESC, episode ASC LIMIT 1`)
    .bind(accountId).first();
  return {
    attempts: row?.total_attempts ?? 0,
    correct: row?.total_correct ?? 0,
    nemesis: row?.missed >= 3 ? {episode: row.episode, missed: row.missed, attempts: row.episode_attempts} : null
  };
}
