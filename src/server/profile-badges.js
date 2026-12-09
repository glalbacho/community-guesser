import {oncePerDatabase} from "./schema.js";
import {readSoloGuessCount} from "./profile-stats.js";

const HALFWAY = "halfway-through";
const STREETS_AHEAD = "streets-ahead";
const DAILY_STREAK_BADGES = new Map([
  ["daily","seize-the-day"],
  ["communityle","communityle-streak"]
]);
const DAILY_STREAK_DAYS = 365;
const HALFWAY_GUESSES = 55;
const STREETS_AHEAD_GUESSES = 50;
const STREETS_BEHIND_GUESSES = 4000;
const ONE110 = "challenge:one110";
const PROGRESSIVE = "challenge:progressive";
const SINGLE_POINT_MODES = [
  "classic:easy","classic:normal","classic:hard","classic:impossible",ONE110,
  "challenge:four","challenge:endTags","challenge:timeline","challenge:episodeTimeline",
  "challenge:endTagPairs","challenge:episodeGroups"
];
const PROGRESSIVE_STREAK_SCORE = 5 * (STREETS_AHEAD_GUESSES - 1) + 1;
// Vaughnlentin's One Life, 110 milestone was confirmed by the site owner.
const VAUGHNLENTIN_PROFILE = "938dc1d6-edd3-4627-887a-4262a7a5d3c2";

export const setupProfileBadges = oncePerDatabase(async db => {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS cg_profile_badges (
      account_id TEXT NOT NULL,
      badge TEXT NOT NULL,
      PRIMARY KEY (account_id,badge)
    ) WITHOUT ROWID`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cg_profile_daily_completions (
      account_id TEXT NOT NULL,
      mode TEXT NOT NULL,
      day TEXT NOT NULL,
      PRIMARY KEY (account_id,mode,day)
    ) WITHOUT ROWID`)
  ]);
});

export async function prepareDailyCompletion(db,accountId,mode,day) {
  const badge=DAILY_STREAK_BADGES.get(mode);
  if (!badge) return [];
  await setupProfileBadges(db);
  const daysBefore=`-${DAILY_STREAK_DAYS-1} days`,daysAfter=`+${DAILY_STREAK_DAYS-1} days`;
  // Consecutive calendar dates share the same day number minus their row number.
  // Check either side of the new date so completions can commit out of order across the daily reset.
  return [
    db.prepare(`INSERT OR IGNORE INTO cg_profile_daily_completions(account_id,mode,day)
      SELECT ?,?,? WHERE changes()=1 AND NOT EXISTS (
        SELECT 1 FROM cg_profile_badges WHERE account_id=? AND badge=?
      )`).bind(accountId,mode,day,accountId,badge),
    db.prepare(`WITH dates AS (
      SELECT julianday(day)-row_number() OVER (ORDER BY day) AS streak
      FROM cg_profile_daily_completions
      WHERE account_id=? AND mode=? AND day BETWEEN date(?,?) AND date(?,?)
    )
    INSERT OR IGNORE INTO cg_profile_badges(account_id,badge)
    SELECT ?,? WHERE changes()=1 AND EXISTS (
      SELECT 1 FROM dates GROUP BY streak HAVING COUNT(*)>=?
    )`).bind(accountId,mode,day,daysBefore,day,daysAfter,accountId,badge,DAILY_STREAK_DAYS)
  ];
}

export function trackProfileStreak(state,accountId,correct) {
  if (!accountId || !correct) {
    delete state.profileStreak;
    return [];
  }
  const previous = state.profileStreak;
  const count = previous?.accountId === accountId ? previous.count + 1 : 1;
  state.profileStreak = {accountId,count};
  if (count === STREETS_AHEAD_GUESSES) return [STREETS_AHEAD];
  if (state.config.challenge === "one110" && count === HALFWAY_GUESSES) return [HALFWAY];
  return [];
}

