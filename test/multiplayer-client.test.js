import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {database} from "./helpers/d1-sqlite.js";
import {multiplayerAction,loadRoom} from "../src/server/multiplayer.js";
import {timelineSolution} from "../src/server/engine.js";
import {saveProfile} from "../src/server/accounts.js";

const source=readFileSync(new URL("../js/multiplayer.js",import.meta.url),"utf8");
const preloadSource=readFileSync(new URL("../js/multiplayer-preload.js",import.meta.url),"utf8");
const episodes=readFileSync(new URL("../js/episodes.js",import.meta.url),"utf8");
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const settle=()=>new Promise(resolve=>setImmediate(resolve));

// Execute the production client in independent page contexts against the real
// multiplayer server and SQLite. DOM nodes model interactions, not layout.
function client(db,clock,{code="",storage=new Map(),account=null}={}){
  const elements=new Map(),listeners=new Map(),timers=new Map();let timerId=0,copied="";
  const imageRequests=new Map(),blobUrls=new Set(),apiRequests=[];let blockPoll=false;
  const location=new URL("https://example.test/#/multiplayer"+(code?"/"+code:""));
  const document={hidden:false,activeElement:null,
    getElementById:id=>elements.get(id)||null,
    createElement:()=>node(""),
    addEventListener(type,fn){listeners.set(type,fn);}
  };
  function node(id,hidden=false){
    const classes=new Set(),events=new Map(),attrs=new Map();let src="";
    const n={getContext:()=>new Proxy({measureText:text=>({width:text.length*10})},{get:(target,key)=>target[key]||(()=>{})}),id,hidden,disabled:false,value:"",style:{},children:[],textContent:"",events,
      classList:{add(name){classes.add(name);},remove(name){classes.delete(name);},toggle(name,on){on?classes.add(name):classes.delete(name);},contains:name=>classes.has(name)},
      setAttribute:(k,v)=>attrs.set(k,v),getAttribute:k=>attrs.get(k)||null,
      removeAttribute(k){attrs.delete(k);if(k==="src")src="";},
      appendChild(child){this.children.push(child);},append(...children){this.children.push(...children);},
      replaceChildren(...children){this.children=children;},
      querySelectorAll(){return [];},
      addEventListener(type,fn){events.set(type,fn);},
      focus(){document.activeElement=this;},blur(){if(document.activeElement===this)document.activeElement=null;},scrollIntoView(){},closest(){return null;},
      get src(){return src;},set src(value){src=value;attrs.set("src",value);if(value)queueMicrotask(()=>events.get("load")?.({}));}
    };
    return n;
  }
  for(const match of html.matchAll(/<[^>]+\bid="([^"]+)"[^>]*>/g)){
    const element=node(match[1],/\bhidden\b/.test(match[0]));
    element.value=match[0].match(/\bvalue="([^"]*)"/)?.[1]||"";
    elements.set(match[1],element);
  }
  elements.get("multiplayer-view").hidden=false;
  elements.get("mp-create-mode").value="speed";
  elements.get("mp-win-condition").value="rounds";
  elements.get("mp-meme-frames").value="1";
  class ClockDate extends Date {static now(){return clock.at;}}
  const sandbox={document,Date:ClockDate,AbortController,setTimeout,clearTimeout,queueMicrotask,
    Image:class{async decode(){}},
    URL:{createObjectURL(){const url="blob:"+crypto.randomUUID();blobUrls.add(url);return url;},revokeObjectURL:url=>blobUrls.delete(url)},
    setInterval(fn,ms){const id=++timerId;timers.set(id,{fn,ms});return id;},clearInterval:id=>timers.delete(id),
    localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},
    navigator:{clipboard:{async writeText(value){copied=value;}}},
    window:{location,history:{replaceState(_,__,url){location.href=new URL(url,location).href;}},COMMUNITY_SOUNDS:{answer(){}},
      COMMUNITY_ACCOUNT:{async lobbyToken(){return account?"test-account-token":null;}}},
    fetch:async(url,options={})=>{
      if(url==="/api/multiplayer"){
        const payload=JSON.parse(options.body);
        apiRequests.push(payload);
        if(blockPoll&&payload.action==="state")return new Response(JSON.stringify({error:"Test network interruption"}),{status:503});
        return multiplayerAction(db,payload,clock.at,null,options.headers.Authorization?account:null);
      }
      imageRequests.set(url,(imageRequests.get(url)||0)+1);
      return new Response("image:"+url,{headers:{"content-type":"image/webp"}});
    }
  };
  const context=vm.createContext(sandbox);
  vm.runInContext(episodes,context);vm.runInContext(preloadSource,context);vm.runInContext(readFileSync(new URL("../js/meme-renderer.js",import.meta.url),"utf8"),context);
  for(const file of ["multiplayer-meme.js","multiplayer-drawing.js"]) {
    vm.runInContext(readFileSync(new URL("../js/"+file,import.meta.url),"utf8"),context);
  }
  vm.runInContext(source,context);
  if(account)listeners.get("community:account-profile")({detail:{nickname:account.nickname}});
  return {elements,storage,location,timers,document,imageRequests,blobUrls,apiRequests,copied:()=>copied,
    blockPoll(value){blockPoll=value;},
    frame:()=>elements.get("mp-image").getAttribute("data-round"),
    node:id=>elements.get(id),
    async event(id,type){elements.get(id).events.get(type)?.({preventDefault(){},key:""});await settle();},
    async openMemeLobby(layout){listeners.get("community:create-meme-lobby")({detail:{layout}});await settle();},
    async openSpeedChallenge(detail){listeners.get("community:create-speed-challenge")({detail});await settle();},
    async setHidden(hidden){document.hidden=hidden;listeners.get("visibilitychange")();await settle();},
    async pulse(ms=1000){for(const timer of [...timers.values()])if(timer.ms===ms)timer.fn();await settle();},
    async answer(value){elements.get("mp-guess").value=value;elements.get("mp-guess").events.get("input")?.();await this.event("mp-guess-form","submit");},
    async activate(active){listeners.get("community:multiplayer-view")({detail:{active,code}});await settle();}
  };
}
async function pair(mode="speed",settings={}){
  const db=database(),clock={at:Date.now()};
  const host=client(db,clock);host.node("mp-name").value="Host";host.node("mp-create-mode").value=mode;
  await host.event("mp-create","click");await host.event("mp-create-mode","change");
  for(const [id,value] of Object.entries(settings)){
    if(typeof value==="boolean")host.node(id).checked=value;
    else host.node(id).value=String(value);
  }
  await host.event("mp-meme-reroll-enabled","change");
  await host.event("mp-create-form","submit");
  const code=host.node("mp-code").textContent;
  assert.match(code,/^[A-HJ-NP-Z2-9]{6}$/);
  const guest=client(db,clock,{code});guest.node("mp-join-name").value="Guest";
  assert.equal(guest.node("mp-join-code").value,code);
  await guest.event("mp-join-form","submit");await host.pulse();
  return {db,clock,host,guest,code};
}
async function begin(h){
  assert.equal(h.host.node("mp-start").disabled,false);
  await h.host.event("mp-start","click");await h.guest.pulse();
  const s=(await loadRoom(h.db,h.code,h.clock.at)).state;
  h.clock.at=s.startsAt+1;
  await Promise.all([h.host.pulse(100),h.guest.pulse(100)]);await settle();
  return s;
}

