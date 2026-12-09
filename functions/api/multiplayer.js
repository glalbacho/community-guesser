import {json} from "../../src/server/engine.js";
import {bearerToken, multiplayerAction} from "../../src/server/multiplayer.js";
import {MAX_DRAWING_BYTES} from "../../src/server/drawing-storage.js";
import {boundedBody} from "../../src/server/request-body.js";
import {rateLimit, rateLimitSession} from "../../src/server/rate-limit.js";
import {AccountError, lobbyAccount} from "../../src/server/accounts.js";

export async function onRequest({request, env}) {
  if (!env.DB) return json({error: "The multiplayer database is not connected."}, 503);
  if (request.method !== "POST") return json({error: "Method not allowed."}, 405);
  try {
    const db = env.DB.withSession ? env.DB.withSession("first-primary") : env.DB;
    const mime = request.headers.get("Content-Type");
    const binary = mime === "image/png" || mime === "image/webp";
    let input;
    if (binary) {
      const query = new URL(request.url).searchParams;
      const action = query.get("action"), step = query.get("step");
      if (!["drawing-draft", "drawing-submit"].includes(action) || !/^\d{1,2}$/.test(step || "")) {
        return json({error: "Invalid drawing request."}, 400);
      }
      input = {action, step: Number(step), code: query.get("code"), match: query.get("match"), token: bearerToken(request)};
      if (!input.token) return json({error: "Your lobby session is unavailable. Join again."}, 403);
    } else {
      const body = await boundedBody(request, 8192);
      if (!body) return json({error: "Request too large."}, 413);
      input = JSON.parse(new TextDecoder().decode(body));
      if (!input || typeof input !== "object" || Array.isArray(input)) return json({error: "Invalid request."}, 400);
    }
    const reading = input.action === "state";
    const drafting = ["meme-draft", "drawing-draft"].includes(input.action);
    // Use the stable binding as the cache key across requests, not the per-request D1 session.
    const pollDatabase = reading ? env.DB : undefined;
    const limit = await rateLimit(db, request, reading ? "mp-read" : drafting ? "mp-draft" : "mp-action",
      reading ? 16000 : drafting ? 2400 : 300, 300, pollDatabase);
    if (limit) return limit;
    const joining = ["create", "join"].includes(input.action);
    const playerLimit = input.action === "list" ? await rateLimit(db, request, "mp-list", 60, 300)
      : joining ? await rateLimit(db, request, "mp-join", 30, 300)
      : await rateLimitSession(db, reading ? "mp-player-read" : drafting ? "mp-player-draft" : "mp-player-action",
        input.token, reading ? 1500 : 180, 300, pollDatabase);
    if (playerLimit) return playerLimit;
    const bytes = binary ? await boundedBody(request, MAX_DRAWING_BYTES) : null;
    if (binary && !bytes) return json({error: "Drawing too large."}, 413);
    const account = joining && request.headers.has("Authorization") ? await lobbyAccount(db, request) : null;
    return await multiplayerAction(db, input, Date.now(), binary ? {bytes, mime} : null, account, env.DB);
  } catch (error) {
    if (error instanceof AccountError) return json({error: error.message}, error.status);
    if (error instanceof SyntaxError) return json({error: "Invalid JSON."}, 400);
    console.error("Multiplayer API failed", error);
    return json({error: "Multiplayer is temporarily unavailable. Please reconnect."}, 503);
  }
}
