import {AccountError} from "../../src/server/accounts.js";
import {json} from "../../src/server/engine.js";
import {rateLimit} from "../../src/server/rate-limit.js";
import {rankingClaimHash, redeemRankingClaim} from "../../src/server/ranking-claims.js";
import {rankingIdentity} from "../../src/server/rankings-db.js";
import {boundedBody} from "../../src/server/request-body.js";

export async function onRequest({request, env}) {
  if (request.method !== "POST") return json({error: "Method not allowed."}, 405);
  if (!env.DB) return json({error: "Score claims are temporarily unavailable."}, 503);
  try {
    const limited = await rateLimit(env.DB, request, "ranking-claim", 20);
    if (limited) return limited;
    if (!request.headers.has("Authorization")) throw new AccountError("Sign in to your account first.", 401);
    const {profileId} = await rankingIdentity(env.DB, request);
    const body = await boundedBody(request, 512);
    if (!body) return json({error: "Request too large."}, 413);
    const input = JSON.parse(new TextDecoder().decode(body));
    const hash = await rankingClaimHash(input?.code);
    const mode = await redeemRankingClaim(env.DB, hash, profileId);
    return json({profileId, mode});
  } catch (error) {
    if (error instanceof AccountError) return json({error: error.message}, error.status);
    if (error instanceof SyntaxError) return json({error: "Invalid request."}, 400);
    console.error("Score claim API failed", error);
    return json({error: "Score claims are temporarily unavailable. Please retry."}, 503);
  }
}
