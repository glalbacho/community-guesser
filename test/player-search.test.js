import {test} from "node:test";
import assert from "node:assert/strict";
import {database} from "./helpers/d1-sqlite.js";
import {saveProfile} from "../src/server/accounts.js";
import {onRequest} from "../functions/api/player-search.js";

const search=(db,q,method="GET")=>onRequest({env:{DB:db},request:new Request(
  "https://example.test/api/player-search?q="+encodeURIComponent(q),{method})});

test("Player search matches public nicknames, prioritizes exact names, and never returns account IDs",async()=>{
  const db=database();
  const exact=await saveProfile(db,"private-a","Abed",{avatar:"abed",shareStats:false});
  const prefix=await saveProfile(db,"private-b","Abed Nadir");
  const substring=await saveProfile(db,"private-c","Evil Abed");
  await saveProfile(db,"private-d","Troy");
  await db.prepare("INSERT INTO cg_profiles(account_id,nickname) VALUES (?,?)").bind("legacy-private","Abed Legacy").run();
  const response=await search(db,"aBeD");
  assert.equal(response.status,200);
  const data=await response.json();
  assert.deepEqual(data.players.map(x=>x.profileId),[exact.profileId,prefix.profileId,substring.profileId]);
  assert.deepEqual(Object.keys(data.players[0]).sort(),["avatar","nickname","profileId"]);
  assert.equal(data.players[0].avatar.id,"abed");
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
