import {setupProfiles} from "../../src/server/accounts.js";
import {json} from "../../src/server/engine.js";
import {rateLimit} from "../../src/server/rate-limit.js";
import {profileAvatars} from "../../js/profile-options.js";

export async function onRequest({request, env}) {
  if (request.method !== "GET") return json({error: "Method not allowed."}, 405);
  const query = (new URL(request.url).searchParams.get("q") || "").trim();
  if (query.length < 2 || query.length > 64) return json({error: "Enter 2–64 characters."}, 400);
  if (!env.DB) return json({error: "Player search is temporarily unavailable."}, 503);
  try {
    const limit = await rateLimit(env.DB, request, "player-search", 60, 300, env.DB);
    if (limit) return limit;
    await setupProfiles(env.DB);
    // Literal substring matching: SQL wildcard characters are not interpreted.
    // Only public identifiers and already public profile information leave D1.
    const rows = await env.DB.prepare(`SELECT public_id,nickname,avatar FROM cg_profiles
      WHERE public_id IS NOT NULL AND instr(lower(nickname),lower(?))>0
      ORDER BY CASE WHEN lower(nickname)=lower(?) THEN 0
        WHEN instr(lower(nickname),lower(?))=1 THEN 1 ELSE 2 END,
        nickname COLLATE NOCASE,public_id LIMIT 26`).bind(query,query,query).all();
    const matches = rows.results || [];
    return json({players: matches.slice(0,25).map(row => ({
      profileId: row.public_id, nickname: row.nickname,
      avatar: Object.hasOwn(profileAvatars,row.avatar) ? {id:row.avatar,...profileAvatars[row.avatar]} : null
    })), more: matches.length>25});
  } catch (error) {
    console.error("Player search API failed", error);
    return json({error: "Player search is temporarily unavailable."}, 503);
  }
}
