import {addTextColumn, oncePerDatabase} from "./schema.js";

const summaryModes = [
  "solo:classic:normal", "solo:classic:hard", "solo:classic:impossible",
  "solo:one110", "solo:endTags", "solo:noEndTags"
];
export const profileSummaryEpisodes = `SELECT answer_episode AS episode, SUM(correct) AS correct,
  SUM(correct+missed) AS attempts, SUM(missed) AS missed
  FROM cg_profile_episode_stats
  WHERE account_id=? AND mode IN (SELECT value FROM json_each(?))
  GROUP BY answer_episode`;
export const profileSummaryModes = JSON.stringify(summaryModes);
export const countsTowardNemesis = mode => summaryModes.includes(mode);
const soloModes = {
  "classic:easy": "Classic · Easy",
  "classic:normal": "Classic · Normal",
  "classic:hard": "Classic · Hard",
  "classic:impossible": "Classic · Impossible",
  one110: "One Life, 110",
  endTags: "Only End Tag",
  noEndTags: "No End Tag",
  four: "Four Choices",
  progressive: "Progressive Reveal",
  daily: "Daily Challenge",
  communityle: "Communityle",
  timeline: "Timeline Challenge",
  episodeTimeline: "Episode Timeline",
  endTagPairs: "End Tag Match",
  episodeGroups: "Mixed Episode Timeline",
  custom: "Custom Game",
  "custom:timeline": "Custom Game · Timeline Challenge",
  "custom:episodeTimeline": "Custom Game · Episode Timeline",
  "custom:endTagPairs": "Custom Game · End Tag Match",
  "custom:episodeGroups": "Custom Game · Mixed Episode Timeline"
};
const multiplayerModes = {
  speed: "Speed",
  rankedSpeed: "Ranked Speed",
  onTheClock: "On the Clock",
  timeAttack: "Time Attack",
  survival: "Survival",
  drawGuess: "Draw & Guess",
  copyFrame: "Copy the Frame",
  telephone: "Telephone",
  memeBattle: "Meme Battle"
};
const submissionModes = new Set(["copyFrame", "telephone", "memeBattle"]);

export const setupProfileStats = oncePerDatabase(async db => {
  // Keep the existing table so the scheduled account-deletion worker covers every stat.
  await db.prepare(`CREATE TABLE IF NOT EXISTS cg_profile_episode_stats (
    account_id TEXT NOT NULL,
    episode TEXT NOT NULL,
    correct INTEGER NOT NULL,
    missed INTEGER NOT NULL,
    mode TEXT,
    answer_episode TEXT,
    PRIMARY KEY (account_id, episode)
  ) WITHOUT ROWID`).run();
  await addTextColumn(db, "cg_profile_episode_stats", "mode");
  await addTextColumn(db, "cg_profile_episode_stats", "answer_episode");
});

export function soloStatMode(config) {
  if (config.challenge === "classic") return "solo:classic:" + config.mode;
  if (config.challenge === "custom" && config.format) return "solo:custom:" + config.format;
  return "solo:" + config.challenge;
}

export function recordProfileAttempts(db, attempts) {
  // The key includes the mode, while older rows keep their original episode key.
  // Run directly after the version-checked session or lobby update.
  return db.prepare(`WITH entries AS (
      SELECT value->>'$.accountId' AS account_id, value->>'$.mode' AS mode,
        value->>'$.episode' AS answer_episode, COALESCE(value->>'$.correct',1) AS correct
      FROM json_each(?)
    )
    INSERT INTO cg_profile_episode_stats (account_id,episode,correct,missed,mode,answer_episode)
    SELECT account_id,mode||'/'||COALESCE(answer_episode,''),correct,1-correct,mode,answer_episode
    FROM entries WHERE changes()=1
    ON CONFLICT(account_id,episode) DO UPDATE SET
      correct=correct+excluded.correct, missed=missed+excluded.missed`)
    .bind(JSON.stringify(attempts));
}

export async function readProfileStats(db, accountId) {
  await setupProfileStats(db);
  const row = await db.prepare(`WITH episodes AS (${profileSummaryEpisodes})
    SELECT episode, missed, attempts AS episode_attempts,
      SUM(correct) OVER () AS total_correct, SUM(attempts) OVER () AS total_attempts
    FROM episodes
    ORDER BY missed DESC, CAST(missed AS REAL)/attempts DESC, episode ASC LIMIT 1`)
    .bind(accountId, profileSummaryModes).first();
  return {
    attempts: row?.total_attempts ?? 0,
    correct: row?.total_correct ?? 0,
    nemesis: row?.missed >= 3 ? {episode: row.episode, missed: row.missed, attempts: row.episode_attempts} : null
  };
}

export async function readSoloGuessCount(db, accountId) {
  await setupProfileStats(db);
  const {attempts} = await db.prepare(`SELECT COALESCE(SUM(correct+missed),0) AS attempts
    FROM cg_profile_episode_stats WHERE account_id=?
      AND (mode IS NULL OR (mode GLOB 'solo:*' AND answer_episode IS NOT NULL))`)
    .bind(accountId).first();
  return attempts;
}

export async function readProfileModeStats(db, accountId) {
  await setupProfileStats(db);
  const {results} = await db.prepare(`SELECT mode, SUM(correct+missed) AS attempts,
    SUM(correct) AS correct FROM cg_profile_episode_stats WHERE account_id=? GROUP BY mode`)
    .bind(accountId).all();
  const totals = new Map(results.map(({mode, attempts, correct}) => [mode, {attempts, correct}]));
  const legacy = totals.get(null) ?? {attempts: 0, correct: 0};
  const solo = Object.entries(soloModes).map(([id, label]) => {
    const mode = "solo:" + id;
    const {attempts = 0, correct = 0} = totals.get(mode) ?? {};
    return {label, attempts, correct, inSummary: summaryModes.includes(mode)};
  });
  const multiplayer = Object.entries(multiplayerModes).map(([id, label]) => {
    const {attempts = 0, correct = 0} = totals.get("multi:" + id) ?? {};
    return {label, attempts, correct: submissionModes.has(id) ? null : correct};
  });
  return {solo, multiplayer, legacy};
}

export async function readProfileEpisodeStats(db, accountId) {
  await setupProfileStats(db);
  const {results} = await db.prepare(`SELECT COALESCE(answer_episode,episode) AS episode,
    mode, correct+missed AS attempts, correct FROM cg_profile_episode_stats
    WHERE account_id=? AND (answer_episode IS NOT NULL OR mode IS NULL)
    ORDER BY mode IS NULL, mode`).bind(accountId).all();
  const episodes = Object.create(null);
  for (const {episode, mode, attempts, correct} of results) {
    const label = mode === null ? "Earlier solo guesses" : mode.startsWith("solo:")
      ? soloModes[mode.slice(5)] : multiplayerModes[mode.slice(6)];
    if (label) (episodes[episode] ??= []).push({mode, label, attempts, correct});
  }
  return episodes;
}
