import test from "node:test";
import assert from "node:assert/strict";
import {database} from "./helpers/d1-sqlite.js";
import {multiplayerAction, loadRoom, allowedFrame, allowedDrawing} from "../src/server/multiplayer.js";
import {DRAWING_TTL, MAX_DRAWING_BYTES, cleanupDrawings, readDrawing, validDrawing} from "../src/server/drawing-storage.js";
import {onRequest as multiplayerAPI} from "../functions/api/multiplayer.js";
import {onRequestGet as drawingAPI} from "../functions/api/multiplayer/drawing/[room]/[id].js";
import {onRequestGet as frameAPI} from "../functions/api/multiplayer/frame/[room]/[token].js";

const png = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZ0AAAAASUVORK5CYII=", "base64"));
// An opaque 16×16 Chromium canvas export, including VP8X and ICCP chunks.
const browserWebp = new Uint8Array(Buffer.from(
  "UklGRiACAABXRUJQVlA4WAoAAAAgAAAADwAADwAASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABh" +
  "Y3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" +
  "AAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAAB" +
  "UAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAA" +
  "AAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9Y" +
  "WVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAM" +
  "ZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADZWUDggMgAAAPABAJ0BKhAAEAABABwloAJ0ugH4AASD" +
  "AAD++U8//62D+tg/rYP/rYP/5Ka/xtx2AAAA", "base64"));
const upload = {mime: "image/png", bytes: png};
async function game(mode, settings = {}, count = 3) {
  const db = database(), people = [], g = {db, people, at: Date.now()};
  const created = await call(g, {}, "create", {mode, name: "Host", settings});
  const code = created.room.code;
  people.push({code, token: created.credentials.token, id: created.me.id});
  for (let i = 1; i < count; i++) {
    const joined = await call(g, {code}, "join", {name: "Guest " + i});
    people.push({code, token: joined.credentials.token, id: joined.me.id});
  }
  g.started = await call(g, people[0], "start");
  return g;
}
async function call(g, p, action, extra = {}, image = null) {
  const response = await multiplayerAction(g.db, {...p, action, match: g.started?.room.match, ...extra}, g.at, image);
  return {status: response.status, ...await response.json()};
}
const submit = (g, p, step, image = upload) => call(g, p, "drawing-submit", {step}, image);
const row = g => loadRoom(g.db, g.people[0].code, g.at);
const drawingId = state => state.drawing.task.draft.token;
const getDrawing = (g, id, credential) => drawingAPI({
  params: {room: g.people[0].code, id}, env: {DB: g.db},
  request: new Request("https://example.test/api/multiplayer/drawing", credential ? {headers: {Authorization: "Bearer " + credential}} : {})
});

