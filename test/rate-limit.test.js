import test from "node:test";
import assert from "node:assert/strict";
import {rateLimit,rateLimitSession} from "../src/server/rate-limit.js";
import {database} from "./helpers/d1-sqlite.js";
import {onRequest as multiplayer} from "../functions/api/multiplayer.js";

function trackedDatabase(){
  const db=database();
  let writes=0;
  return {
    ...db,
    prepare(sql){
      const statement=db.prepare(sql);
      if(sql.startsWith("INSERT INTO cg_rate_buckets")){
        const run=statement.run;
        statement.run=async()=>{
          const result=await run();
          writes+=result.meta.changes;
          return result;
        };
      }
      return statement;
    },
    get writes(){return writes;},
    async keys(){
      const {results}=await db.prepare("SELECT bucket_key FROM cg_rate_buckets").all();
      return results.map(row=>row.bucket_key);
    }
  };
}

test("Limits repeated requests by short-lived pseudonymous visitor key",async()=>{
  const db=trackedDatabase();
  const request=new Request("https://community-guesser.pages.dev/api/game",
    {headers:{"CF-Connecting-IP":"203.0.113.10"}});
  assert.equal(await rateLimit(db,request,"test",2,300),null);
  assert.equal(await rateLimit(db,request,"test",2,300),null);
  const blocked=await rateLimit(db,request,"test",2,300);
  assert.equal(blocked.status,429);
  assert.ok(Number(blocked.headers.get("retry-after"))>=1);
  assert.equal(db.writes,2);
  const [key]=await db.keys();
  assert.equal(key.includes("203.0.113.10"),false);
  const other=new Request("https://community-guesser.pages.dev/api/game",
    {headers:{"CF-Connecting-IP":"203.0.113.11"}});
  assert.equal(await rateLimit(db,other,"test",2,300),null);
});

test("Does not block all local visitors when the real Cloudflare IP header is unavailable",async()=>{
  const db=trackedDatabase();
  const request=new Request("http://localhost/api/game");
  assert.equal(await rateLimit(db,request,"test",1,300),null);
  assert.equal(db.writes,0);
});

test("Session limits stop token replay without blocking another session",async()=>{
  const db=trackedDatabase();
  const first="2d5d4017-b4ed-4a64-a3c7-3a2bb104150f";
  const second="b64b441c-2007-47f2-aec0-5d1d719e018b";
  assert.equal(await rateLimitSession(db,"frame-session",first,2,300),null);
  assert.equal(await rateLimitSession(db,"frame-session",first,2,300),null);
  const blocked=await rateLimitSession(db,"frame-session",first,2,300);
  assert.equal(blocked.status,429);
  assert.equal(await rateLimitSession(db,"frame-session",second,2,300),null);
  assert.equal((await rateLimitSession(db,"frame-session","bad",2,300)).status,404);
  assert.ok((await db.keys()).every(key=>!key.includes(first)&&!key.includes(second)));
});

test("Poll reservations reduce writes without exceeding the shared limit across isolates",async t=>{
  t.mock.timers.enable({apis:["Date"],now:300000});
  const db=trackedDatabase(),first={},second={};
  const session="2d5d4017-b4ed-4a64-a3c7-3a2bb104150f";
  const check=cache=>rateLimitSession(db,"mp-player-read",session,12,300,cache);
  const reserved=await Promise.all([check(first),check(second)]);
  assert.deepEqual(reserved,[null,null]);
  assert.equal(db.writes,2);
  for(let i=0;i<4;i++){
    assert.equal(await check(first),null);
    assert.equal(await check(second),null);
  }
  assert.equal(db.writes,2);
  const rest=await Promise.all([check(first),check(second),check(first)]);
  assert.equal(rest.filter(result=>result===null).length,2);
  assert.equal(rest.find(result=>result!==null).status,429);
  assert.equal(db.writes,4);
});

test("Unused poll reservations expire with their database bucket",async t=>{
  t.mock.timers.enable({apis:["Date"],now:300000});
  const db=trackedDatabase();
  const request=new Request("https://example.test/api/multiplayer",
    {headers:{"CF-Connecting-IP":"203.0.113.10"}});
  assert.equal(await rateLimit(db,request,"mp-read",10,300,db),null);
  t.mock.timers.setTime(600000);
  assert.equal(await rateLimit(db,request,"mp-read",10,300,db),null);
  assert.equal(db.writes,2);
});

test("Multiplayer status reuses both reservations even with a new D1 session per request",async t=>{
  t.mock.timers.enable({apis:["Date"],now:300000});
  const db=trackedDatabase();
  db.withSession=()=>({prepare:db.prepare,batch:db.batch});
  const send=body=>multiplayer({
    env:{DB:db},
    request:new Request("https://example.test/api/multiplayer",{
      method:"POST",headers:{"CF-Connecting-IP":"203.0.113.10"},body:JSON.stringify(body)
    })
  });
  const created=await send({action:"create",name:"Host",mode:"speed"});
  assert.equal(created.status,200);
  const {room,credentials}=await created.json();
  const start=db.writes;
  for(let i=0;i<10;i++){
    const state=await send({action:"state",code:room.code,token:credentials.token});
    assert.equal(state.status,200);
  }
  assert.equal(db.writes-start,4);
});
