import {after, before, test} from "node:test";
import assert from "node:assert/strict";
import {exportJWK, generateKeyPair, SignJWT} from "jose";
import {onRequest as profileApi} from "../functions/api/profile.js";
import {onRequest as multiplayerApi} from "../functions/api/multiplayer.js";
import {database} from "./helpers/d1-sqlite.js";
import {loadRoom} from "../src/server/multiplayer.js";
import {firebaseConfig} from "../js/firebase-project.js";
import {onRequest as leaderboardApi} from "../functions/api/leaderboard.js";
import {onRequest as finisherApi} from "../functions/api/one110.js";
import {onRequest as publicProfileApi} from "../functions/api/public-profile.js";
import {onRequest as rankingClaimApi} from "../functions/api/ranking-claim.js";
import {onRequest as gameApi} from "../functions/api/game.js";
import {EPISODES, load, setup, start} from "../src/server/engine.js";
import {setupFinishers} from "../src/server/rankings-db.js";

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

function call(handler, db, path, {token, ip, method = "GET", data} = {}) {
  return handler({
    env: {DB: db},
    request: new Request("https://example.test/api/" + path, {
      method,
      headers: {...(token?{Authorization:"Bearer "+token}:{}),...(ip?{"CF-Connecting-IP":ip}:{})},
      body: data === undefined ? undefined : JSON.stringify(data)
    })
  });
}
const profile = (db, token, nickname) => call(profileApi, db, "profile",
  nickname === undefined ? {token} : {token, method: "PUT", data: {nickname}});
const multiplayer = (db, data, token) => call(multiplayerApi, db, "multiplayer", {method: "POST", data, token});

test("Only Vaughnlentin gets a one-time celebration on an authenticated One Life visit",async()=>{
  const db=database();
  const token=await sign(),namesake=await sign({sub:"account-b"});
  const profileId="938dc1d6-edd3-4627-887a-4262a7a5d3c2";
  await profile(db,token,"Vaughnlentin");
  await profile(db,namesake,"Vaughnlentin");
  await db.prepare("UPDATE cg_profiles SET public_id=? WHERE account_id=?").bind(profileId,"account-a").run();
  await setupFinishers(db);

  async function visit(requestId,credentials=token,challenge="one110",resume){
    const response=await call(gameApi,db,"game",{method:"POST",token:credentials,data:{
      action:"start",settings:{challenge},resume,one110Celebration:requestId
    }});
    assert.equal(response.status,200);
    return response.json();
  }
  const first=crypto.randomUUID(),second=crypto.randomUUID();
  const game=await visit(first);
  assert.equal(game.one110Celebration,undefined);
  await db.prepare("INSERT INTO cg_one110_finishers(session_id,name,created_at,profile_id) VALUES (?,?,?,?)")
    .bind("verified-finisher","Vaughnlentin",Date.now(),profileId).run();
  assert.equal((await visit(first,null)).one110Celebration,undefined);
  assert.equal((await visit(first,namesake)).one110Celebration,undefined);
  assert.equal((await visit(first,token,"classic")).one110Celebration,undefined);
  assert.equal((await visit(undefined,token,"one110",game.session)).one110Celebration,undefined);
  const results=await Promise.all([visit(first,token,"one110",game.session),visit(second,token,"one110",game.session)]);
  assert.equal(results.filter(result=>result.one110Celebration).length,1);
  assert.ok(results.every(result=>result.session===game.session&&result.finished===false&&result.score===0));
  const claimed=results[0].one110Celebration?first:second;
  assert.equal((await visit(claimed,token,"one110",game.session)).one110Celebration,true);
  assert.equal((await visit(crypto.randomUUID(),token,"one110",game.session)).one110Celebration,undefined);
});

