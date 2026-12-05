import {AccountError, readProfile, saveProfile, verifiedAccountId} from "../../src/server/accounts.js";
import {isEpisode, json} from "../../src/server/engine.js";
import {rateLimit} from "../../src/server/rate-limit.js";
import {boundedBody} from "../../src/server/request-body.js";
import {profileAvatars} from "../../js/profile-options.js";

export async function onRequest({request, env}) {
  if (!env.DB) return json({error: "Accounts are temporarily unavailable."}, 503);
  if (!["GET", "PUT"].includes(request.method)) return json({error: "Method not allowed."}, 405);
  try {
    const writing = request.method === "PUT";
    const limit = await rateLimit(env.DB, request, writing ? "profile-write" : "profile-read", writing ? 20 : 100);
    if (limit) return limit;
    const id = await verifiedAccountId(request);
    if (!writing) return json({profile: await readProfile(env.DB, id)});

    const body = await boundedBody(request, 1024);
    if (!body) return json({error: "Request too large."}, 413);
    const input = JSON.parse(new TextDecoder().decode(body));
    const {nickname, favoriteEpisode, avatar, shareStats} = input ?? {};
    if (favoriteEpisode != null && !isEpisode(favoriteEpisode))
      return json({error: "Choose a valid favorite episode."}, 400);
    if (avatar != null && (typeof avatar !== "string" || !Object.hasOwn(profileAvatars, avatar)))
      return json({error: "Choose an available avatar."}, 400);
    if (shareStats !== undefined && typeof shareStats !== "boolean")
      return json({error: "Choose whether to share your play stats."}, 400);
    return json({profile: await saveProfile(env.DB, id, nickname, {favoriteEpisode, avatar, shareStats})});
  } catch (error) {
    if (error instanceof AccountError) return json({error: error.message}, error.status);
    if (error instanceof SyntaxError) return json({error: "Invalid request."}, 400);
    console.error("Profile API failed", error);
    return json({error: "Accounts are temporarily unavailable. Please retry."}, 503);
  }
}
