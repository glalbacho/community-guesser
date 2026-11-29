import {allowedDrawing, bearerToken, loadRoom} from "../../../../../src/server/multiplayer.js";
import {readDrawing} from "../../../../../src/server/drawing-storage.js";
import {rateLimit} from "../../../../../src/server/rate-limit.js";

export async function onRequestGet({params, env, request}) {
  const notFound = () => new Response("Not found", {status: 404, headers: {"Cache-Control": "no-store"}});
  if (!env.DB) return new Response("Unavailable", {status: 503});
  const token = bearerToken(request);
  if (!token) return notFound();
  try {
    const db = env.DB.withSession ? env.DB.withSession("first-primary") : env.DB;
    const limit = await rateLimit(db, request, "mp-drawing-image", 2400, 300);
    if (limit) return limit;
    const at = Date.now();
    const row = await loadRoom(db, params.room, at);
    if (!row || !allowedDrawing(row.state, params.id, at, token)) return notFound();
    return await readDrawing(db, {id: params.id, room: params.room, match: row.state.match}, at) || notFound();
  } catch (error) {
    console.error("Multiplayer drawing failed", error);
    return new Response("Image temporarily unavailable", {status: 503});
  }
}
