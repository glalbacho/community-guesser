import {CHARACTERS} from "../../src/characters.js";
import {AccountError, readProfile, requireActiveAccount, saveProfile, verifiedAccountId} from "../../src/server/accounts.js";
import {deletionWorkerReady} from "../../src/server/account-deletion.js";
import {accountRecentlyDeleted, deletionStatus} from "../../src/server/deletion-state.js";
import {isEpisode, json} from "../../src/server/engine.js";
import {rateLimit} from "../../src/server/rate-limit.js";
import {boundedBody} from "../../src/server/request-body.js";

export async function onRequest({request, env}) {
  if (!env.DB) return json({error: "Accounts are temporarily unavailable."}, 503);
  if (!["GET", "PUT"].includes(request.method)) return json({error: "Method not allowed."}, 405);
  try {
    const writing = request.method === "PUT";
    const limit = await rateLimit(env.DB, request, writing ? "profile-write" : "profile-read", writing ? 20 : 100);
    if (limit) return limit;
    const id = await verifiedAccountId(request);
    if (!writing) {
      if(await accountRecentlyDeleted(env.DB,id))return json({error:"This account was deleted. Sign out to continue."},401);
      const deadline=await deletionStatus(env.DB,id);
      if(deadline)return json({profile:null,deletionDeadline:deadline});
      const canDelete=env.ACCOUNT_DELETION&&await deletionWorkerReady(env.DB);
      return json({profile:await readProfile(env.DB,id),...(canDelete?{canDelete:true}:{})});
    }
    await requireActiveAccount(env.DB,id);

    const body = await boundedBody(request, 1024);
    if (!body) return json({error: "Request too large."}, 413);
    const input = JSON.parse(new TextDecoder().decode(body));
    const {nickname, favoriteEpisode, leastFavoriteEpisode, favoriteCharacter, shareStats} = input ?? {};
    if (favoriteEpisode != null && !isEpisode(favoriteEpisode))
      return json({error: "Choose a valid favorite episode."}, 400);
    if (leastFavoriteEpisode != null && !isEpisode(leastFavoriteEpisode))
      return json({error: "Choose a valid least favorite episode."}, 400);
    if (favoriteCharacter != null && !CHARACTERS.some(([name]) => name === favoriteCharacter))
      return json({error: "Choose a valid favorite character."}, 400);
    if (shareStats !== undefined && typeof shareStats !== "boolean")
      return json({error: "Choose whether to share your play stats."}, 400);
    return json({profile: await saveProfile(env.DB, id, nickname, {favoriteEpisode, leastFavoriteEpisode, favoriteCharacter, shareStats})});
  } catch (error) {
    if (error instanceof AccountError) return json({error: error.message}, error.status);
    if (error instanceof SyntaxError) return json({error: "Invalid request."}, 400);
    console.error("Profile API failed", error);
    return json({error: "Accounts are temporarily unavailable. Please retry."}, 503);
  }
}