test("Speed countdown lets players focus the input before they can submit an answer",async()=>{
  const h=await pair();
  assert.equal(h.host.node("mp-entrance").hidden,true);assert.equal(h.guest.node("mp-entrance").hidden,true);
  assert.equal(h.host.node("mp-players").children.length,2);
  assert.equal(h.guest.node("mp-start").hidden,true);
  await h.host.event("mp-invite","click");
  assert.equal(h.host.copied(),"https://example.test/#/multiplayer/"+h.code);
  assert.ok(!h.host.copied().includes(h.host.storage.get("community-guesser-mp-member-v1:"+h.code)));
  await h.host.event("mp-start","click");await h.guest.pulse();
  const s=(await loadRoom(h.db,h.code,h.clock.at)).state;
  for(const client of [h.host,h.guest]){
    const field=client.node("mp-guess");
    assert.equal(field.disabled,false);
    assert.equal(field.readOnly,true);
    assert.equal(client.node("mp-guess-submit").disabled,true);
    assert.equal(client.frame(),null);
    field.focus();
    await client.answer(s.sequence[0].episode);
    assert.equal(client.apiRequests.some(request=>request.action==="guess"),false);
    assert.equal(client.node("mp-suggestions").hidden,true);
  }
  h.clock.at=s.startsAt+1;
  await Promise.all([h.host.pulse(100),h.guest.pulse(100)]);await settle();
  assert.equal(h.host.node("mp-guess").disabled,false);assert.equal(h.guest.node("mp-guess").disabled,false);
  assert.equal(h.host.node("mp-guess").readOnly,false);assert.equal(h.guest.node("mp-guess").readOnly,false);
  assert.equal(h.host.frame(),h.guest.frame());
  assert.equal(h.host.document.activeElement,h.host.node("mp-guess"));
  await Promise.all([h.host.answer(s.sequence[0].episode),h.guest.answer(s.sequence[0].episode)]);
  const after=(await loadRoom(h.db,h.code,h.clock.at)).state;
  assert.equal(after.players.reduce((n,p)=>n+p.score,0),1);
  assert.equal(h.host.node("mp-guess").disabled,true);assert.equal(h.guest.node("mp-guess").disabled,true);
  h.clock.at+=1700;await Promise.all([h.host.pulse(100),h.guest.pulse(100)]);await settle();
  assert.equal(h.host.node("mp-guess").disabled,false);assert.equal(h.guest.node("mp-guess").disabled,false);
  assert.equal(h.host.frame(),h.guest.frame());
  const reload=client(h.db,h.clock,{code:h.code,storage:h.host.storage});await settle();
  assert.equal(reload.node("mp-entrance").hidden,true);assert.equal(reload.node("mp-players").children.length,2);
  assert.equal(reload.frame(),h.host.frame());
  await h.guest.activate(false);assert.equal(h.guest.timers.size,0);
});

