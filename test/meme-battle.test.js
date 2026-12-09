import test from "node:test";
import assert from "node:assert/strict";
import {database} from "./helpers/d1-sqlite.js";
import {multiplayerAction, loadRoom, allowedFrame} from "../src/server/multiplayer.js";

const at = Date.now();
async function call(db, input, time = at, account = null) {
  const response = await multiplayerAction(db, input, time, null, account);
  return {status: response.status, ...await response.json()};
}
async function game(settings = {}, count = 2, account = null) {
  const db = database(), created = await call(db, {action: "create", mode: "memeBattle", name: "Host", settings}, at, account);
  const host = {code: created.room.code, token: created.credentials.token};
  const people = [host];
  for (let i = 1; i < count; i++) {
    const joined = await call(db, {action: "join", code: host.code, name: "Guest " + i});
    people.push({code: host.code, token: joined.credentials.token});
  }
  const state = await call(db, {...host, action: "start"});
  return {db, host, people, state, t: state.meme.startsAt};
}
const action = (g, p, action, extra = {}, time = g.t) => call(g.db, {
  ...p, action, match: g.state.room.match, round: g.state.meme.id, ...extra
}, time);
const caption = (text, count = 1) => ({style: "impact", captions: Array.from({length: count}, () => ({top: text, bottom: ""}))});
async function next(g) {
  g.t = g.state.meme.endsAt;
  g.state = await action(g, g.host, "state");
}
async function submitAll(g) {
  for (let i = 0; i < g.people.length; i++) {
    g.state = await action(g, g.people[i], "meme-submit", caption("Caption " + i, g.state.room.settings.memeFrames));
    assert.equal(g.state.status, 200);
  }
}

test("Leonard Likes This requires a Like from all other voters in a round of at least five", async () => {
  for (const [players, lastVote, earned] of [[4, 1, false], [5, 0, false], [5, 1, true]]) {
    const account = {id: "meme-account", nickname: "Meme Player"};
    const g = await game({memeRounds: 1}, players, account);
    await submitAll(g);
    while (g.state.meme.phase === "vote") {
      const [meme] = g.state.meme.entries;
      if (meme.captions[0].top === "Caption 0") {
        for (const [index, player] of g.people.slice(1).entries()) {
          g.state = await action(g, player, "meme-vote", {meme: meme.id, value: index === players - 2 ? lastVote : 1});
          assert.equal(g.state.status, 200);
        }
      } else {
        await next(g);
      }
    }
    assert.equal(g.state.meme.phase, "favorite");
    await next(g);
    const table = await g.db.prepare("SELECT name FROM sqlite_master WHERE name='cg_profile_badges'").first();
    const badge = table && await g.db.prepare("SELECT badge FROM cg_profile_badges WHERE account_id=?").bind(account.id).first();
    assert.equal(badge?.badge === "leonard-likes-this", earned);
  }
});

test("Eight players get distinct single frames and four-panel sets, with shared frames opt-in", async () => {
  for (const [count, shared] of [[1, false], [4, false], [4, true]]) {
    const g = await game({memeFrames: count, sameMemeFrames: shared}, 8);
    const hidden = (await loadRoom(g.db, g.host.code, g.t)).state;
    const personal = await Promise.all(g.people.map(p => action(g, p, "state")));
    assert.equal(new Set(personal.flatMap(p => p.meme.frames.map(frame => frame.token))).size, count * (shared ? 1 : 8));
    for (const [i, player] of personal.entries()) {
      assert.equal(player.meme.frames.length, count);
      assert.deepEqual(player.prefetch, []);
      for (const frame of hidden.sequence) {
        const own = player.meme.frames.some(image => image.token === frame.token);
        assert.equal(!!allowedFrame(hidden, frame.token, g.t, g.people[i].token), own);
        assert.equal(allowedFrame(hidden, frame.token, g.t), null);
        assert.ok(!JSON.stringify(player).includes(frame.episode));
      }
    }
    const saved = await action(g, g.host, "meme-draft", caption("Secret caption", count));
    assert.equal(saved.meme.own.captions[0].top, "Secret caption");
    const guest = await action(g, g.people[1], "state");
    assert.deepEqual(guest.meme.entries, []);
    assert.ok(!JSON.stringify(guest).includes("Secret caption"));
    await submitAll(g);
    assert.deepEqual(g.state.meme.entries[0].frames,
      personal[Number(g.state.meme.entries[0].captions[0].top.at(-1))].meme.frames);
  }
});