export function recordProfileBadges(db,accountId,badges,afterGuess=false) {
  return db.prepare(`INSERT OR IGNORE INTO cg_profile_badges(account_id,badge)
    SELECT ?,value FROM json_each(?) WHERE (?=0 OR changes()=1)`)
    .bind(accountId,JSON.stringify(badges),Number(afterGuess));
}

// Keep evidence from surviving account-linked high scores even after they drop out of the Top 3.
const backfillProfileBadges = oncePerDatabase(async db => {
  await setupProfileBadges(db);
  await db.prepare("CREATE TABLE IF NOT EXISTS cg_badge_migrations (version INTEGER PRIMARY KEY)").run();
  if (await db.prepare("SELECT version FROM cg_badge_migrations WHERE version=1").first()) return;
  const scores = "SELECT profile_id,mode,score FROM cg_leaderboard WHERE profile_id IS NOT NULL UNION ALL SELECT profile_id,mode,score FROM cg_claimed_scores";
  await db.batch([
    db.prepare(`WITH scores AS (${scores}), halfway AS (
      SELECT public_id AS profile_id FROM cg_profiles WHERE public_id=?
      UNION SELECT profile_id FROM cg_one110_finishers WHERE profile_id IS NOT NULL
      UNION SELECT profile_id FROM scores WHERE mode=? AND score>=?
    ), streets AS (
      SELECT profile_id FROM halfway UNION SELECT profile_id FROM scores
      WHERE (mode IN (SELECT value FROM json_each(?)) AND score>=?) OR (mode=? AND score>=?)
    )
    INSERT OR IGNORE INTO cg_profile_badges(account_id,badge)
    SELECT p.account_id,? FROM halfway h JOIN cg_profiles p ON p.public_id=h.profile_id
    UNION ALL SELECT p.account_id,? FROM streets s JOIN cg_profiles p ON p.public_id=s.profile_id`)
      .bind(VAUGHNLENTIN_PROFILE,ONE110,HALFWAY_GUESSES,JSON.stringify(SINGLE_POINT_MODES),
        STREETS_AHEAD_GUESSES,PROGRESSIVE,PROGRESSIVE_STREAK_SCORE,HALFWAY,STREETS_AHEAD),
    db.prepare("INSERT OR IGNORE INTO cg_badge_migrations(version) VALUES (1)")
  ]);
});

export async function readProfileBadges(db,accountId,{scores,one110}) {
  await backfillProfileBadges(db);
  const guesses=await readSoloGuessCount(db,accountId);
  const {results}=await db.prepare("SELECT badge FROM cg_profile_badges WHERE account_id=?").bind(accountId).all();
  const earned=new Set(results.map(row=>row.badge));
  const inferred=[];
  if (one110 || scores.some(({mode,score})=>mode===ONE110&&score>=HALFWAY_GUESSES))
    inferred.push(HALFWAY,STREETS_AHEAD);
  if (scores.some(({mode,score})=>SINGLE_POINT_MODES.includes(mode)&&score>=STREETS_AHEAD_GUESSES ||
    mode===PROGRESSIVE&&score>=PROGRESSIVE_STREAK_SCORE)) inferred.push(STREETS_AHEAD);
  const missing=[...new Set(inferred)].filter(badge=>!earned.has(badge));
  if (missing.length) {
    await recordProfileBadges(db,accountId,missing).run();
    for (const badge of missing) earned.add(badge);
  }
  const streetsAhead=earned.has(STREETS_AHEAD);
  const streetsBehind=!streetsAhead&&guesses>=STREETS_BEHIND_GUESSES;
  return {
    halfwayThrough:earned.has(HALFWAY),streetsAhead,streetsBehind,
    ...(earned.has(DAILY_STREAK_BADGES.get("daily"))?{seizeTheDay:true}:{}),
    ...(earned.has(DAILY_STREAK_BADGES.get("communityle"))?{communityleStreak:true}:{})
  };
}