test("Account high scores are private, mode-specific and saved only by verified scoring guesses",async()=>{
  const db=database();
  const token=await sign(),other=await sign({sub:"account-b"});
  const settings={challenge:"classic",mode:"hard"};
  const game=(data,token,ip)=>call(gameApi,db,"game",{method:"POST",data,token,ip});
  const record=async (settings,token,ip)=>(await (await game({action:"highScore",settings,score:999},token,ip)).json()).highScore;
  assert.equal((await game({action:"highScore",settings})).status,401);
  assert.equal(await record(settings,token,"192.0.2.10"),0);

  const {session}=await (await game({action:"start",settings})).json();
  const first=(await load(db,session)).state.current.episode;
  const guest=await (await game({action:"guess",session,guess:first,autoNext:true})).json();
  assert.equal(guest.score,1);
  assert.equal(guest.accountScore,undefined);
  assert.equal(await record(settings,token,"192.0.2.11"),0);

  const current=(await load(db,session)).state.current.episode;
  const scored={action:"guess",session,guess:current,score:999};
  const responses=await Promise.all([game(scored,token),game(scored,token)]);
  assert.deepEqual(responses.map(response=>response.status).sort(),[200,409]);
  assert.equal((await responses.find(response=>response.ok).json()).accountScore,2);
  const saved=await db.prepare("SELECT score FROM cg_personal_high_scores WHERE account_id=? AND mode=?")
    .bind("account-a","classic:hard").first();
  assert.equal(saved.score,2);
  assert.equal(await record(settings,token,"192.0.2.12"),2);
  assert.equal(await record({...settings,mode:"normal"},token),0);
  assert.equal(await record(settings,other),0);
  assert.equal((await game({action:"next",session})).status,200);
  const inherited=await game({...scored,guess:(await load(db,session)).state.current.episode},other);
  assert.equal(inherited.status,409);
  assert.equal((await inherited.json()).restartGame,true);
  assert.equal(await record(settings,other),0);

  const fresh=await (await game({action:"start",settings},token)).json();
  assert.equal(fresh.accountRun,true);
  const guess=(await load(db,fresh.session)).state.current.episode;
  assert.equal((await game({action:"guess",session:fresh.session,guess})).status,409);
  assert.equal((await game({action:"guess",session:fresh.session,guess},"invalid")).status,401);
  assert.equal((await (await game({action:"guess",session:fresh.session,guess},token)).json()).accountScore,1);
  assert.equal(await record(settings,token,"192.0.2.13"),2);
});

test("A completed account run restores its missing high score on another device",async()=>{
  const db=database();
  const token=await sign(),other=await sign({sub:"account-b"});
  const settings={challenge:"classic",mode:"hard"};
  const game=(data,token,ip)=>call(gameApi,db,"game",{method:"POST",data,token,ip});
  const {session}=await (await game({action:"start",settings},token)).json();
  const {state}=await load(db,session);
  state.score=12;
  state.finished=true;
  await db.prepare("UPDATE cg_sessions SET state=? WHERE id=?").bind(JSON.stringify(state),session).run();
  const afterRefresh=await (await game({action:"start",settings,resume:session},token)).json();
  assert.notEqual(afterRefresh.session,session);
  assert.equal(afterRefresh.score,0);
  const record=async (settings,token,ip)=>(await (await game({action:"highScore",settings,score:999},token,ip)).json()).highScore;
  assert.equal(await record(settings,other),0);
  assert.equal(await record({...settings,mode:"normal"},token),0);
  assert.equal(await record(settings,token,"192.0.2.14"),12);
  await db.prepare("DELETE FROM cg_sessions WHERE id=?").bind(session).run();
  assert.equal(await record(settings,token,"192.0.2.15"),12);
});