test("Lobby polling slows while waiting or hidden and refreshes when the tab returns",async()=>{
  const h=await pair(),host=h.host;
  const polls=()=>host.apiRequests.filter(request=>request.action==="state").length;
  const initial=polls();
  h.clock.at+=1000;await host.pulse();
  assert.equal(polls(),initial);
  h.clock.at+=1000;await host.pulse();
  assert.equal(polls(),initial+1);

  await host.setHidden(true);
  h.clock.at+=14000;await host.pulse();
  assert.equal(polls(),initial+1);
  h.clock.at+=1000;await host.pulse();
  assert.equal(polls(),initial+2);
  await host.setHidden(false);
  assert.equal(polls(),initial+3);

  await host.event("mp-start","click");
  const room=(await loadRoom(h.db,h.code,h.clock.at)).state;
  h.clock.at=room.startsAt+1;await host.pulse(100);
  const playing=polls();
  h.clock.at+=301;await host.pulse(100);
  assert.equal(polls(),playing+1);
  await host.setHidden(true);
  h.clock.at+=301;await host.pulse(100);await host.pulse();
  assert.equal(polls(),playing+1);
});

test("A saved Custom Game imports seasons and mechanics without opening Advanced by default",async()=>{
  const db=database(),clock={at:Date.now()};
  const storage=new Map([["community-guesser-custom-v1",JSON.stringify({lives:9,seasons:[2,3],features:{four:true,numbers:true,three:true}})]]);
  const host=client(db,clock,{storage});
  await host.event("mp-create","click");
  assert.equal(host.node("mp-advanced").open,false);
  assert.equal(host.node("mp-use-custom").hidden,false);
  await host.event("mp-use-custom","click");
  assert.equal(host.node("mp-advanced").open,true);
  await host.event("mp-create-form","submit");
  const settings=host.apiRequests.find(request=>request.action==="create").settings;
  assert.deepEqual(settings.guess.seasons,[2,3]);
  assert.equal(settings.guess.features.four,true);
  assert.equal(settings.guess.features.numbers,true);
  assert.equal(settings.guess.features.three,true);
  assert.equal(settings.survivalLives,undefined);
  await host.event("mp-edit-settings","click");
  assert.equal(host.node("mp-advanced").open,false);
  assert.equal(host.node("mp-season-1").checked,false);
  assert.equal(host.node("mp-season-2").checked,true);
});

test("Timeline cards can be swapped and submitted while Speed still awards the round to the first solver",async()=>{
  const h=await pair("speed",{"mp-game-type":"timeline"});
  const s=await begin(h),first=s.sequence[0];
  const order=timelineSolution({config:s.settings.guess,current:first}).map(frame=>frame.token);
  const tokens=first.timeline.map(frame=>frame.token);
  const board=h.host.node("mp-timeline");
  assert.equal(board.hidden,false);
  assert.equal(board.children.length,3);
  assert.equal(h.host.node("mp-search").hidden,true);
  for(const [position,token] of order.entries()){
    const from=tokens.indexOf(token);
    if(position===from)continue;
    board.children[position].events.get("click")();
    board.children[from].events.get("click")();
    [tokens[position],tokens[from]]=[tokens[from],tokens[position]];
  }
  await h.host.event("mp-guess-form","submit");
  const after=(await loadRoom(h.db,h.code,h.clock.at)).state;
  assert.equal(after.speedHistory.length,1);
  assert.equal(after.players.find(player=>player.id===s.host).score,1);
});

