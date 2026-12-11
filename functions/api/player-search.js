import {json} from "../../src/server/engine.js";
import {rateLimit} from "../../src/server/rate-limit.js";
import {visibleAccount} from "../../src/server/deletion-state.js";
import {withProfileSlugs} from "../../src/server/profile-routes.js";
import {setupFinishers} from "../../src/server/rankings-db.js";

const pageSize = 25;

export async function onRequest({request, env}) {
  if (request.method !== "GET") return json({error: "Method not allowed."}, 405);
  const params = new URL(request.url).searchParams;
  const query = (params.get("q") || "").normalize("NFC").trim();
  const pageParam = params.get("page");
  const browsing = !params.has("q") && pageParam !== null;
  const page = Number(pageParam);
  const offset = (page - 1) * pageSize;
  if (browsing) {
    if (!/^\d+$/.test(pageParam) || !Number.isSafeInteger(offset) || offset < 0)
      return json({error: "Invalid page."}, 400);
  } else if (query.length < 2 || query.length > 64) {
    return json({error: "Enter 2–64 characters."}, 400);
  }
  if (!env.DB) return json({error: "Player search is temporarily unavailable."}, 503);
  try {
    const limit = await rateLimit(env.DB, request, "player-search", 60, 300, env.DB);
    if (limit) return limit;
    await setupFinishers(env.DB);
    const publicProfiles = `SELECT account_id,public_id,nickname,
      EXISTS (SELECT 1 FROM cg_one110_finishers WHERE profile_id=cg_profiles.public_id) AS one110
      FROM cg_profiles WHERE public_id IS NOT NULL AND ${visibleAccount("cg_profiles.account_id")}`;
    const rows = browsing
      ? await env.DB.prepare(`${publicProfiles} ORDER BY nickname COLLATE NOCASE,public_id LIMIT ? OFFSET ?`)
        .bind(pageSize + 1, offset).all()
      : await env.DB.prepare(`${publicProfiles} AND instr(lower(nickname),lower(?))>0
        ORDER BY CASE WHEN lower(nickname)=lower(?) THEN 0
          WHEN instr(lower(nickname),lower(?))=1 THEN 1 ELSE 2 END,
          nickname COLLATE NOCASE,public_id LIMIT ?`).bind(query,query,query,pageSize + 1).all();
    const matches = rows.results || [];
    const named=await withProfileSlugs(env.DB,matches.slice(0,pageSize));
    return json({players: named.map(row => ({
      profileId: row.public_id, profileSlug:row.profile_slug, nickname: row.nickname, one110: Boolean(row.one110)
    })), more: matches.length>pageSize});
  } catch (error) {
    console.error("Player search API failed", error);
    return json({error: "Player search is temporarily unavailable."}, 503);
  }
}
