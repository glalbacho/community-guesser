import {test} from "node:test";
import assert from "node:assert/strict";
import {database} from "./helpers/d1-sqlite.js";
import {saveProfile} from "../src/server/accounts.js";
import {setupFinishers} from "../src/server/rankings-db.js";
import {onRequest} from "../functions/api/player-search.js";
import {onRequest as publicProfile} from "../functions/api/public-profile.js";

const search=(db,q,method="GET")=>onRequest({env:{DB:db},request:new Request(
  "https://example.test/api/player-search?q="+encodeURIComponent(q),{method})});

test("Player search matches public nicknames, prioritizes exact names, and never returns account IDs",async()=>{
  const db=database();
  const exact=await saveProfile(db,"private-a","Abed",{shareStats:false});
  await db.prepare("ALTER TABLE cg_profiles ADD COLUMN avatar TEXT").run();
  await db.prepare("UPDATE cg_profiles SET avatar=? WHERE public_id=?").bind("dean",exact.profileId).run();
  const prefix=await saveProfile(db,"private-b","Abed Nadir");
  await setupFinishers(db);
  await db.prepare("INSERT INTO cg_one110_finishers(session_id,name,created_at,profile_id) VALUES (?,?,?,?)")
    .bind("perfect-run",prefix.nickname,Date.now(),prefix.profileId).run();
  const substring=await saveProfile(db,"private-c","Evil Abed");
  await saveProfile(db,"private-d","Troy");
  await db.prepare("INSERT INTO cg_profiles(account_id,nickname) VALUES (?,?)").bind("legacy-private","Abed Legacy").run();
  const response=await search(db,"aBeD");
  assert.equal(response.status,200);
  const data=await response.json();
  assert.deepEqual(data.players.map(x=>x.profileId),[exact.profileId,prefix.profileId,substring.profileId]);
  assert.deepEqual(data.players[0],{nickname:"Abed",profileId:exact.profileId,profileSlug:"Abed",one110:false});
  assert.equal(data.players[1].one110,true);
  assert.doesNotMatch(JSON.stringify(data),/private-|shareStats|legacy-private/);
  assert.deepEqual(await (await search(db,"%%")).json(),{players:[],more:false});
  assert.equal((await search(db,"a")).status,400);
  assert.equal((await search(db,"a".repeat(65))).status,400);
  assert.equal((await search(db,"abed","POST")).status,405);
  for(let i=0;i<26;i++)await saveProfile(db,"extra-"+i,"Abed "+i);
  const many=await (await search(db,"abed")).json();
  assert.equal(many.players.length,25);
  assert.equal(many.more,true);
});

test("Named profile links handle duplicate names, renames, and old UUID links",async()=>{
  const db=database();
  const first=await saveProfile(db,"first","Bérf's Profile");
  const second=await saveProfile(db,"second","BÉRF'S PROFILE");
  assert.equal(first.profileSlug,"Bérf's Profile");
  assert.equal(second.profileSlug,"BÉRF'S PROFILE~"+second.profileId.slice(0,8));

  const open=async (parameter,reference)=>{
    const request=new Request("https://example.test/api/public-profile?"+parameter+"="+encodeURIComponent(reference));
    const response=await publicProfile({request,env:{DB:db}});
    assert.equal(response.status,200);
    return response.json();
  };
  assert.equal((await open("ref","BÉRF'S PROFILE")).profileId,first.profileId);
  assert.equal((await open("ref",second.profileSlug)).profileId,second.profileId);
  assert.equal((await open("id",first.profileId)).profileSlug,first.profileSlug);

  await saveProfile(db,"first","Berf");
  assert.equal((await open("ref",first.profileSlug)).profileSlug,"Berf");
  const newcomer=await saveProfile(db,"newcomer","Bérf's Profile");
  assert.notEqual(newcomer.profileSlug,first.profileSlug);
  assert.equal((await open("ref",first.profileSlug)).profileId,first.profileId);

  const uuidNickname=await saveProfile(db,"uuid-name",first.profileId);
  assert.notEqual(uuidNickname.profileSlug,first.profileId);
  assert.equal((await open("ref",uuidNickname.profileSlug)).profileId,uuidNickname.profileId);
  assert.equal((await open("ref",first.profileId)).profileId,first.profileId);
});

test("The player directory lists every public profile across pages in nickname order", async () => {
  const db = database();
  const page = number => onRequest({env: {DB: db}, request: new Request(
    "https://example.test/api/player-search?page=" + number
  )});
  assert.deepEqual(await (await page(1)).json(), {players: [], more: false});
  assert.equal((await page(0)).status, 400);
  assert.equal((await page("1.5")).status, 400);
  const expected = [];
  for (let i = 26; i >= 0; i--) {
    const profile = await saveProfile(db, "private-" + i, "Player " + String(i).padStart(2, "0"));
    expected.unshift(profile.profileId);
  }
  await db.prepare("INSERT INTO cg_profiles(account_id,nickname) VALUES (?,?)")
    .bind("legacy-private", "A legacy player").run();
  await db.prepare("INSERT INTO cg_one110_finishers(session_id,name,created_at,profile_id) VALUES (?,?,?,?)")
    .bind("last-page-winner","Player 26",Date.now(),expected.at(-1)).run();

  const first = await (await page(1)).json();
  const second = await (await page(2)).json();
  assert.equal(first.more, true);
  assert.equal(second.more, false);
  assert.deepEqual(first.players.map(player => player.profileId), expected.slice(0, 25));
  assert.deepEqual(second.players.map(player => player.profileId), expected.slice(25));
  assert.equal(second.players.at(-1).one110,true);
});