test("Four Choices can replace typing while three screenshots and Progressive Reveal stay usable",async()=>{
  const h=await pair("speed",{
    "mp-feature-four":true,"mp-feature-numbers":true,"mp-feature-three":true,"mp-feature-reveal":true
  });
  const state=await begin(h),host=h.host,round=state.sequence[0];
  assert.equal(host.node("mp-search").hidden,true);
  assert.equal(host.node("mp-choices").children.length,4);
  assert.ok(host.node("mp-choices").children.every(choice=>/^S\d\dE\d\d$/.test(choice.textContent)));
  assert.equal(host.node("mp-frame-count").textContent,"1 / 3");
  await host.event("mp-next-frame","click");
  assert.equal(host.node("mp-frame-count").textContent,"2 / 3");
  await host.event("mp-reveal-more","click");
  assert.match(host.node("mp-reveal-stage").textContent,/2 \/ 5/);
  const correct=host.node("mp-choices").children.find(choice=>choice.textContent===round.episode);
  correct.events.get("click")();await settle();
  const scored=(await loadRoom(h.db,h.code,h.clock.at)).state;
  assert.equal(scored.players.find(player=>player.id===state.host).score,4);
});

test("The competitive Meme shortcut opens the selected layout without Advanced guessing settings",async()=>{
  const db=database(),clock={at:Date.now()},clientView=client(db,clock);
  await clientView.openMemeLobby(4);
  assert.equal(clientView.node("mp-create-form").hidden,false);
  assert.equal(clientView.node("mp-create-mode").value,"memeBattle");
  assert.equal(clientView.node("mp-meme-frames").value,"4");
  assert.equal(clientView.node("mp-advanced").hidden,true);
  await clientView.event("mp-create-form","submit");
  const settings=clientView.apiRequests.find(request=>request.action==="create").settings;
  assert.equal(settings.memeFrames,4);
  assert.equal(settings.guess,undefined);
});

test("Time Attack clients advance independently, enforce the wrong-answer lock, finish together and return to a lobby",async()=>{
  const h=await pair("timeAttack"),s=await begin(h);
  await h.host.answer(s.sequence[0].episode);
  assert.notEqual(h.host.frame(),h.guest.frame());
  assert.equal(h.host.node("mp-guess").disabled,false);
  await h.guest.answer(s.sequence[1].episode);
  assert.equal(h.guest.node("mp-guess").disabled,true);
  assert.equal(h.guest.frame(),h.host.frame());
  h.clock.at+=3100;await h.guest.pulse(100);
  assert.equal(h.guest.node("mp-guess").disabled,false);
  await h.guest.event("mp-skip","click");
  assert.equal(h.guest.node("mp-guess").disabled,true);
  h.clock.at=s.endsAt+1;await Promise.all([h.host.pulse(100),h.guest.pulse(100)]);await settle();
  assert.equal(h.host.node("mp-game").hidden,true);assert.equal(h.guest.node("mp-game").hidden,true);
  assert.equal(h.host.node("mp-result").textContent,"Host wins!");
  assert.equal(h.guest.node("mp-result").textContent,"Host wins!");
  const room=(await loadRoom(h.db,h.code,h.clock.at)).state;
  const hostId=h.host.node("mp-reset").hidden?h.guest:h.host;
  await hostId.event("mp-reset","click");await h.host.pulse();await h.guest.pulse();
  assert.equal(h.host.node("mp-mode-setting").hidden,false);
  assert.equal(h.host.node("mp-game").hidden,true);
  assert.equal(h.host.blobUrls.size,0);assert.equal(h.guest.blobUrls.size,0);
  assert.equal(room.phase,"finished");
});

test("Time Attack decodes five future images and reuses the next blob without downloading it again",async()=>{
  const h=await pair("timeAttack"),s=await begin(h);
  assert.equal(h.host.imageRequests.size,6);assert.equal(h.host.blobUrls.size,6);
  const next="/api/multiplayer/frame/"+h.code+"/"+s.sequence[1].token;
  assert.equal(h.host.imageRequests.get(next),1);
  await h.host.answer(s.sequence[0].episode);
  assert.equal(h.host.frame(),s.sequence[1].token);
  assert.match(h.host.node("mp-image").src,/^blob:/);
  assert.equal(h.host.imageRequests.get(next),1);
  assert.equal(h.host.imageRequests.size,7);assert.equal(h.host.blobUrls.size,6);
  assert.equal(h.host.node("mp-image-status").hidden,true);
  assert.equal(h.host.node("mp-guess").disabled,false);
});