test("Historical account rankings seed personal high scores and survive Top 3 displacement",async()=>{
  const db=database();
  const token=await sign();
  const {profile:player}=await (await profile(db,token,"Ranked Player")).json();
  await setupFinishers(db);
  const insert=(mode,score,profileId)=>db.prepare("INSERT INTO cg_leaderboard(mode,name,score,created_at,profile_id) VALUES (?,?,?,?,?)")
    .bind(mode,"Historical",score,Date.now(),profileId).run();
  await insert("classic:normal",7,player.profileId);
  await insert("classic:normal",8,null);
  await insert("classic:normal",9,null);
  await db.prepare("INSERT INTO cg_one110_finishers(session_id,name,created_at,profile_id) VALUES (?,?,?,?)")
    .bind("old-run","Ranked Player",Date.now(),player.profileId).run();
  const record=async settings=>(await (await call(gameApi,db,"game",{method:"POST",token,data:{action:"highScore",settings}})).json()).highScore;
  assert.equal(await record({challenge:"classic",mode:"normal"}),7);
  assert.equal(await record({challenge:"one110"}),110);
  await db.prepare("INSERT INTO cg_claimed_scores(profile_id,mode,score) VALUES (?,?,?)")
    .bind(player.profileId,"classic:hard",6).run();
  assert.equal(await record({challenge:"classic",mode:"hard"}),6);

  await setup(db);
  const id=crypto.randomUUID();
  await db.prepare("INSERT INTO cg_sessions (id,mode,state,updated_at) VALUES (?,?,?,?)")
    .bind(id,"classic:normal",JSON.stringify({score:10,finished:true}),Date.now()).run();
  const response=await call(leaderboardApi,db,"leaderboard",{method:"POST",data:{mode:"classic:normal",session:id,name:"New Guest"}});
  assert.equal(response.status,201);
  assert.equal(await db.prepare("SELECT 1 FROM cg_leaderboard WHERE profile_id=?").bind(player.profileId).first(),null);
  assert.equal(await record({challenge:"classic",mode:"normal"}),7);
});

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

test("Profile creation and rename preserve a stable public ID separate from the verified UID", async () => {
  const db = database();
  const first = await sign();
  const second = await sign({sub: "account-b"});
  assert.equal((await profile(db, first, "   ")).status, 400);
  const {profile: created}=await (await profile(db, first, "  Abed    Nadir  ")).json();
  assert.equal(created.nickname,"Abed Nadir");
  assert.match(created.profileId,/^[a-f0-9-]{36}$/);
  assert.doesNotMatch(JSON.stringify(created),/account-a|private@example\.test/);
  assert.deepEqual(await (await profile(db, second)).json(), {profile: null});
  const renamed = {profile: {...created, nickname: "Abed", profileSlug:"Abed"}};
  assert.deepEqual(await (await profile(db, first, "Abed")).json(), renamed);
  assert.deepEqual(await (await profile(db, first)).json(), renamed);
});