test("Sequential voting reveals only the current meme, advances on the final vote and rejects stale, self and duplicate ratings", async () => {
  const g = await game({memeRounds: 1}, 3);
  const assignments = await Promise.all(g.people.map(p => action(g, p, "state")));
  await submitAll(g);
  for (let i = 0; i < 3; i++) {
    assert.equal(g.state.meme.phase, "vote");
    assert.equal(g.state.meme.presented, i + 1);
    assert.equal(g.state.meme.endsAt - g.state.meme.startsAt, 15000);
    assert.equal(g.state.meme.entries.length, 1);
    assert.deepEqual(g.state.meme.frames, []);
    const [entry] = g.state.meme.entries;
    assert.ok(!("author" in entry) && !("points" in entry));
    const owner = Number(entry.captions[0].top.at(-1));
    const hidden = (await loadRoom(g.db, g.host.code, g.t)).state;
    for (const other of assignments.flatMap(s => s.meme.frames)) {
      assert.equal(!!allowedFrame(hidden, other.token, g.t, g.host.token), entry.frames.some(frame => frame.token === other.token));
    }
    assert.equal((await action(g, g.people[owner], "meme-vote", {meme: entry.id, value: 1})).status, 403);
    assert.equal((await action(g, g.host, "meme-vote", {meme: crypto.randomUUID(), value: 1})).status, 409);
    const voters = g.people.filter((_, i) => i !== owner);
    const deadline = g.state.meme.endsAt;
    for (const [j,p] of voters.entries()) {
      g.t += 100;
      const results = await Promise.all([0, 0].map(value => action(g, p, "meme-vote", {meme: entry.id, value})));
      assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
      const accepted = results.find(result => result.status === 200);
      if (j === 0) assert.equal(accepted.meme.entries[0].id, entry.id);
      else g.state = accepted;
    }
    assert.ok(g.state.meme.startsAt < deadline);
    assert.equal(g.state.meme.startsAt, g.t);
    assert.equal((await action(g, g.host, "meme-vote", {meme: entry.id, value: 1})).status, 409);
  }
  assert.equal(g.state.meme.phase, "favorite");
  assert.equal(g.state.meme.entries.length, 3);
  const favorites = await Promise.all(g.people.map(p => action(g, p, "state")));
  const picks = await Promise.all(g.people.map((p,i) =>
    action(g,p,"meme-favorite",{meme:favorites[i].meme.entries.find(entry=>!entry.mine).id})));
  assert.ok(picks.every(result=>result.status===200));
  assert.equal(picks.filter(result=>result.meme.phase==="review").length,1);
  assert.equal((await action(g,g.host,"state")).meme.startsAt,g.t);
});

test("Independent favorite picks, disconnects, round winners, overall ties and restart", async () => {
  const g = await game({memeRounds: 2}, 3);
  for (let round = 1; round <= 2; round++) {
    if (round > 1) g.t = g.state.meme.startsAt;
    await submitAll(g);
    for (let i = 0; i < 3; i++) {
      const entry = g.state.meme.entries[0];
      if (entry.captions[0].top !== "Caption 0") await action(g, g.host, "meme-vote", {meme: entry.id, value: -1});
      await next(g);
    }
    assert.equal(g.state.meme.phase, "favorite");
    const favorite = g.state.meme.entries.find(e => e.captions[0].top === "Caption " + round);
    const own = g.state.meme.entries.find(e => e.mine);
    assert.equal((await action(g, g.host, "meme-favorite", {meme: own.id})).status, 403);
    assert.equal((await action(g, g.host, "meme-favorite", {meme: favorite.id})).meme.favorite, favorite.id);
    assert.equal((await action(g, g.host, "meme-favorite", {meme: favorite.id})).status, 409);
    if (round === 2) await action(g, g.people[1], "leave");
    await next(g);
    assert.equal(g.state.meme.phase, "review");
    const selected = g.state.meme.entries.find(e => e.id === favorite.id);
    assert.equal(selected.points, round === 1 ? -500 : -1000);
    assert.equal(selected.favorites, 1);
    await next(g);
  }
  assert.equal(g.state.room.phase, "finished");
  assert.deepEqual(g.state.meme.awards.map(e => [e.round, e.favorites]), [[1, 1], [2, 1]]);
  assert.equal(g.state.meme.rounds.length, 2);
  assert.deepEqual(g.state.room.winners, [g.state.me.id]);
  const awardFrame = g.state.meme.awards[0].frames[0];
  const finished = (await loadRoom(g.db, g.host.code, g.t)).state;
  assert.ok(allowedFrame(finished, awardFrame.token, g.t, g.host.token));
  const reset = await action(g, g.host, "reset");
  assert.equal(reset.meme, null);
  assert.ok(reset.room.players.every(p => p.score === 0));
  assert.equal(allowedFrame((await loadRoom(g.db, g.host.code, g.t)).state, awardFrame.token, g.t, g.host.token), null);
});