test("Speed activates the already buffered next image at its scheduled time even before another state reply",async()=>{
  const h=await pair(),s=await begin(h);
  const next="/api/multiplayer/frame/"+h.code+"/"+s.sequence[1].token;
  assert.equal(h.host.imageRequests.get(next),1);
  await h.host.answer(s.sequence[0].episode);
  assert.equal(h.host.node("mp-guess").disabled,true);
  h.host.blockPoll(true);h.clock.at+=501;
  await h.host.pulse(100);
  assert.equal(h.host.frame(),s.sequence[1].token);
  assert.equal(h.host.node("mp-image-status").hidden,true);
  assert.equal(h.host.node("mp-guess").disabled,false);
  assert.equal(h.host.imageRequests.get(next),1);
});

test("Create Lobby opens a settings step without a request; confirming creates the configured lobby",async()=>{
  const db=database(),clock={at:Date.now()},host=client(db,clock);
  assert.equal(host.node("mp-entrance").hidden,false);
  assert.equal(host.node("mp-create-form").hidden,true);
  await host.event("mp-create","click");
  assert.equal(host.node("mp-entrance").hidden,true);
  assert.equal(host.node("mp-create-form").hidden,false);assert.equal(host.apiRequests.length,0);
  await host.event("mp-setup-back","click");
  assert.equal(host.node("mp-entrance").hidden,false);assert.equal(host.apiRequests.length,0);
  await host.event("mp-create","click");host.node("mp-name").value="Host";
  host.node("mp-win-condition").value="rounds";await host.event("mp-win-condition","change");
  assert.equal(host.node("mp-goal-title").textContent,"Number of rounds");
  host.node("mp-goal-limit").value="7";await host.event("mp-create-form","submit");
  assert.equal(host.node("mp-create-form").hidden,true);assert.equal(host.node("mp-room").hidden,false);
  assert.match(host.node("mp-rules").textContent,/7 rounds/);
  assert.equal(host.apiRequests.filter(x=>x.action==="create").length,1);
  const code=host.node("mp-code").textContent;
  const guest=client(db,clock,{code});guest.node("mp-join-name").value="Guest";await guest.event("mp-join-form","submit");
  assert.match(guest.node("mp-rules").textContent,/7 rounds/);
});

test("Time Attack setup shows duration instead of points and applies it to the game timer",async()=>{
  const db=database(),clock={at:Date.now()},host=client(db,clock);
  await host.event("mp-create","click");host.node("mp-name").value="Host";
  host.node("mp-create-mode").value="timeAttack";await host.event("mp-create-mode","change");
  assert.equal(host.node("mp-speed-settings").hidden,true);assert.equal(host.node("mp-time-settings").hidden,false);
  assert.equal(host.node("mp-goal-limit").disabled,true);assert.equal(host.node("mp-duration").disabled,false);
  host.node("mp-duration").value="120";await host.event("mp-create-form","submit");
  const code=host.node("mp-code").textContent,guest=client(db,clock,{code});guest.node("mp-join-name").value="Guest";
  await guest.event("mp-join-form","submit");await host.pulse();
  await host.event("mp-start","click");
  const state=(await loadRoom(db,code,clock.at)).state;
  assert.equal(state.endsAt-state.startsAt,120000);assert.match(host.node("mp-rules").textContent,/120 seconds/);
});

