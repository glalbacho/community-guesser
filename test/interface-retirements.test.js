import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const game=readFileSync(new URL("../js/game.js",import.meta.url),"utf8");
const engine=readFileSync(new URL("../src/server/engine.js",import.meta.url),"utf8");

test("The retired Season Challenge has no menu item, selector or public mode",()=>{
  assert.doesNotMatch(html,/data-challenge="season"|id="season-select"|Season Challenge/);
  assert.doesNotMatch(game,/seasonSelect|seasonLabel|season:"Season Challenge"/);
  assert.doesNotMatch(engine,/case "season":|challenge==="season"/);
  // Filtering the set of seasons remains a valid, intentional Custom Game option.
  assert.match(html,/id="custom-seasons"|class="custom-seasons"/);
  assert.match(game,/customSeasons/);
});

test("Daily labels do not show Berlin or a reset hour",()=>{
  assert.match(html,/Five shared screenshots · resets daily/);
  assert.doesNotMatch(html,/resets 06:00 Berlin time/);
  assert.doesNotMatch(game,/resets 06:00 Berlin|dailyDate\(\) \+ " \(Berlin\)/);
  assert.match(game,/communityleDate\.textContent = dailyDate\(\);/);
  assert.match(game,/message = dailyDate\(\) \+ " · Round "/);
  assert.match(game,/progressDetail\.textContent = dailyDate\(\) \+ " · 5 \/ 5 completed"/);
  // The change is presentational only: server daily puzzles still align worldwide.
  assert.match(engine,/timeZone:"Europe\/Berlin"/);
});

test("Solo starts wait for account restoration, and daily guesses also send the account token",async()=>{
  const source=game.slice(game.indexOf("  async function requestGame("),game.indexOf("  async function playStatsToken("));
  const requestFor=new Function("fetch","window","accountHighScores","highScoreAccountVersion",
    "sessionId","soloAccountReady",source+"return requestGame;");
  const requests=[];
  const fetch=async (url,options)=>{
    requests.push({url,...options});
    return {ok:true,json:async()=>({})};
  };
  const {promise,resolve}=Promise.withResolvers();
  const accountWindow={COMMUNITY_ACCOUNT:{playStatsToken:async()=>"account-token"}};
  const signedIn=requestFor(fetch,accountWindow,true,0,"daily-session",promise);
  const guest=requestFor(fetch,{},false,0,"guest-session",Promise.resolve());
  const start=signedIn("start",{settings:{challenge:"daily"}});
  assert.equal(requests.length,0);
  resolve();
  await start;
  await signedIn("guess",{guess:"S01E01"});
  await guest("guess",{guess:"S01E01"});
  assert.equal(requests[0].headers.Authorization,"Bearer account-token");
  assert.equal(requests[1].headers.Authorization,"Bearer account-token");
  assert.equal(requests[2].headers.Authorization,undefined);
});

test("Only guests see or update the browser's saved Hard Mode high score",()=>{
  const source=game.slice(game.indexOf("  function modeHighKey("),game.indexOf("  async function refreshAccountHighScore("));
  const highScoreFor=new Function("localStorage","highEl","challenge","mode",`
    let high, score, accountHighScores=null, highScoreAccountVersion=0;
    ${source}
    return {
      reset(signedIn){accountHighScores=signedIn; resetHighScore();},
      guess(points,data){score=points; setHigh(data,0);}
    };
  `);
  const hardKey="community-guesser-high-score-hard";
  const values=new Map([[hardKey,"12"]]);
  const storage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)};
  const display={textContent:""};
  const high=highScoreFor(storage,display,"classic","hard");
  high.reset(null);
  assert.equal(display.textContent,"…");
  high.reset(true);
  high.guess(4,{accountScore:4});
  assert.equal(display.textContent,"4");
  assert.equal(values.get(hardKey),"12");
  high.reset(false);
  assert.equal(display.textContent,"12");
  high.guess(13,{});
  high.reset(false);
  assert.equal(display.textContent,"13");
});