test("Profile nicknames preserve umlauts and normalize decomposed letters, including profile links", async () => {
  const db = database();
  const token = await sign();
  const response = await profile(db, token, "Fa\u0308nno ÖÜß");
  assert.equal(response.status, 200);
  const {profile: saved} = await response.json();
  assert.equal(saved.nickname, "Fänno ÖÜß");
  assert.equal(saved.profileSlug, "Fänno ÖÜß");
  const view = await call(publicProfileApi, db, "public-profile?ref=" + encodeURIComponent("Fa\u0308nno ÖÜß"));
  assert.equal(view.status, 200);
  assert.equal((await view.json()).nickname, saved.nickname);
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

test("Existing databases keep guest records and publish verified Account scores and 110 Club completions", async () => {
  const db=database();
  await setup(db);
  await db.prepare("CREATE TABLE cg_profiles (account_id TEXT PRIMARY KEY NOT NULL, nickname TEXT NOT NULL)").run();
  await db.prepare("INSERT INTO cg_profiles (account_id,nickname) VALUES (?,?)")
    .bind("account-a","A verified name longer than a guest nickname").run();
  await db.prepare("CREATE TABLE cg_leaderboard (id INTEGER PRIMARY KEY AUTOINCREMENT, mode TEXT NOT NULL, name TEXT NOT NULL, score INTEGER NOT NULL, created_at INTEGER NOT NULL)").run();
  await db.prepare("INSERT INTO cg_leaderboard (mode,name,score,created_at) VALUES (?,?,?,?)")
    .bind("classic:normal","Earlier Guest",5,Date.now()-1).run();
  await db.prepare("CREATE TABLE cg_one110_finishers (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, created_at INTEGER NOT NULL)").run();

  const token=await sign();
  const {profile: migrated}=await (await profile(db,token)).json();
  assert.equal(migrated.favoriteCharacter, null);
  assert.equal(migrated.leastFavoriteEpisode, null);
  const publicId=migrated.profileId;
  assert.match(publicId,/^[a-f0-9-]{36}$/);
  const seedGame=async (mode,state)=>{
    const id=crypto.randomUUID();
    await db.prepare("INSERT INTO cg_sessions (id,mode,state,updated_at) VALUES (?,?,?,?)")
      .bind(id,mode,JSON.stringify(state),Date.now()).run();
    return id;
  };
  const session=await seedGame("classic:normal",{score:8,finished:true});
  const submit=()=>call(leaderboardApi,db,"leaderboard",{
    method:"POST",token,data:{session,mode:"classic:normal",name:"Spoofed Name",profileId:crypto.randomUUID()}
  });
  const results=await Promise.all([submit(),submit()]);
  assert.deepEqual(results.map(result=>result.status).sort(),[201,409]);
  assert.equal((await load(db,session)).submitted,1);
  const catalog=await (await call(leaderboardApi,db,"leaderboard?catalog=1")).json();
  assert.deepEqual(catalog.boards[0].entries,[
    {name:migrated.nickname,score:8,profileId:publicId,profileSlug:migrated.nickname},
    {name:"Earlier Guest",score:5}
  ]);
  const winningSession=await seedGame("challenge:one110",{
    config:{challenge:"one110"},finished:true,score:110,answered:110,
    seen:EPISODES,history:EPISODES.map(()=>({correct:true}))
  });
  const finisher=await call(finisherApi,db,"one110",{method:"POST",token,data:{session:winningSession}});
  assert.equal(finisher.status,201);
  const hall=await (await call(finisherApi,db,"one110")).json();
  assert.equal(hall.entries[0].profileId,publicId);
  assert.equal(hall.entries[0].name,migrated.nickname);
  assert.equal((await load(db,winningSession)).submitted,1);

  const publicData=await (await call(publicProfileApi,db,"public-profile?id="+publicId)).json();
  assert.deepEqual(publicData,{nickname:migrated.nickname,profileId:publicId,profileSlug:migrated.nickname,
    scores:[{mode:"classic:normal",score:8}],claimedScores:[],one110:true,
    favoriteEpisode:null,leastFavoriteEpisode:null,favoriteCharacter:null,stats:null,owner:false,shareStats:false,badges:{halfwayThrough:false,streetsAhead:true,streetsBehind:false}});
  assert.equal((await call(publicProfileApi,db,"public-profile?id=account-a")).status,404);
  assert.equal((await call(publicProfileApi,db,"public-profile?id="+crypto.randomUUID())).status,404);
});

test("Guest ranking codes are private, recoverable on submit retry and claimed by only one account", async () => {
  const db = database();
  await setup(db);
  const first = await sign();
  const second = await sign({sub: "account-b"});
  const {profile: player} = await (await profile(db, first, "Abed")).json();
  const {profile: other} = await (await profile(db, second, "Troy")).json();
  const mode = "classic:hard";
  async function submit(score, claimCode) {
    const session = crypto.randomUUID();
    await db.prepare("INSERT INTO cg_sessions (id,mode,state,updated_at) VALUES (?,?,?,?)")
      .bind(session, mode, JSON.stringify({score, finished:true}), Date.now()).run();
    const send = code => call(leaderboardApi, db, "leaderboard", {
      method:"POST", data:{mode, session, name:"Guest player", claimCode:code}
    });
    const response = await send(claimCode);
    assert.equal(response.status, 201);
    return {send, result:await response.json()};
  }
  const claim = (token, code) => call(rankingClaimApi, db, "ranking-claim", {method:"POST", token, data:{code}});
  const view = async id => (await call(publicProfileApi, db, "public-profile?id="+id)).json();

  const code = crypto.randomUUID();
  const start = Date.now();
  const {result, send} = await submit(7, code);
  assert.ok(result.claimExpiresAt >= start + 24*60*60*1000);
  assert.ok(result.claimExpiresAt <= Date.now() + 24*60*60*1000);
  assert.deepEqual(result.entries,[{name:"Guest player",score:7}]);
  assert.equal((await claim(undefined, code)).status,401);
  assert.equal((await claim(first, crypto.randomUUID())).status,404);
  assert.equal((await (await send(code)).json()).claimExpiresAt, result.claimExpiresAt);
  assert.equal((await (await send(crypto.randomUUID())).json()).claimExpiresAt, undefined);
  const receipt = await db.prepare("SELECT code_hash FROM cg_ranking_claims").first();
  assert.match(receipt.code_hash,/^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(result).includes(code),false);

  const outcomes = await Promise.all([claim(first, code), claim(second, code)]);
  assert.deepEqual(outcomes.map(result=>result.status).sort(),[200,409]);
  const firstWon = outcomes[0].status === 200;
  const owner = firstWon ? player : other;
  assert.equal((await claim(firstWon?first:second, code.toUpperCase())).status,200);
  const visible = await (await call(leaderboardApi, db, "leaderboard?mode="+mode)).json();
  assert.deepEqual(visible.entries,[{name:"Guest player",score:7,profileId:owner.profileId,profileSlug:owner.nickname}]);
  assert.deepEqual((await view(owner.profileId)).claimedScores,[]);

  const displacedCode = crypto.randomUUID();
  await submit(8, displacedCode);
  for (const score of [9,10,11]) await submit(score);
  assert.equal((await claim(first, displacedCode)).status,200);
  const records = await view(player.profileId);
  assert.deepEqual(records.scores,[]);
  assert.deepEqual(records.claimedScores,[{mode,score:8}]);

  const expiredCode = crypto.randomUUID();
  await submit(12, expiredCode);
  await db.prepare("UPDATE cg_ranking_claims SET expires_at=? WHERE claimed_profile_id IS NULL")
    .bind(Date.now()-1).run();
  assert.equal((await claim(first, expiredCode)).status,404);
});

test("A guest One Life 110 receipt links the existing finisher and awards the profile badge", async () => {
  const db = database();
  await setup(db);
  const token = await sign();
  const {profile: player} = await (await profile(db, token, "Abed")).json();
  const session = crypto.randomUUID();
  const code = crypto.randomUUID();
  await db.prepare("INSERT INTO cg_sessions (id,mode,state,updated_at) VALUES (?,?,?,?)")
    .bind(session, "challenge:one110", JSON.stringify({
      config:{challenge:"one110"},finished:true,score:110,answered:110,seen:EPISODES,
      history:EPISODES.map(()=>({correct:true}))
    }),Date.now()).run();
  const submitted = await call(finisherApi, db, "one110", {method:"POST", data:{session,name:"Guest",claimCode:code}});
  assert.equal(submitted.status,201);
  assert.ok((await submitted.json()).claimExpiresAt>Date.now());
  const claimed = await call(rankingClaimApi, db, "ranking-claim", {method:"POST",token,data:{code}});
  assert.equal(claimed.status,200);
  const hall = await (await call(finisherApi, db, "one110")).json();
  assert.equal(hall.total,1);
  assert.equal(hall.entries[0].profileId,player.profileId);
  const visible = await (await call(publicProfileApi, db, "public-profile?id="+player.profileId)).json();
  assert.equal(visible.one110,true);
  assert.equal(visible.badges.halfwayThrough,false);
});

test("Optional profile choices validate, persist through a rename and can be cleared", async () => {
  const db = database();
  const token = await sign();
  const save = data => call(profileApi, db, "profile", {token, method: "PUT", data: {nickname: "Abed", ...data}});
  for (const invalid of [{favoriteEpisode: "S01E99"}, {leastFavoriteEpisode: "S01E99"}, {favoriteCharacter: "Unknown"}, {favoriteCharacter: 1}, {shareStats: "false"}]) {
    assert.equal((await save(invalid)).status, 400);
  }
  const {profile: created} = await (await save({favoriteEpisode: "S03E04", leastFavoriteEpisode: "S04E03", favoriteCharacter: "Abed Nadir", shareStats: true})).json();
  assert.equal(created.favoriteCharacter, "Abed Nadir");
  assert.equal(created.leastFavoriteEpisode, "S04E03");
  const {profile: current} = await (await profile(db, token)).json();
  assert.equal(current.favoriteCharacter, "Abed Nadir");
  const {profile: renamed} = await (await profile(db, token, "Troy and Abed")).json();
  assert.deepEqual(renamed, {...created, nickname: "Troy and Abed",profileSlug:"Troy and Abed"});
  const publicView = () => call(publicProfileApi, db, "public-profile?id=" + created.profileId);
  const visible = await (await publicView()).json();
  assert.equal(visible.favoriteEpisode, "S03E04");
  assert.equal(visible.leastFavoriteEpisode, "S04E03");
  assert.equal(visible.favoriteCharacter, "Abed Nadir");
  await save({favoriteEpisode: null, shareStats: false});
  assert.equal((await (await publicView()).json()).favoriteCharacter, "Abed Nadir");
  assert.equal((await (await publicView()).json()).leastFavoriteEpisode, "S04E03");
  await save({favoriteCharacter: null, leastFavoriteEpisode: null});
  const cleared = await (await publicView()).json();
  assert.equal(cleared.favoriteEpisode, null);
  assert.equal(cleared.leastFavoriteEpisode, null);
  assert.equal(cleared.favoriteCharacter, null);
  assert.equal(cleared.stats, null);
});

test("Legacy avatar selections and submissions do not affect profiles", async () => {
  const db = database();
  const token = await sign();
  const {profile: player} = await (await profile(db, token, "Greendale Student")).json();
  await db.prepare("ALTER TABLE cg_profiles ADD COLUMN avatar TEXT").run();
  await db.prepare("UPDATE cg_profiles SET avatar=? WHERE public_id=?")
    .bind("abed", player.profileId).run();
  const response = await call(profileApi, db, "profile", {
    token, method: "PUT", data: {nickname: "Greendale Student", avatar: "dean"}
  });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).profile, player);
  assert.equal((await db.prepare("SELECT avatar FROM cg_profiles").first()).avatar, "abed");
  const visible = await (await call(publicProfileApi, db, "public-profile?id=" + player.profileId)).json();
  assert.equal(visible.nickname, "Greendale Student");
  assert.equal(Object.hasOwn(visible, "avatar"), false);
});