test("Meme Battle clients create, autosave private captions, restore on reload, vote and show the final winner",async()=>{
  const h=await pair("memeBattle",{"mp-meme-rounds":1});
  assert.match(h.host.node("mp-rules").textContent,/1 round · 90 seconds/);
  assert.equal(h.host.node("mp-meme-settings").hidden,false);
  let s=await begin(h);await settle();await settle();
  assert.equal(h.host.node("mp-game").hidden,true);assert.equal(h.host.node("mp-meme-game").hidden,false);
  assert.equal(h.host.node("mp-meme-submit").disabled,true);
  const field=client=>client.node("mp-meme-fields").children[0].children[1].children[0];
  const type=async(client,text)=>{const input=field(client);input.value=text;input.events.get("input")();await settle();};
  await type(h.host,"Host joke");
  assert.equal(h.host.node("mp-meme-submit").disabled,false);
  const reloaded=client(h.db,h.clock,{code:h.code,storage:h.host.storage});await settle();await settle();
  assert.equal(field(reloaded).value,"Host joke");
  await h.guest.pulse();assert.equal(field(h.guest).value,"");assert.equal(h.guest.node("mp-meme-gallery").children.length,0);
  await type(h.guest,"Guest joke");
  await h.host.event("mp-meme-submit","click");assert.equal(field(h.host).disabled,true);
  await h.guest.event("mp-meme-submit","click");await h.host.pulse();await settle();
  assert.equal(h.host.node("mp-meme-editor").hidden,true);
  assert.equal(h.host.node("mp-meme-gallery").children.length,1);
  for(let i=0;i<2;i++){
    const vote=[h.host,h.guest].map(person=>person.node("mp-meme-gallery").children[0].children[2])
      .flatMap(actions=>actions.children).find(button=>button.textContent==="Like");
    assert.ok(vote);assert.equal(vote.disabled,false);vote.events.get("click")();await settle();
    s=(await loadRoom(h.db,h.code,h.clock.at)).state;
    assert.equal(s.meme.phase,i===0?"vote":"favorite");
    if(i===0)assert.equal(s.meme.presented,1);
    h.clock.at+=1000;
    await h.host.pulse();await h.guest.pulse();
  }
  assert.match(h.host.node("mp-meme-phase").textContent,/Choose your favorite/);
  const favorite=h.host.node("mp-meme-gallery").children.flatMap(card=>card.children[2].children)[0];
  favorite.events.get("click")();await settle();
  s=(await loadRoom(h.db,h.code,h.clock.at)).state;
  h.clock.at=s.meme.endsAt;
  await h.host.pulse();await h.guest.pulse();
  assert.match(h.host.node("mp-meme-phase").textContent,/Round results/);
  s=(await loadRoom(h.db,h.code,h.clock.at)).state;assert.deepEqual(s.players.map(p=>p.score),[1000,1000]);
  h.clock.at=s.meme.endsAt;await h.host.pulse();await h.guest.pulse();
  assert.equal(h.host.node("mp-result").textContent,"Draw: Host, Guest");
  assert.match(h.host.node("mp-meme-awards").children[0].children[0].textContent,/Guest.*1 favorite/);
  await h.host.event("mp-reset","click");assert.equal(h.host.node("mp-meme-game").hidden,true);
});

test("Survival preloads all images for the next timeline and displays them from cache after the reveal",async()=>{
  const h=await pair("survival",{"mp-game-type":"episodeTimeline"});
  const s=await begin(h);
  const next=s.sequence[1];
  const path=frame=>"/api/multiplayer/frame/"+h.code+"/"+frame.token;
  for(const client of [h.host,h.guest]){
    for(const frame of next.timeline)assert.equal(client.imageRequests.get(path(frame)),1);
    await client.event("mp-guess-form","submit");
  }
  const reveal=(await loadRoom(h.db,h.code,h.clock.at)).state;
  assert.equal(reveal.last.number,1);
  assert.equal(reveal.index,1);
  h.clock.at+=1000;
  await Promise.all([h.host.pulse(),h.guest.pulse()]);
  const entry=h.host.node("mp-history-list").children[0];
  const screenshots=entry.children[0];
  screenshots.children[0].events.get("click")();
  assert.deepEqual(screenshots.children[1].children.map(figure=>figure.children[0].src),
    s.sequence[0].timeline.map(path));
  h.clock.at=reveal.nextAt;
  await Promise.all([h.host.pulse(100),h.guest.pulse(100)]);
  for(const client of [h.host,h.guest]){
    assert.equal(client.frame(),next.token);
    assert.equal(client.node("mp-guess-submit").disabled,false);
    for(const frame of next.timeline)assert.equal(client.imageRequests.get(path(frame)),1);
  }
});

