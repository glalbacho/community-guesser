import {AccountError, setupProfiles, verifiedAccountId} from "../../src/server/accounts.js";
import {json} from "../../src/server/engine.js";
import {rateLimit} from "../../src/server/rate-limit.js";
import {setupFinishers} from "../../src/server/rankings-db.js";
import {readProfileEpisodeStats,readProfileModeStats,readProfileStats} from "../../src/server/profile-stats.js";
import {readClaimedScores} from "../../src/server/ranking-claims.js";
import {readSpeedProfile} from "../../src/server/speed-ratings.js";
import {readProfileBadges} from "../../src/server/profile-badges.js";
import {resolvePublicProfile,withProfileSlugs} from "../../src/server/profile-routes.js";

export async function onRequest({request, env}) {
  if (request.method !== "GET") return json({error: "Method not allowed."}, 405);
  const params=new URL(request.url).searchParams;
  const reference=params.get("ref")??params.get("id");
  if (!reference || reference.length>101) return json({error: "Profile not found."}, 404);
  if (!env.DB) return json({error: "Profiles are temporarily unavailable."}, 503);
  try {
    const limit = await rateLimit(env.DB, request, "public-profile", 100, 300, env.DB);
    if (limit) return limit;
    await setupProfiles(env.DB);
    const profile=await resolvePublicProfile(env.DB,reference);
    if (!profile) return json({error: "Profile not found."}, 404);
    const id=profile.public_id;
    const [named]=await withProfileSlugs(env.DB,[profile]);
    let owner = false;
    if (request.headers.has("Authorization")) {
      try { owner = await verifiedAccountId(request) === profile.account_id; }
      catch (error) { if (!(error instanceof AccountError)) throw error; }
    }
    const shareStats = profile.share_stats === "1";
    const view=params.get("view");
    if (view==="stats"||view==="episode-stats") {
      const readStats=view==="episode-stats"?readProfileEpisodeStats:readProfileModeStats;
      const stats=owner||shareStats ? await readStats(env.DB,profile.account_id) : null;
      return json({nickname:profile.nickname,profileId:id,profileSlug:named.profile_slug,stats,owner,shareStats});
    }
    await setupFinishers(env.DB);
    const records = await env.DB.prepare(`SELECT mode, MAX(score) AS score FROM cg_leaderboard
      WHERE profile_id=? GROUP BY mode ORDER BY mode`).bind(id).all();
    const finisher = await env.DB.prepare("SELECT 1 AS completed FROM cg_one110_finishers WHERE profile_id=? LIMIT 1").bind(id).first();
    const stats = owner || shareStats ? await readProfileStats(env.DB, profile.account_id) : null;
    const claimedScores = await readClaimedScores(env.DB, id);
    const speed = await readSpeedProfile(env.DB, profile.account_id);
    const one110 = Boolean(finisher);
    const badges = await readProfileBadges(env.DB,profile.account_id,{scores:[...records.results,...claimedScores],one110});
    return json({nickname: profile.nickname, profileId:id, profileSlug:named.profile_slug, scores: records.results, claimedScores, one110, badges,
      favoriteEpisode: profile.favorite_episode, leastFavoriteEpisode: profile.least_favorite_episode, favoriteCharacter: profile.favorite_character, stats, owner, shareStats, ...(speed?{speed}:{})});
  } catch (error) {
    console.error("Public profile API failed", error);
    return json({error: "Profiles are temporarily unavailable."}, 503);
  }
}