test("Copy the Frame authenticates assets, preserves drafts at expiry and resolves the full chains", async () => {
  const g = await game("copyFrame", {drawingRounds: 2, drawingTime: 20, decreasingTime: true});
  const [a,b,c] = g.people;
  const initial = await Promise.all(g.people.map(p => call(g, p, "state")));
  const original = initial.map(snapshot => snapshot.drawing.task.source.value);
  assert.equal(new Set(original).size, 3);
  assert.ok(initial.every(s => s.drawing.results === null && s.drawing.task.deadline === g.at + 20000));
  let stored = (await row(g)).state;
  assert.equal(allowedFrame(stored, original[0], g.at, b.token), null);
  assert.equal(allowedFrame(stored, original[0], g.at), null);
  assert.ok(allowedFrame(stored, original[0], g.at, a.token));
  const request = new Request("https://example.test");
  const frameResponse = await frameAPI({request, params: {room: a.code, token: original[0]}, env: {DB: g.db}});
  assert.equal(frameResponse.status, 404);
  assert.equal((await call(g, a, "drawing-submit", {step: 0, value: crypto.randomUUID()})).status, 400);
  const draft = await call(g, a, "drawing-draft", {step: 0}, upload);
  const id = drawingId(draft);
  const replaced = await call(g, a, "drawing-draft", {step: 0}, upload);
  assert.equal(drawingId(replaced), id);
  assert.equal((await getDrawing(g, id)).status, 404);
  assert.equal((await getDrawing(g, id, b.token)).status, 404);
  const ownImage = await getDrawing(g, id, a.token);
  assert.equal(ownImage.status, 200);
  assert.equal(ownImage.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(new Uint8Array(await ownImage.arrayBuffer()), png);
  assert.equal((await submit(g, b, 0)).status, 200);
  g.at += 20000;
  const next = await call(g, b, "state");
  assert.equal(next.drawing.task.step, 1);
  assert.equal(next.drawing.task.deadline, g.at + 16000);
  assert.equal(next.drawing.task.source.value, id);
  assert.equal((await call(g, a, "state")).drawing.task.source.value, null);
  assert.equal((await getDrawing(g, id, b.token)).status, 200);
  assert.equal((await getDrawing(g, id, c.token)).status, 404);
  assert.equal((await getDrawing(g, id, a.token)).status, 404);
  assert.equal((await submit(g, a, 0)).status, 409);
  const duplicate = await Promise.all([submit(g, a, 1), submit(g, a, 1), submit(g, b, 1), submit(g, c, 1)]);
  assert.deepEqual(duplicate.map(r => r.status).sort(), [200, 200, 200, 409]);
  const finished = await call(g, c, "state");
  assert.equal(finished.room.phase, "finished");
  assert.equal(finished.drawing.task, null);
  assert.equal(finished.drawing.results[0].history[0].value, id);
  assert.ok(finished.drawing.results.every(chain => chain.episode && chain.history.length === 2));
  assert.equal((await getDrawing(g, id, c.token)).status, 200);
  const count = async () => (await g.db.prepare("SELECT count(*) AS n FROM cg_mp_drawings").first()).n;
  assert.equal(await count(), 5);
  await call(g, a, "reset");
  assert.equal(await count(), 0);
  assert.equal((await getDrawing(g, id, c.token)).status, 404);
  stored = (await row(g)).state;
  assert.equal(allowedFrame(stored, original[0], g.at, a.token), null);
});

test("Telephone passes only the immediate description or drawing, including after explicit departure", async () => {
  const g = await game("telephone", {drawingRounds: 3, drawingTime: 25});
  const [a,b,c] = g.people;
  const uploads = await Promise.all(g.people.map(p => submit(g, p, 0)));
  assert.ok(uploads.every(result => result.status === 200));
  assert.equal(uploads.filter(result => result.drawing.task.step === 1).length, 1);
  const previous = await call(g, b, "state");
  assert.equal(previous.drawing.task.kind, "describe");
  assert.equal(previous.drawing.task.deadline, g.at + 25000);
  const drawing = previous.drawing.task.source.value;
  assert.equal(previous.drawing.task.source.kind, "draw");
  assert.equal((await submit(g, b, 1)).status, 400);
  await call(g, a, "drawing-submit", {step: 1, value: "A quiet room"});
  await call(g, b, "drawing-submit", {step: 1, value: "A bright hat"});
  const left = await call(g, c, "leave");
  assert.equal(left.drawing, undefined);
  const current = await call(g, b, "state");
  assert.equal(current.drawing.task.step, 2);
  assert.deepEqual(current.drawing.task.source, {kind: "describe", value: "A quiet room"});
  assert.ok(!JSON.stringify(current).includes(drawing));
  assert.equal((await getDrawing(g, drawing, b.token)).status, 404);
  await Promise.all([submit(g, a, 2), submit(g, b, 2)]);
  const finished = await call(g, a, "state");
  assert.equal(finished.room.phase, "finished");
  assert.ok(finished.drawing.results.every(chain => chain.history.map(entry => entry.kind).join() === "draw,describe,draw"));
  assert.equal(finished.drawing.results[0].history[1].value, "A bright hat");
  assert.equal((await getDrawing(g, drawing, c.token)).status, 404);
});

test("Draw & Guess uses independent rounds and keeps answers hidden, even with two players", async () => {
  const defaults = await game("drawGuess");
  assert.equal(defaults.started.room.settings.drawingRounds, 3);
  assert.equal(defaults.started.drawing.task.deadline, defaults.at + 60000);
  const g = await game("drawGuess", {drawingRounds: 4}, 2);
  const stored = (await row(g)).state;
  for (let step = 0; step < 4; step++) {
    const snapshots = await Promise.all(g.people.map(p => call(g, p, "state")));
    assert.ok(snapshots.every(s => s.drawing.task.kind === "draw" && s.drawing.task.step === step));
    assert.ok(snapshots.every(s => stored.sequence.every(f => !JSON.stringify(s).includes(f.episode))));
    await Promise.all(g.people.map(p => submit(g, p, step)));
  }
  const [a,b] = g.people;
  const guesses = await Promise.all(g.people.map(p => call(g, p, "state")));
  assert.ok(guesses.every(s => s.drawing.task.kind === "guess" && s.drawing.task.source.kind === "draw"));
  assert.equal((await call(g, a, "drawing-submit", {step: 4, value: "S99E99"})).status, 400);
  assert.equal((await call(g, a, "drawing-draft", {step: 4, value: stored.sequence[1].episode})).status, 200);
  assert.equal((await call(g, b, "drawing-submit", {step: 4, value: stored.sequence[1].episode})).status, 200);
  g.at += 60000;
  const finished = await call(g, a, "state");
  assert.equal(finished.room.phase, "finished");
  assert.deepEqual(finished.room.winners, [a.id]);
  assert.deepEqual(finished.drawing.results.map(chain => chain.history.at(-1).correct), [false, true]);
  const chain = finished.drawing.results[1], ref = chain.history[0].value;
  assert.equal(chain.history.length, 5);
  assert.equal(chain.history.at(-1).author, a.id);
  assert.equal(allowedDrawing((await row(g)).state, ref, g.at, a.token), true);
  assert.ok(await readDrawing(g.db, {id: ref, room: a.code, match: finished.room.match}, g.at + DRAWING_TTL - 1));
  await cleanupDrawings(g.db, g.at + DRAWING_TTL);
  assert.equal((await g.db.prepare("SELECT count(*) AS n FROM cg_mp_drawings").first()).n, 0);
});

test("Drawing HTTP API accepts bounded raster uploads and rejects other payloads", async () => {
  const g = await game("copyFrame");
  const [a,b] = g.people;
  const post = ({token = a.token, mime = "image/png", bytes = png, match = g.started.room.match} = {}) =>
    multiplayerAPI({env: {DB: g.db}, request: new Request(
      "https://example.test/api/multiplayer?action=drawing-draft&code=" + a.code + "&match=" + match + "&step=0",
      {method: "POST", headers: {Authorization: "Bearer " + token, "Content-Type": mime}, body: bytes})});
  assert.equal((await post({token: ""})).status, 403);
  assert.equal((await post({token: crypto.randomUUID()})).status, 403);
  assert.equal((await post({token: b.token, match: crypto.randomUUID()})).status, 409);
  assert.equal((await post({bytes: new Uint8Array(MAX_DRAWING_BYTES + 1)})).status, 413);
  assert.equal((await post({bytes: new Uint8Array(150)})).status, 400);
  assert.equal((await post({mime: "image/webp"})).status, 400);
  const response = await post();
  assert.equal(response.status, 200);
  const draft = drawingId(await response.json());
  assert.ok(draft);
  const webp = await post({mime: "image/webp", bytes: browserWebp});
  assert.equal(webp.status, 200);
  assert.equal(drawingId(await webp.json()), draft);
  const animated = browserWebp.slice();
  animated[20] |= 2;
  assert.equal(validDrawing(animated, "image/webp"), false);
  const oversized = png.slice();
  new DataView(oversized.buffer).setUint32(16, 100000);
  assert.equal(validDrawing(oversized, "image/png"), false);
});

test("Telephone allows only the host to reveal one contribution per chain in sync",async()=>{
  const g=await game("telephone",{drawingRounds:2},2);
  const [a,b]=g.people;
  await Promise.all(g.people.map(p=>submit(g,p,0)));
  await Promise.all(g.people.map(p=>call(g,p,"drawing-submit",{step:1,value:"A description"})));
  const initial=await call(g,b,"state");
  assert.equal(initial.room.phase,"finished");
  assert.deepEqual(initial.drawing.reveals,[0,0]);
  assert.equal((await call(g,b,"drawing-reveal",{chain:0,revealed:0})).status,403);
  const first=await call(g,a,"drawing-reveal",{chain:0,revealed:0});
  assert.equal(first.status,200);
  assert.deepEqual(first.drawing.reveals,[1,0]);
  assert.deepEqual((await call(g,b,"state")).drawing.reveals,[1,0]);
  assert.equal((await call(g,a,"drawing-reveal",{chain:0,revealed:0})).status,409);
  assert.deepEqual((await call(g,a,"drawing-reveal",{chain:1,revealed:0})).drawing.reveals,[1,1]);
  assert.deepEqual((await call(g,a,"drawing-reveal",{chain:0,revealed:1})).drawing.reveals,[2,1]);
  assert.deepEqual((await call(g,b,"state")).drawing.reveals,[2,1]);
});
