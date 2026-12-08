import {oncePerDatabase} from "./schema.js";

const initialRating = 1500;
const kFactor = 32;
const provisionalGames = 10;

const setup = oncePerDatabase(async db => {
  await db.prepare(`CREATE TABLE IF NOT EXISTS cg_speed_matches (
    sequence INTEGER PRIMARY KEY,
    match_id TEXT NOT NULL UNIQUE,
    finished_at INTEGER NOT NULL,
    player_count INTEGER NOT NULL
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS cg_speed_results (
    sequence INTEGER NOT NULL,
    account_id TEXT NOT NULL,
    nickname TEXT NOT NULL,
    score INTEGER NOT NULL,
    place INTEGER NOT NULL,
    forfeited INTEGER NOT NULL,
    before_rating REAL NOT NULL,
    rating REAL NOT NULL,
    PRIMARY KEY (sequence,account_id)
  ) WITHOUT ROWID`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS cg_speed_results_account ON cg_speed_results(account_id,sequence DESC)").run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS cg_speed_ratings (
    account_id TEXT PRIMARY KEY NOT NULL,
    rating REAL NOT NULL,
    peak REAL NOT NULL,
    games INTEGER NOT NULL,
    wins INTEGER NOT NULL,
    draws INTEGER NOT NULL,
    losses INTEGER NOT NULL
  )`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS cg_speed_ratings_rank ON cg_speed_ratings(rating DESC)").run();
});

export function speedRatings(players) {
  const compare = (a,b) => Number(!!a.forfeited) - Number(!!b.forfeited) ||
    (a.forfeited ? 0 : b.score - a.score);
  const sorted = players.slice().sort(compare);
  const winnerCount = sorted.filter(player => compare(sorted[0],player) === 0).length;
  return sorted.map(player => {
    const before = player.rating ?? initialRating;
    let delta = 0;
    for (const opponent of sorted) {
      if (opponent === player) continue;
      const order = compare(player,opponent);
      const actual = order < 0 ? 1 : order > 0 ? 0 : 0.5;
      const expected = 1 / (1 + 10 ** (((opponent.rating ?? initialRating) - before) / 400));
      delta += actual - expected;
    }
    const place = sorted.findIndex(other => compare(other,player) === 0) + 1;
    return {...player, before, rating:before + kFactor * delta / (sorted.length - 1), place,
      outcome:place !== 1 ? "loss" : winnerCount > 1 ? "draw" : "win"};
  });
}

export async function prepareSpeedResult(db, state) {
  await setup(db);
  const participants = state.players.filter(player => state.rankedPlayers.includes(player.id));
  const {results} = await db.prepare(`SELECT ids.value AS account_id, r.rating,
    (SELECT COALESCE(MAX(sequence),0) FROM cg_speed_matches) AS revision
    FROM json_each(?) ids LEFT JOIN cg_speed_ratings r ON r.account_id=ids.value`)
    .bind(JSON.stringify(participants.map(player=>player.accountId))).all();
  const existing = new Map(results.map(row=>[row.account_id,row]));
  const revision = results[0].revision;
  const entries = speedRatings(participants.map(player=>({
    id:player.id, accountId:player.accountId, name:player.name, score:player.score,
    forfeited:!!(player.left || player.rankedForfeit), rating:existing.get(player.accountId).rating
  })));
  const data = JSON.stringify(entries);
  const count = entries.length;
  // These statements follow the version-checked room update in the same D1 batch.
  const statements = [
    db.prepare(`INSERT INTO cg_speed_matches (sequence,match_id,finished_at,player_count)
      SELECT ?,?,?,? WHERE changes()=1`).bind(revision+1,state.match,state.finishedAt,count),
    db.prepare(`INSERT INTO cg_speed_results
        (sequence,account_id,nickname,score,place,forfeited,before_rating,rating)
      SELECT ?, value->>'$.accountId', value->>'$.name', value->>'$.score', value->>'$.place',
        value->>'$.forfeited', value->>'$.before', value->>'$.rating'
      FROM json_each(?) WHERE changes()=1`).bind(revision+1,data),
    db.prepare(`INSERT INTO cg_speed_ratings (account_id,rating,peak,games,wins,draws,losses)
      SELECT value->>'$.accountId',value->>'$.rating',MAX(value->>'$.rating',?),1,
        value->>'$.outcome'='win',value->>'$.outcome'='draw',value->>'$.outcome'='loss'
      FROM json_each(?) WHERE changes()=?
      ON CONFLICT(account_id) DO UPDATE SET rating=excluded.rating,peak=MAX(peak,excluded.rating),
        games=games+1,wins=wins+excluded.wins,draws=draws+excluded.draws,losses=losses+excluded.losses`)
      .bind(initialRating,data,count)
  ];
  return {revision, statements, entries:entries.map(({id,place,before,rating,forfeited})=>({
    id,place,before,rating,forfeited:!!forfeited
  }))};
}

export async function readSpeedProfile(db,accountId) {
  await setup(db);
  const snapshot = await db.prepare(`SELECT rating,peak,games,wins,draws,losses,
    (SELECT MAX(sequence) FROM cg_speed_results WHERE account_id=ratings.account_id) AS sequence
    FROM cg_speed_ratings ratings WHERE account_id=?`).bind(accountId).first();
  if (!snapshot) return null;
  const {sequence,...rating}=snapshot;
  const {results:history} = await db.prepare(`SELECT r.sequence,m.finished_at AS at,m.player_count AS players,
    r.place,r.score,r.forfeited,r.before_rating AS before,r.rating
    FROM cg_speed_results r JOIN cg_speed_matches m USING(sequence)
    WHERE r.account_id=? AND r.sequence<=? ORDER BY r.sequence DESC LIMIT 100`).bind(accountId,sequence).all();
  const matches=history.slice(0,10);
  const {results:opponents} = await db.prepare(`SELECT r.sequence,COALESCE(p.nickname,r.nickname) AS nickname,
    p.public_id AS profileId,r.place,r.score,r.forfeited FROM cg_speed_results r
    LEFT JOIN cg_profiles p ON p.account_id=r.account_id
    WHERE r.sequence IN (SELECT value FROM json_each(?)) AND r.account_id<>?
    ORDER BY r.sequence,r.place,r.nickname`)
    .bind(JSON.stringify(matches.map(match=>match.sequence)),accountId).all();
  return {...rating, provisional:rating.games<provisionalGames,
    history:history.reverse().map(({at,before,rating})=>({at,before,rating})),
    matches:matches.map(({sequence,...match})=>({...match,
      opponents:opponents.filter(entry=>entry.sequence===sequence).map(({sequence,...entry})=>entry)}))};
}

export async function readSpeedLeaderboard(db) {
  await setup(db);
  const {results} = await db.prepare(`SELECT p.public_id AS profileId,p.nickname,r.rating,r.games
    FROM cg_speed_ratings r JOIN cg_profiles p ON p.account_id=r.account_id
    WHERE p.public_id IS NOT NULL ORDER BY r.rating DESC,r.games DESC,p.public_id LIMIT 50`).all();
  return results.map(player=>({...player,provisional:player.games<provisionalGames}));
}