test("Hall of Fame no longer shows minimum point or mode-count captions",()=>{
  assert.doesNotMatch(game,/Minimum 1 point|rankings with scores/);
  assert.match(game,/caption\.textContent="Website Top 3";/);
});

test("Keyboard replay scrolls to the top and restores focus without scrolling",()=>{
  assert.match(game,/resetGame\(focusAfterReplay=false\)/);
  assert.match(game,/if\(focusInputAfterReplay\)\s*\{\s*focusInputAfterReplay=false;/);
  assert.match(game,/if\(!gameOver && !awaitingNext && !textAnswer\.hidden && !input\.disabled\)input\.focus\(\{preventScroll:true\}\);/);
  assert.match(game,/if\(focusAfterReplay\)window\.scrollTo\(\{top:0,behavior:"instant"\}\);/);
  assert.match(game,/event\.preventDefault\(\);\s*resetGame\(true\);\s*\}\);\s*\/\/ First click/);
});


test("Custom Game tracks its own score but cannot display or claim website rankings",()=>{
  assert.match(game,/if\(challenge==="custom"\|\|challenge==="noEndTags"\)return;/);
  assert.match(game,/else if\(challenge!=="custom"\)checkBoard\(finalScore\)/);
  const publicGroups=game.slice(game.indexOf("const highscoreGroups"),game.indexOf("function createHighscoreCard"));
  assert.doesNotMatch(publicGroups,/custom:/);
  assert.doesNotMatch(game,/Custom Game · saved settings/);
  assert.match(game,/function modeHighKey\(\)/);
  assert.match(game,/function setHigh\(/);
});


test("Hide-solved Custom option is conditional and removes only verified solved suggestions",()=>{
  assert.match(html,/id="custom-hide-solved-row" hidden/);
  assert.match(html,/id="custom-hide-solved"/);
  assert.match(game,/hideSolvedRow\.hidden=!once/);
  assert.match(game,/customModifiers\.hideSolved\.disabled=!once/);
  assert.match(game,/if\(!once\)customModifiers\.hideSolved\.checked=false/);
  assert.match(game,/!hideSolvedEnabled\(\) \|\| !solvedEpisodes\.has\(ep\.id\)/);
  assert.match(game,/solvedEpisodes=new Set\(hideSolvedEnabled\(\)&&Array\.isArray\(data\.solvedEpisodes\)/);
  assert.match(game,/if\(hideSolvedEnabled\(\)&&Array\.isArray\(result\.solvedEpisodes\)\)/);
  assert.match(game,/solvedEpisodes=new Set\(\);/);
  assert.match(game,/else if\(challenge!=="custom"\)checkBoard\(finalScore\)/);
});

test("Numbers-only guessing ignores titles while keeping numeric suggestions",()=>{
  const episodes=[
    {id:"S02E08",title:"Cooperative Calligraphy"},
    {id:"S03E08",title:"Documentary Filmmaking: Redux"},
    {id:"S03E09",title:"Foosball and Nocturnal Vigilantism"}
  ];
  const helpers=game.slice(game.indexOf("  const label = ep =>"),game.indexOf("  const seasonNumber ="));
  const lookup=game.slice(game.indexOf("  function numbersOnly()"),game.indexOf("  function closeSuggestions()"));
  const searchFor=new Function("episodes","challenge","mode","customNumbers",helpers+
    "const seasonNumber = ep => Number(ep.id.slice(1,3));"+
    "const customHas = feature => challenge === 'custom' && customNumbers && feature === 'numbers';"+
    "const customSeasons = [3]; const hideSolvedEnabled = () => false;"+
    lookup+"return search;");
  for(const [challenge,mode] of [["classic","hard"],["classic","impossible"],["custom","normal"]]){
    const search=searchFor(episodes,challenge,mode,true);
    const available=search("");
    assert.deepEqual(search("red"),available);
    assert.deepEqual(search("red",true),[]);
    for(const query of ["3 8","3x08","S03E08"]){
      assert.deepEqual(search(query,true),[episodes[1]]);
    }
    assert.deepEqual(search("x8"),available.filter(ep=>ep.id.endsWith("E08")));
  }
  assert.deepEqual(searchFor([episodes[1]],"custom","normal",true)("red",true),[]);
  assert.deepEqual(searchFor(episodes,"classic","normal",false)("red"),[episodes[1]]);
  assert.deepEqual(searchFor(episodes,"custom","normal",false)("red",true),[episodes[1]]);
});

test("Communityle branding has no hyphen while the existing game route and IDs stay stable",()=>{
  assert.doesNotMatch(html,/Community-le|COMMUNITY-LE/);
  assert.doesNotMatch(game,/Community-le|COMMUNITY-LE/);
  assert.match(html,/data-challenge="communityle"[^>]*><span>Communityle<\/span>/);
  assert.match(html,/COMMUNITYLE · DAILY/);
  assert.match(game,/communityle: "Communityle"/);
  assert.match(game,/Play today's Communityle:/);
  assert.match(game,/#\/communityle/);
});

test("Daily, End Tag and Timeline categories each have a separate navigation panel",()=>{
  for(const category of ["daily","endtag","timeline"]){
    assert.ok(html.includes('id="open-'+category+'-menu"'));
    assert.match(html,new RegExp('id="'+category+'-menu-list"[^>]*hidden'));
    assert.ok(html.includes('id="'+category+'-menu-back"'));
  }
  assert.doesNotMatch(html,/<details class="timeline-menu"/);
  const main=html.match(/<nav id="challenge-main-list"[\s\S]*?<\/nav>/)[0];
  const labels=[...main.matchAll(/<button[^>]*><span>([^<]+)<\/span>/g)].map(m=>m[1]);
  assert.deepEqual(labels,["Classic game","Daily Challenges","One Life, 110","Four Choices","End Tag Related Games","Timeline Games","Progressive Reveal","+ Custom Game"]);
  assert.match(game,/mainChallengeList\.hidden=!!selected/);
  assert.match(game,/group\.list\.hidden=key!==activeChallengeSubmenu/);
});
test("Grouping uses real pointer-driven card movement and captured drop targets",()=>{
  const grouping=game.slice(game.indexOf("function renderGrouping"),game.indexOf("function renderTimeline"));
  assert.match(grouping,/setPointerCapture/);
  assert.match(grouping,/pointermove/);
  assert.match(grouping,/translate3d/);
  assert.match(grouping,/pointerup/);
  assert.match(grouping,/groupDropTarget/);
  assert.doesNotMatch(grouping,/dataTransfer/);
});

test("Meme picker uses visible images and pointer drop target",()=>{
  assert.match(html,/id="meme-frame-picker"/);
  assert.match(game,/memePicker\.showModal\(\)/);
  assert.match(game,/paintFrame\(frame,preview,true\)/);
  assert.match(game,/memeDropHit\(img\)/);
  assert.match(game,/importMemeFrame\(b\.querySelector\("img"\)\)/);
});

test("Meme button only highlights when the dragged frame is over it",()=>{
  const helper=game.slice(game.indexOf("function highlightMemeDrop"),game.indexOf("// Drag single-view screenshots"));
  assert.match(helper,/classList\.toggle\("meme-drop-hover",memeDropHit\(frame\)\)/);
  assert.doesNotMatch(helper,/meme-drop-ready|meme-floating-drop/);
});

test("Meme hitbox accepts frame overlap and a 16px Euclidean neighbourhood",()=>{
  const source=game.slice(game.indexOf("const memeDropEpsilon="),game.indexOf("function highlightMemeDrop"));
  const button={left:100,right:200,top:100,bottom:150};
  const hit=new Function("memeFromGame",source+";return memeDropHit;")({getBoundingClientRect:()=>button});
  const frame=(left,right,top,bottom)=>({getBoundingClientRect:()=>({left,right,top,bottom})});
  assert.equal(hit(frame(0,100,100,150)),true);
  assert.equal(hit(frame(0,84,100,150)),true);
  assert.equal(hit(frame(0,83,100,150)),false);
  assert.equal(hit(frame(0,90,0,90)),true);
  assert.equal(hit(frame(0,88,0,88)),false);
});