test("Survival lobby applies custom settings and both clients see the final reveal",async()=>{
  const h=await pair("survival",{"mp-survival-lives":1,"mp-survival-time":7});
  assert.match(h.guest.node("mp-rules").textContent,/1 starting lives · 7 seconds/);
  const s=await begin(h);
  assert.equal(h.host.frame(),h.guest.frame());
  await h.host.answer(s.sequence[0].episode);
  assert.equal(h.host.node("mp-guess").disabled,true);
  assert.match(h.host.node("mp-answer-status").textContent,/Guess submitted/);
  assert.equal(h.guest.node("mp-guess").disabled,false);
  assert.equal(h.host.node("mp-survival-reveal").hidden,true);
  assert.equal(h.host.node("mp-speed-history").hidden,true);
  h.clock.at=s.roundEndsAt;
  await Promise.all([h.host.pulse(),h.guest.pulse()]);
  for(const client of [h.host,h.guest]){
    assert.equal(client.node("mp-survival-reveal").hidden,false);
    assert.match(client.node("mp-survival-reveal").textContent,/^Round 1:/);
    assert.equal(client.node("mp-result").textContent,"Host wins!");
    assert.equal(client.node("mp-speed-history").hidden,false);
    assert.equal(client.node("mp-history-count").textContent,"(1)");
    const [entry]=client.node("mp-history-list").children;
    assert.equal(entry.getAttribute("data-round"),"1");
    assert.ok(entry.children[0].src.endsWith(s.sequence[0].token));
    assert.match(entry.children[2].children[0].textContent,new RegExp("^"+s.sequence[0].episode));
    assert.equal(entry.children[2].children[1].textContent,"Host answered correctly");
  }
  await h.host.event("mp-reset","click");
  assert.equal(h.host.node("mp-speed-history").hidden,true);
  assert.equal(h.host.node("mp-history-list").children.length,0);
});

test("Only the current host sees the lobby mode and settings controls",async()=>{
  const {host,guest}=await pair();
  const controls=["mp-mode-setting","mp-edit-settings"];
  for(const id of controls){
    assert.equal(host.node(id).hidden,false);
    assert.equal(guest.node(id).hidden,true);
  }
  assert.equal(guest.node("mp-mode").disabled,true);
  await guest.event("mp-mode","change");
  await guest.event("mp-edit-settings","click");
  assert.equal(guest.node("mp-create-form").hidden,true);
  await host.event("mp-leave","click");
  await guest.pulse();
  for(const id of controls)assert.equal(guest.node(id).hidden,false);
  assert.equal(guest.node("mp-mode").disabled,false);
});

test("Meme Battle displays the reroll count and preserves the local caption while loading a new frame", async () => {
  const h = await pair("memeBattle", {"mp-meme-reroll-enabled": true});
  const first = await begin(h);
  const reroll = h.host.node("mp-meme-reroll");
  assert.equal(reroll.hidden, false);
  assert.match(reroll.textContent, /3 left/);
  const field = h.host.node("mp-meme-fields").children[0].children[1].children[0];
  field.value = "Keep this caption";
  field.events.get("input")();
  await h.host.event("mp-meme-reroll", "click");
  await settle();
  assert.match(reroll.textContent, /2 left/);
  assert.equal(h.host.node("mp-meme-fields").children[0].children[1].children[0].value, "Keep this caption");
  const after = (await loadRoom(h.db, h.code, h.clock.at)).state;
  assert.notDeepEqual(after.meme.framesByAuthor[first.host], first.meme.framesByAuthor[first.host]);
});


test("An invitation joins with a blank nickname and remembers the assigned identity", async () => {
  const h=await pair();
  const guest=client(h.db,h.clock,{code:h.code});
  assert.equal(guest.node("mp-join-code").value,h.code);
  assert.equal(guest.node("mp-join-name").value,"");
  await guest.event("mp-join-form","submit");
  assert.equal(guest.node("mp-entrance").hidden,true);
  const generated=guest.node("mp-join-name").value;
  assert.ok(generated.length>0);
  assert.equal(guest.storage.get("community-guesser-mp-name"),generated);
  const token=guest.storage.get("community-guesser-mp-member-v1:"+h.code);
  assert.ok(token);
  const again=client(h.db,h.clock,{code:h.code,storage:guest.storage});
  await again.activate(true);
  assert.equal(again.node("mp-join-name").value,generated);
  assert.equal(again.storage.get("community-guesser-mp-member-v1:"+h.code),token);
  for(const id of ["mp-name","mp-join-name"]){
    const tag=html.match(new RegExp('<input[^>]*id="'+id+'"[^>]*>'))[0];
    assert.ok(!/\brequired\b/.test(tag));
    assert.match(tag,/maxlength="64"/);
  }
});

