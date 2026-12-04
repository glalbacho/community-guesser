import {isPublicProfileId, setupProfiles} from "../../src/server/accounts.js";
import {json} from "../../src/server/engine.js";
import {rateLimit} from "../../src/server/rate-limit.js";
import {setupFinishers} from "../../src/server/rankings-db.js";

export async function onRequest({request, env}) {
  if (request.method !== "GET") return json({error: "Method not allowed."}, 405);
  const id = new URL(request.url).searchParams.get("id");
  if (!isPublicProfileId(id)) return json({error: "Profile not found."}, 404);
  if (!env.DB) return json({error: "Profiles are temporarily unavailable."}, 503);
  try {
    const limit = await rateLimit(env.DB, request, "public-profile", 100, 300, env.DB);
    if (limit) return limit;
    await setupProfiles(env.DB);
    const profile = await env.DB.prepare("SELECT nickname FROM cg_profiles WHERE public_id=?").bind(id).first();
    if (!profile) return json({error: "Profile not found."}, 404);
    await setupFinishers(env.DB);
    const records = await env.DB.prepare(`SELECT mode, MAX(score) AS score FROM cg_leaderboard
      WHERE profile_id=? GROUP BY mode ORDER BY mode`).bind(id).all();
    const finisher = await env.DB.prepare("SELECT 1 AS completed FROM cg_one110_finishers WHERE profile_id=? LIMIT 1").bind(id).first();
    return json({nickname: profile.nickname, scores: records.results, one110: Boolean(finisher)});
  } catch (error) {
    console.error("Public profile API failed", error);
    return json({error: "Profiles are temporarily unavailable."}, 503);
  }
}