test("Episode stats track accepted signed-in solo guesses once and respect profile sharing", async () => {
  const db = database();
  const token = await sign();
  const otherToken = await sign({sub: "account-b"});
  const {profile: player} = await (await profile(db, token, "Abed")).json();
  assert.equal(player.shareStats, true);
  const view = async viewer => (await call(publicProfileApi, db, "public-profile?id=" + player.profileId, {token: viewer})).json();
  await setup(db);

  const [wrong, answer] = EPISODES;
  async function seed(challenge = "classic", mode = "normal") {
    const round = await start(db, {challenge, mode});
    const {state} = await load(db, round.session);
    state.current.episode = answer;
    if (challenge === "four") state.current.choices = [answer, wrong];
    await db.prepare("UPDATE cg_sessions SET state=? WHERE id=?").bind(JSON.stringify(state), round.session).run();
    return round.session;
  }
  const guess = (session, episode, authorization = token) => call(gameApi, db, "game", {
    token: authorization, method: "POST", data: {action: "guess", session, guess: episode, accountId: "account-a"}
  });
  const duplicate = await seed();
  const outcomes = await Promise.all([guess(duplicate, wrong), guess(duplicate, wrong)]);
  assert.deepEqual(outcomes.map(result => result.status).sort(), [200, 409]);
  assert.equal((await guess(await seed(), wrong)).status, 200);
  assert.deepEqual((await view(token)).stats, {attempts: 2, correct: 0, nemesis: null});
  assert.equal((await guess(await seed(), wrong)).status, 200);
  assert.equal((await guess(await seed(), answer)).status, 200);
  assert.equal((await guess(await seed(), wrong, null)).status, 200);
  assert.equal((await guess(await seed(), wrong, "invalid")).status, 401);
  assert.equal((await guess(await seed("daily"), wrong)).status, 200);
  assert.equal((await guess(await seed("communityle"), wrong)).status, 200);

  assert.equal((await guess(await seed("classic", "easy"), wrong)).status, 200);
  assert.equal((await guess(await seed("four"), answer)).status, 200);
  assert.equal((await guess(await seed("endTags"), answer)).status, 200);
  assert.equal((await guess(await seed("noEndTags"), wrong)).status, 200);
  await db.prepare("INSERT INTO cg_profile_episode_stats(account_id,episode,correct,missed) VALUES (?,?,?,?)")
    .bind("account-a", wrong, 10, 9).run();
  const details = async (viewer, view="stats") => (await (await call(publicProfileApi, db, "public-profile?id="+player.profileId+"&view="+view, {token: viewer})).json()).stats;
  const detail = await details();
  const tracked = detail.solo.filter(mode => mode.attempts).map(({label, attempts, correct, inSummary}) => [label, attempts, correct, inSummary]);
  assert.deepEqual(tracked, [
    ["Classic · Easy", 1, 0, false], ["Classic · Normal", 4, 1, true],
    ["Only End Tag", 1, 1, true], ["No End Tag", 1, 0, true],
    ["Four Choices", 1, 1, false], ["Daily Challenge", 1, 0, false], ["Communityle", 1, 0, false]
  ]);
  assert.deepEqual(detail.legacy, {attempts: 19, correct: 10});
  const episodeStats = await details(undefined,"episode-stats");
  assert.deepEqual(episodeStats[answer].map(({mode,attempts,correct})=>[mode,attempts,correct]), [
    ["solo:classic:easy",1,0],["solo:classic:normal",4,1],["solo:communityle",1,0],["solo:daily",1,0],
    ["solo:endTags",1,1],["solo:four",1,1],["solo:noEndTags",1,0]
  ]);
  assert.deepEqual(episodeStats[wrong],[{mode:null,label:"Earlier solo guesses",attempts:19,correct:10}]);
  const expected = {attempts: 6, correct: 2, nemesis: {episode: answer, missed: 4, attempts: 6}};
  assert.deepEqual((await view(token)).stats, expected);
  assert.deepEqual((await view()).stats, expected);
  assert.deepEqual((await view(otherToken)).stats, expected);
  await call(profileApi, db, "profile", {token, method: "PUT", data: {nickname: "Abed", shareStats: false}});
  const {profile: renamed} = await (await profile(db, token, "Abed Nadir")).json();
  assert.equal(renamed.shareStats, false);
  assert.equal((await view()).stats, null);
  assert.equal((await view(otherToken)).stats, null);
  assert.deepEqual((await view(token)).stats, expected);
  assert.equal(await details(), null);
  assert.equal(await details(otherToken), null);
  assert.deepEqual(await details(token), detail);
  assert.equal(await details(undefined,"episode-stats"), null);
  assert.equal(await details(otherToken,"episode-stats"), null);
  assert.deepEqual(await details(token,"episode-stats"), episodeStats);
});