test("A two-player lobby shows the host's Hard Mode and the guest's Four Choices in the same round",async()=>{
  const h=await pair();
  await h.host.event("mp-edit-settings","click");
  assert.equal(h.host.node("mp-handicap-setting").hidden,false);
  assert.equal(h.host.node("mp-handicap-name-1").textContent,"Host");
  assert.equal(h.host.node("mp-handicap-name-2").textContent,"Guest");
  h.host.node("mp-handicap-enabled").checked=true;
  await h.host.event("mp-handicap-enabled","change");
  h.host.node("mp-handicap-1").value="hard";
  h.host.node("mp-handicap-2").value="four";
  await h.host.event("mp-create-form","submit");
  await h.host.event("mp-edit-settings","click");
  assert.equal(h.host.node("mp-handicap-1").value,"hard");
  assert.equal(h.host.node("mp-handicap-2").value,"four");
  await h.host.event("mp-setup-back","click");
  const s=await begin(h);
  assert.equal(h.host.frame(),h.guest.frame());
  assert.equal(h.host.node("mp-search").hidden,false);
  assert.equal(h.guest.node("mp-search").hidden,true);
  assert.equal(h.guest.node("mp-choices").children.length,4);
  assert.match(h.guest.node("mp-choices").children[0].textContent,/^S\d\dE\d\d .+/);
  h.host.node("mp-guess").value=s.sequence[0].episode;
  await h.host.event("mp-guess","input");
  assert.deepEqual(h.host.node("mp-suggestions").children.map(item=>item.textContent),[s.sequence[0].episode]);

  async function suggestionsFor(query){
    h.host.node("mp-guess").value=query;
    await h.host.event("mp-guess","input");
    return h.host.node("mp-suggestions").children.map(item=>item.textContent);
  }
  const unfiltered=await suggestionsFor("red");
  assert.equal(unfiltered.length,110);
  assert.ok(unfiltered.every(value=>/^S\d\dE\d\d$/.test(value)));
  assert.deepEqual(await suggestionsFor("x8"),unfiltered.filter(id=>id.endsWith("E08")));
  for(const query of ["3 8","3x08","S03E08"]){
    assert.deepEqual(await suggestionsFor(query),["S03E08"]);
  }
  await h.host.answer("red");
  assert.equal(h.host.apiRequests.some(request=>request.action==="guess"),false);
});

test("A signed-in Speed challenge defaults to Ranked and can be created as Casual",async()=>{
  const db=database(),clock={at:Date.now()};
  const account={id:"challenger",nickname:"Challenger"};
  const opponent=await saveProfile(db,"opponent","Opponent");
  for(const rated of [true,false]){
    const host=client(db,clock,{account});
    await host.openSpeedChallenge({profileId:opponent.profileId,nickname:opponent.nickname});
    assert.equal(host.node("mp-create-mode").value,"speed");
    assert.equal(host.node("mp-create-mode").disabled,true);
    assert.equal(host.node("mp-ranked").checked,true);
    assert.equal(host.node("mp-ranked").disabled,false);
    assert.equal(host.node("mp-speed-settings").hidden,true);
    if(!rated){
      host.node("mp-ranked").checked=false;
      await host.event("mp-ranked","change");
      assert.equal(host.node("mp-speed-settings").hidden,false);
      host.node("mp-goal-limit").value="7";
    }
    await host.event("mp-create-form","submit");
    const request=host.apiRequests.find(item=>item.action==="create");
    assert.equal(request.settings.ranked,rated);
    assert.equal(request.opponentProfileId,opponent.profileId);
    assert.equal(host.node("mp-room-title").textContent,rated?"Ranked Speed":"Speed");
    assert.equal(host.node("mp-room").hidden,false);
    const {state}=await loadRoom(db,host.node("mp-code").textContent,clock.at);
    assert.equal(state.settings.rounds,rated?10:7);
    assert.equal(state.visibility,"private");
  }
});

test("On the Clock preloads a private turn, shows both clocks and keeps the waiting player blind",async()=>{
  const h=await pair("onTheClock",{"mp-clock-same-frame":true,"mp-clock-time":75,"mp-wrong-guess-lock":0});
  const s=await begin(h);
  const [first,second]=s.clock.order[0]===s.host?[h.host,h.guest]:[h.guest,h.host];
  const url="/api/multiplayer/frame/"+s.code+"/"+s.sequence[0].token;
  assert.equal(s.settings.clockTime,75);
  assert.equal(s.settings.wrongGuessLock,0);
  assert.equal(first.node("mp-duel-clocks").children.length,2);
  assert.equal(first.imageRequests.get(url),1);
  assert.equal(first.frame(),s.sequence[0].token);
  assert.equal(first.node("mp-guess").disabled,false);
  assert.equal(second.imageRequests.has(url),false);
  assert.equal(second.node("mp-guess-form").hidden,true);
  await first.answer(s.sequence[0].episode);
  assert.equal(first.node("mp-guess-form").hidden,true);
  h.clock.at+=500;
  await second.pulse(100);await second.pulse(100);
  assert.equal(second.frame(),s.sequence[0].token);
  assert.equal(second.node("mp-guess").disabled,false);
  assert.equal(second.imageRequests.get(url),1);
});
