import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const soundSource=readFileSync(new URL("../js/sounds.js",import.meta.url),"utf8");
const gameSource=readFileSync(new URL("../js/game.js",import.meta.url),"utf8");
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function harness({storage=new Map(),decode}={}) {
  const events={},played=[],stopped=[],connections=[];
  const gain={gain:{value:1},connect(target){connections.push(target);}};
  const context={state:"running",destination:{},resume:async()=>{},
    createGain:()=>gain,
    decodeAudioData:decode|| (async bytes=>bytes),
    createBufferSource(){return {connect(target){connections.push(target);},start(){played.push(this.buffer);},stop(){stopped.push(this.buffer);}};}};
  const sandbox={window:{AudioContext:function(){return context;}},
    document:{addEventListener(type,handler){events[type]=handler;}},
    localStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)},
    fetch:async path=>({ok:true,arrayBuffer:async()=>path})};
  vm.runInNewContext(soundSource,sandbox);
  return {player:sandbox.window.COMMUNITY_SOUNDS,played,stopped,storage,gain,connections,context,
    unlock:()=>events.pointerdown({type:"pointerdown"})};
}

test("Volume starts at 50%, controls both sounds through gain, and updates during playback",async()=>{
  const h=harness();h.unlock();
  assert.equal(h.gain.gain.value,0.5);
  h.player.finish(true,"volume-up");await flush();
  assert.equal(h.connections[0],h.context.destination);
  assert.equal(h.connections[1],h.gain);
  h.player.configure({enabled:true,volume:0.2});
  assert.equal(h.gain.gain.value,0.2);
  h.player.finish(false,"volume-down");await flush();
  assert.equal(h.connections[2],h.gain);
  for(const [volume,expected] of [[0,0],[2,1],[-1,0],[NaN,0]]){
    h.player.configure({enabled:true,volume});assert.equal(h.gain.gain.value,expected);
  }
  const saved=harness();saved.player.configure({enabled:true,volume:0.35});saved.unlock();
  assert.equal(saved.gain.gain.value,0.35);
});

test("Default: no answer sounds; Up for Top 3 and Down otherwise, once per finished session",async()=>{
  const h=harness();h.unlock();
  h.player.answer(true);h.player.answer(false);
  await flush();assert.deepEqual(h.played,[]);
  h.player.finish(true,"top-three");await flush();
  assert.match(h.played[0],/up\.mp3$/);
  h.player.finish(false,"top-three");await flush();
  assert.equal(h.played.length,1);
  h.player.finish(false,"outside-top-three");await flush();
  assert.match(h.played[1],/down\.mp3$/);
  const reload=harness({storage:h.storage});reload.unlock();
  reload.player.finish(true,"top-three");await flush();
  assert.deepEqual(reload.played,[]);
});

test("Correct/wrong answer effects can be enabled independently; final ranked answers use the end result",async()=>{
  const h=harness();h.unlock();
  h.player.configure({enabled:true,correctAnswers:true,wrongAnswers:false});
  h.player.answer(false);h.player.answer(true);await flush();
  assert.equal(h.played.length,1);assert.match(h.played[0],/up\.mp3$/);
  h.player.configure({enabled:true,correctAnswers:false,wrongAnswers:true});
  h.player.answer(true);h.player.answer(false);await flush();
  assert.equal(h.played.length,2);assert.match(h.played[1],/down\.mp3$/);
  h.player.answer(false,{finalRankedAnswer:true});await flush();
  assert.equal(h.played.length,2);
  // An incorrect last guess can still earn a Top 3 score and must play Up.
  h.player.finish(true,"high-score-after-loss");await flush();
  assert.match(h.played[2],/up\.mp3$/);
});

test("Muting stops playback and suppresses every type of sound",async()=>{
  const h=harness();h.unlock();
  h.player.finish(true,"first");await flush();
  h.player.configure({enabled:false,correctAnswers:true,wrongAnswers:true});
  assert.equal(h.stopped.length,1);
  h.player.answer(true);h.player.answer(false);h.player.finish(false,"muted");
  await flush();assert.equal(h.played.length,1);
});

test("Mute and restart cancel sounds whose audio has not finished loading",async()=>{
  for(const cancel of [h=>h.player.stop(),h=>h.player.configure({enabled:false})]){
    const decoders=[];
    const h=harness({decode:bytes=>new Promise(resolve=>decoders.push(()=>resolve(bytes)))});
    h.unlock();await flush();h.player.finish(true,"pending");
    cancel(h);decoders.forEach(resolve=>resolve());await flush();
    assert.deepEqual(h.played,[]);
  }
});

// Exercise the real leaderboard integration, including its asynchronous guard
// and existing strict tie rule. A stale/unavailable board must never play Down.
function boardHarness(entries,{submitted=false,ok=true,delayed=false}={}) {
  const results=[];
  let release;
  const sandbox={challenge:"classic",boardRequest:0,boardMode:"",boardScore:0,
    sessionId:"finished-session",boardAlreadySubmitted:false,board:{},boardStatus:{},boardReopen:{},
    clearBoard(){++sandbox.boardRequest;},boardKey:()=>"classic:normal",
    displayBoard(){},offerBoardModal(){},
    sounds:{finish:(qualifies,session)=>results.push({qualifies,session})},
    fetch:()=>delayed?new Promise(resolve=>{release=()=>resolve({ok,json:async()=>({entries,submitted})});})
      :Promise.resolve({ok,json:async()=>({entries,submitted})})};
  const start=gameSource.indexOf("  async function checkBoard(finalScore)");
  const end=gameSource.indexOf("  boardForm.addEventListener",start);
  assert.ok(start>=0&&end>start);
  vm.runInNewContext(gameSource.slice(start,end),sandbox);
  return {sandbox,results,release:()=>release(),check:score=>sandbox.checkBoard(score)};
}
test("Leaderboard result chooses Up only for a strictly qualifying score",async()=>{
  for(const [entries,score,qualifies] of [
    [[],0,false],[[],1,true],[[{score:20},{score:10}],1,true],
    [[{score:20},{score:10},{score:5}],5,false],
    [[{score:20},{score:10},{score:5}],6,true]
  ]){
    const h=boardHarness(entries);await h.check(score);
    assert.equal(h.results.length,1);assert.equal(h.results[0].qualifies,qualifies);
  }
});
test("Submitted, unavailable, malformed, or stale rankings stay silent",async()=>{
  for(const [entries,options] of [[[],{submitted:true}],[[],{ok:false}],[null,{}]]){
    const h=boardHarness(entries,options);await h.check(10);
    assert.deepEqual(h.results,[]);
  }
  const h=boardHarness([],{delayed:true});const pending=h.check(10);
  ++h.sandbox.boardRequest;h.sandbox.sessionId="new-game";
  h.release();await pending;assert.deepEqual(h.results,[]);
});
