import {after, before, test} from "node:test";
import assert from "node:assert/strict";
import {exportJWK, generateKeyPair, SignJWT} from "jose";
import {onRequest as profileApi} from "../functions/api/profile.js";
import {onRequest as multiplayerApi} from "../functions/api/multiplayer.js";
import {database} from "./helpers/d1-sqlite.js";
import {loadRoom} from "../src/server/multiplayer.js";
import {firebaseConfig} from "../js/firebase-project.js";

const originalFetch = globalThis.fetch;
const {privateKey, publicKey} = await generateKeyPair("RS256", {extractable: true});
const publicJwk = {...await exportJWK(publicKey), kid: "test-key", alg: "RS256", use: "sig"};
const projectId = firebaseConfig.projectId;
const issuer = "https://securetoken.google.com/" + projectId;
const now = Math.floor(Date.now() / 1000);

before(() => {
  globalThis.fetch = async url => {
    assert.equal(new URL(url).href,
      "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
    return Response.json({keys: [publicJwk]});
  };
});
after(() => { globalThis.fetch = originalFetch; });

const sign = (overrides = {}) => new SignJWT({
  sub: "account-a", aud: projectId, iss: issuer, iat: now,
  exp: now + 3600, auth_time: now - 60, email_verified: true,
  email: "private@example.test", ...overrides
}).setProtectedHeader({alg: "RS256", kid: publicJwk.kid}).sign(privateKey);

function call(handler, db, path, {token, method = "GET", data} = {}) {
  return handler({
    env: {DB: db},
    request: new Request("https://example.test/api/" + path, {
      method,
      headers: token ? {Authorization: "Bearer " + token} : {},
      body: data === undefined ? undefined : JSON.stringify(data)
    })
  });
}
const profile = (db, token, nickname) => call(profileApi, db, "profile",
  nickname === undefined ? {token} : {token, method: "PUT", data: {nickname}});
const multiplayer = (db, data, token) => call(multiplayerApi, db, "multiplayer", {method: "POST", data, token});

test("Profiles require a signed, current token from the right project and a verified email", async () => {
  const db = database();
  for (const [invalidToken, status] of [
    [undefined, 401],
    [await sign({email_verified: false}), 403],
    [await sign({aud: "wrong-project"}), 401],
    [await sign({iss: issuer + "-other"}), 401],
    [await sign({sub: 123}), 401],
    [await sign({exp: now - 1}), 401],
    [await sign({auth_time: now + 100}), 401]
  ]) {
    assert.equal((await profile(db, invalidToken, "Invalid profile")).status, status);
  }
  const signed = await sign();
  const [header, payload, signature] = signed.split(".");
  const forged = [header, payload, (signature[0] === "a" ? "b" : "a") + signature.slice(1)].join(".");
  assert.equal((await profile(db, forged, "Invalid signature")).status, 401);
  assert.deepEqual(await (await profile(db, signed)).json(), {profile: null});
});

test("Profile creation and rename are keyed by the verified UID and return only the nickname", async () => {
  const db = database();
  const first = await sign();
  const second = await sign({sub: "account-b"});
  assert.equal((await profile(db, first, "   ")).status, 400);
  assert.deepEqual(await (await profile(db, first, "  Abed    Nadir  ")).json(), {profile: {nickname: "Abed Nadir"}});
  assert.deepEqual(await (await profile(db, second)).json(), {profile: null});
  assert.deepEqual(await (await profile(db, first, "Abed")).json(), {profile: {nickname: "Abed"}});
  assert.deepEqual(await (await profile(db, first)).json(), {profile: {nickname: "Abed"}});
});

test("Verified lobbies use the saved nickname and keep account IDs private while allowing guests", async () => {
  const db = database();
  const first = await sign();
  const second = await sign({sub: "account-b"});
  const create = {action: "create", mode: "speed", name: "Browser supplied name"};
  assert.equal((await multiplayer(db, create, "invalid")).status, 401);
  assert.equal((await multiplayer(db, create, first)).status, 409);
  await profile(db, first, "First profile");
  await profile(db, second, "Second profile");
  const created = await (await multiplayer(db, create, first)).json();
  assert.equal(created.me.account, true);
  assert.equal(created.room.players[0].name, "First profile");
  assert.doesNotMatch(JSON.stringify(created), /account-a|private@example\.test/);
  const code = created.room.code;
  assert.equal((await loadRoom(db, code)).state.players[0].accountId, "account-a");

  const guest = await (await multiplayer(db, {action: "join", code, name: "Guest", accountId: "account-b"})).json();
  assert.equal(guest.me.account, undefined);
  assert.equal((await loadRoom(db, code)).state.players[1].accountId, undefined);
  const joined = await (await multiplayer(db, {action: "join", code, token: guest.credentials.token}, second)).json();
  assert.equal(joined.me.account, true);
  assert.equal(joined.room.players[2].name, "Second profile");
  assert.equal((await multiplayer(db, {action: "join", code}, second)).status, 409);
  const poll = await multiplayer(db, {action: "state", code, token: joined.credentials.token});
  assert.equal(poll.status, 200);
  assert.doesNotMatch(await poll.text(), /account-b|private@example\.test/);
});