test("Creation expiry publishes saved captions, late polls catch up and empty rounds finish", async () => {
  const g = await game({captionTime: 30, memeRounds: 1});
  assert.equal((await action(g, g.host, "meme-submit", caption("Too early"), g.t - 1)).status, 409);
  assert.equal((await action(g, g.host, "meme-submit", caption(""))).status, 400);
  assert.equal((await action(g, g.host, "meme-draft", caption("x".repeat(181)))).status, 400);
  await action(g, g.host, "meme-draft", caption("Saved at deadline"));
  await next(g);
  assert.equal(g.state.meme.entries[0].captions[0].top, "Saved at deadline");
  const finished = await action(g, g.host, "state", {}, g.state.meme.endsAt + 28000);
  assert.equal(finished.room.phase, "finished");
  assert.equal(finished.meme.entries[0].points, 0);

  const empty = await game({memeRounds: 1});
  await next(empty);
  assert.equal(empty.state.meme.phase, "review");
  assert.deepEqual(empty.state.meme.entries, []);
  await next(empty);
  assert.equal(empty.state.room.phase, "finished");
  for (const settings of [{memeRounds: 0}, {memeRounds: 11}, {captionTime: 29}, {captionTime: 301}, {memeFrames: 2}, {sameMemeFrames: "false"}]) {
    assert.equal((await call(empty.db, {action: "create", name: "Invalid", mode: "memeBattle", settings})).status, 400);
  }
});

test("Reroll replaces a player's comic without repeating frames, changing the deadline, or discarding captions", async () => {
  const g = await game({memeFrames: 4, sameMemeFrames: true, memeReroll: true});
  const initial = g.state.meme.frames;
  assert.equal(g.state.meme.rerollsLeft, 3);
  assert.equal((await action(g, g.host, "meme-draft", caption("Keep this", 4))).status, 200);
  let current = initial;
  const seen = new Set(initial.map(frame => frame.token));
  for (let i = 0; i < 3; i++) {
    const changed = await action(g, g.host, "meme-reroll", {frame: current[0].token});
    assert.equal(changed.status, 200);
    assert.equal(changed.meme.rerollsLeft, 2 - i);
    assert.equal(changed.meme.endsAt, g.state.meme.endsAt);
    assert.equal(changed.meme.own.captions[0].top, "Keep this");
    assert.equal(changed.meme.frames.length, 4);
    for (const frame of changed.meme.frames) {
      assert.ok(!seen.has(frame.token));
      seen.add(frame.token);
    }
    const room = (await loadRoom(g.db, g.host.code, g.t)).state;
    for (const frame of current) assert.equal(allowedFrame(room, frame.token, g.t, g.host.token), null);
    assert.equal((await action(g, g.host, "meme-reroll", {frame: current[0].token})).status, 409);
    current = changed.meme.frames;
  }
  assert.equal((await action(g, g.host, "meme-reroll", {frame: current[0].token})).status, 409);
  assert.deepEqual((await action(g, g.people[1], "state")).meme.frames, initial);
  await submitAll(g);
  assert.equal(g.state.meme.phase, "vote");
});

test("Rerolls are opt-in and honor a lobby's custom limit", async () => {
  for (const memeReroll of [false, true]) {
    const g = await game({memeReroll, memeRerollLimit: 1});
    const result = await action(g, g.host, "meme-reroll", {frame: g.state.meme.frames[0].token});
    assert.equal(result.status, memeReroll ? 200 : 409);
    if (memeReroll) assert.equal(result.meme.rerollsLeft, 0);
  }
});
