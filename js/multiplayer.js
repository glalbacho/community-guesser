(() => {
  "use strict";
  const $=id=>document.getElementById(id);
  const view=$("multiplayer-view");
  if(!view)return;
  const imageCache=window.COMMUNITY_MP_PRELOAD((frame,options)=>fetch(frame.image,token&&(state?.room.mode==="onTheClock"||state?.room.settings.ranked)
    ?{...options,headers:{Authorization:"Bearer "+token}}:options));
  const episodes=window.COMMUNITY_EPISODES||[],byId=Object.fromEntries(episodes.map(ep=>[ep.id,ep]));
  const entrance=$("mp-entrance"),roomPanel=$("mp-room"),gamePanel=$("mp-game");
  const name=$("mp-name"),joinName=$("mp-join-name"),joinCode=$("mp-join-code"),mode=$("mp-mode");
  const createSettings=$("mp-create-form"),createMode=$("mp-create-mode");
  const visibility=$("mp-visibility"),lobbyPassword=$("mp-create-password"),joinPassword=$("mp-join-password");
  const removePassword=$("mp-remove-password"),browse=$("mp-browse");
  const publicPanel=$("mp-public-lobbies"),publicStatus=$("mp-public-status"),publicList=$("mp-public-list");
  const winCondition=$("mp-win-condition"),goalLimit=$("mp-goal-limit"),duration=$("mp-duration");
  const ranked=$("mp-ranked"),rankedRules=$("mp-ranked-rules"),ratingResult=$("mp-rating-result");
  const status=$("mp-status"),members=$("mp-players"),clock=$("mp-clock");
  const start=$("mp-start"),reset=$("mp-reset"),leave=$("mp-leave");
  const guessForm=$("mp-guess-form"),searchBox=$("mp-search");
  const input=$("mp-guess"),submit=$("mp-guess-submit"),skip=$("mp-skip");
  const suggestions=$("mp-suggestions"),image=$("mp-image"),imageStatus=$("mp-image-status");
  const answerStatus=$("mp-answer-status"),result=$("mp-result"),rules=$("mp-rules");
  const title=mode=>({speed:"Speed",timeAttack:"Time Attack",onTheClock:"On the Clock",survival:"Survival Battle",memeBattle:"Make it a Meme",
    copyFrame:"Copy the Frame",telephone:"Telephone",drawGuess:"Draw & Guess"})[mode];
  const isDrawing=mode=>["copyFrame","telephone","drawGuess"].includes(mode);
  const drawWithoutScore=mode=>mode==="copyFrame"||mode==="telephone";
  const isGuessGame=mode=>["speed","timeAttack","survival","onTheClock"].includes(mode);
  const advanced=$("mp-advanced"),gameType=$("mp-game-type");
  const clockSettings={
    clockTime:["mp-clock-time",60],clockStartBonus:["mp-clock-start-bonus",3],
    clockWrongBonus:["mp-clock-wrong-bonus",0],clockSameFrame:["mp-clock-same-frame",false],
    clockWatch:["mp-clock-watch",false]
  };
  const unsupportedClockFeatures=["three","reveal","once","hideSolved"];
  const useCustom=$("mp-use-custom");
  const handicapEnabled=$("mp-handicap-enabled"),handicapSetting=$("mp-handicap-setting");
  const handicapInputs=[$("mp-handicap-1"),$("mp-handicap-2")];
  const handicapLabels={normal:"Normal",hard:"Hard Mode",four:"Four Choices"};
  const seasons=[1,2,3,4,5,6];
  const features=["four","numbers","endTags","noEndTags","three","reveal","distort","once","hideSolved"];
  const featureInput=key=>$("mp-feature-"+key);
  const choices=$("mp-choices"),timeline=$("mp-timeline"),frameView=$("mp-frame-view"),effect=$("mp-image-effect");
  const previousFrame=$("mp-prev-frame"),nextFrame=$("mp-next-frame"),revealMore=$("mp-reveal-more");
  let active=false,code="",token="",state=null,offset=0,busy=false,pollBusy=false;
  let configuring=false, editing=false, historyMatch=null, historyCount=0;
  let challengeOpponent=null;
  let handicapPlayers=[];
  let timer=null,clockTimer=null,version=0,selected=null,highlighted=-1,visible=[];
  let imageReady=false,imageFailed=false,lastRound="",lastReveal="",messageUntil=0,lastPoll=0,answerMessage="";
  let nextPollAllowed=0,clockRetryAt=0;
  let clockLabels=[],clockValues=[];
  let frameIndex=0,displayedFrame="",effectKey="",timelineSelection=-1,timelineItems=[];
  const protectedCache=()=>window.COMMUNITY_MP_PRELOAD((frame,options)=>fetch(frame.image,{
    ...options,headers:{Authorization:"Bearer "+token}
  }));
  const drawingUI=window.COMMUNITY_DRAWING_UI({cache:protectedCache(),episodes,matchEpisodes:matches,now:()=>now(),isActive:()=>active,
    send:async (action,details,blob)=>{
      const generation=version,currentCode=code,currentToken=token;
      const response=await request(action,details,blob);
      if(generation===version&&code===currentCode&&token===currentToken)apply(response);
    }});
  const memeUI=window.COMMUNITY_MEME_BATTLE_UI({cache:protectedCache(),now:()=>now(),isActive:()=>active,send:mutate,
    save:async details=>{
      const generation=version,currentCode=code;
      try{const response=await request("meme-draft",details);if(generation===version&&code===currentCode){apply(response);return true;}}
      catch(_){}return false;
    }});
  const credentialKey=room=>"community-guesser-mp-member-v1:"+room;
  const label=id=>byId[id]?id+" "+byId[id].title:id;
  const numbersOnly=()=>state?.me.numbersOnly??state?.room.settings.guess?.features.numbers;
  const guessLabel=id=>numbersOnly()?id:label(id);
  const answerLabel=answer=>[answer.answer&&label(answer.answer),answer.order].filter(Boolean).join(" · ");
  const now=()=>Date.now()+offset;
  const routeCode=()=>window.location.hash.match(/^#\/multiplayer\/([A-HJ-NP-Z2-9]{6})$/i)?.[1].toUpperCase()||"";
  function setRoute(room){
    const url=window.location.pathname+window.location.search+"#/multiplayer"+(room?"/"+room:"");
    window.history.replaceState(null,"",url);
  }
  function remember(){
    const nickname=state.room.players.find(p=>p.id===state.me.id)?.name||name.value.trim();
    if(!name.readOnly)name.value=joinName.value=nickname;
    try{
      localStorage.setItem(credentialKey(code),token);
      if(!state.me.account)localStorage.setItem("community-guesser-mp-name",nickname);
    }catch(_){}
  }
  function report(message,error=false){status.textContent=message;status.classList.toggle("mp-error",error);}
  function feedback(message,error=false){
    answerMessage=message;
    answerStatus.textContent=message;answerStatus.classList.toggle("mp-error",error);
    messageUntil=now()+3000;
  }
  function clearSuggestions(){suggestions.replaceChildren();suggestions.hidden=true;input.setAttribute("aria-expanded","false");input.removeAttribute("aria-activedescendant");highlighted=-1;}
  function matches(query, forSubmission=false){
    const q=query.trim().toLowerCase();
    if(!q)return [];
    const config=state?.room.settings.guess;
    const pool=episodes.filter(ep=>(!config||config.seasons.includes(Number(ep.id.slice(1,3)))&&
      (!config.features.endTags||ep.id!=="S01E01"))&&!state?.me.solved?.includes(ep.id));
    const numeric=q.match(/^s?0*(\d+)\s*(?:e|x|\s)\s*0*(\d+)$/);
    if(numeric)return pool.filter(ep=>Number(ep.id.slice(1,3))===Number(numeric[1])&&Number(ep.id.slice(4))===Number(numeric[2]));
    const episode=q.match(/^[ex]\s*(\d+)$/);
    if(episode)return pool.filter(ep=>Number(ep.id.slice(4))===Number(episode[1]));
    const season=q.match(/^s?0*(\d+)(?:e|x)?$/);
    if(season)return pool.filter(ep=>Number(ep.id.slice(1,3))===Number(season[1]));
    if(numbersOnly())return forSubmission?[]:pool;
    const normalized=q.replace(/[^a-z0-9]+/g," ").trim();
    return pool.filter(ep=>label(ep.id).toLowerCase().replace(/[^a-z0-9]+/g," ").includes(normalized));
  }
  function choose(ep){selected=ep;input.value=guessLabel(ep.id);clearSuggestions();input.focus({preventScroll:true});}
  function fitGameView(smooth=false){
    if(active&&!gamePanel.hidden)
      window.COMMUNITY_PLAY_VIEWPORT?.fit(frameView.hidden?timeline:frameView,guessForm,{smooth});
  }
  function showSuggestions(){
    selected=null;clearSuggestions();
    if(input.disabled||input.readOnly)return;
    visible=matches(input.value);
    if(!visible.length)return;
    visible.forEach((ep,i)=>{
      const item=document.createElement("button");item.type="button";item.role="option";
      item.id="mp-option-"+i;item.textContent=guessLabel(ep.id);item.tabIndex=-1;
      item.addEventListener("pointerdown",event=>event.preventDefault());
      item.addEventListener("click",()=>choose(ep));suggestions.appendChild(item);
    });
    suggestions.hidden=false;input.setAttribute("aria-expanded","true");
  }
  function highlight(index){
    if(!visible.length)return;
    highlighted=(index+visible.length)%visible.length;
    Array.from(suggestions.children).forEach((item,i)=>{
      item.classList.toggle("active",i===highlighted);item.setAttribute("aria-selected",String(i===highlighted));
    });
    const item=suggestions.children[highlighted];input.setAttribute("aria-activedescendant",item.id);item.scrollIntoView({block:"nearest"});
  }
  async function request(action,details={},blob=null){
    const sent=Date.now(),controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),12000);
    try{
      const path="/api/multiplayer"+(blob?"?"+new URLSearchParams({action,code,match:details.match,step:details.step}):"");
      const headers=blob?{"Content-Type":blob.type,Authorization:"Bearer "+token}:{"Content-Type":"application/json"};
      if(action==="create"||action==="join"){
        const accountToken=await window.COMMUNITY_ACCOUNT?.lobbyToken();
        if(accountToken)headers.Authorization="Bearer "+accountToken;
      }
      const response=await fetch(path,{method:"POST",cache:"no-store",headers,signal:controller.signal,
        body:blob||JSON.stringify({action,code,token,...details})});
      let data;
      try{data=await response.json();}catch(_){throw new Error("Multiplayer could not connect. Please retry.");}
      if(!response.ok){
        const error=new Error(data.error||"Could not connect.");
        error.status=response.status;
        if(response.status===429)error.retryAfter=Number(response.headers.get("Retry-After"))||5;
        throw error;
      }
      return {data,offset:data.serverTime-(sent+Date.now())/2};
    }finally{clearTimeout(timeout);}
  }
  function apply(response){
    const data=response.data;
    if(state&&data.room.code===state.room.code&&data.version<state.version)return;
    offset=response.offset;
    const previousMatch=state?.room.match;
    state=data;
    if(previousMatch!==data.room.match){
      answerStatus.textContent="";answerMessage="";lastReveal="";messageUntil=0;
      clockRetryAt=0;
      imageCache.clear();memeUI.clear();drawingUI.clear();showFrame(null,true);
    }
    if(data.credentials){joinPassword.value="";lobbyPassword.value="";publicPanel.hidden=true;code=data.room.code;token=data.credentials.token;remember();setRoute(code);}
    if(data.credentials||editing&&(data.room.phase!=="waiting"||data.room.host!==data.me.id)) {configuring=false;editing=false;}
    const current=data.round||data.pendingRound||data.spectatorRound;
    const buffered=[current,...(data.prefetch||[])].filter(Boolean);
    imageCache.prepare(buffered.flatMap(round=>round.timeline||round.images||[round]));
    render();
    if(data.room.match&&previousMatch!==data.room.match)fitGameView();
    if(data.outcome){
      const {correct,skipped}=data.outcome;
      feedback(correct?"Correct!":(skipped?"Skipped. ":"Wrong. ")+answerLabel(data.outcome),!correct);
      if(!correct){selected=null;input.value="";}
      window.COMMUNITY_SOUNDS?.answer(correct);
    }else if(data.notice)feedback(data.notice);
  }
  function canEditLobby(){
    return state?.room.phase==="waiting"&&state.room.host===state.me.id;
  }
  function render(){
    const s=state?.room;
    updateHandicapDraft();
    $("mp-remove-password-label").hidden=!editing||!s?.locked;
    entrance.hidden=!!s||configuring;createSettings.hidden=!configuring;roomPanel.hidden=!s||configuring&&!editing;
    if(!s){gamePanel.hidden=true;window.COMMUNITY_SELECTS?.close(mode);memeUI.clear();drawingUI.clear();return;}
    const host=s.host===state.me.id,waiting=s.phase==="waiting",finished=s.phase==="finished";
    $("mp-code").textContent=s.code;
    $("mp-room-title").textContent=s.settings.ranked?"Ranked Speed":title(s.mode);
    const showLobbyControls=canEditLobby()&&!editing;
    $("mp-edit-settings").hidden=!showLobbyControls;
    $("mp-edit-settings").disabled=busy;
    $("mp-confirm-create").textContent=editing?"Save settings":"Enter lobby";
    start.hidden=editing;
    mode.value=s.mode;mode.disabled=!showLobbyControls||busy||!!s.challenge;
    window.COMMUNITY_SELECTS?.sync(mode);
    $("mp-mode-setting").hidden=!showLobbyControls||!!s.challenge;
    const settings=s.settings||{winCondition:"rounds",targetScore:10,rounds:10,duration:90};
    const duel=s.mode==="onTheClock",wrongLock=settings.wrongGuessLock??3;
    const goal=settings.winCondition==="rounds"?settings.rounds+" round"+(settings.rounds===1?"":"s")+" · most points wins":"First to "+settings.targetScore+" point"+(settings.targetScore===1?"":"s");
    rules.textContent=s.mode==="speed"?goal+" · first correct answer wins the round"+(wrongLock?" · "+wrongLock+"s wrong guess lock.":".")
      :duel?settings.clockTime+"s each · "+(settings.clockSameFrame?"same frame per pair of turns":settings.clockWatch?"different frames with spectating":"different frames")+
        (settings.clockStartBonus?" · "+settings.clockStartBonus+"s for the first player":"")+
        (wrongLock?" · "+wrongLock+"s wrong guess lock":"")+
        (settings.clockWrongBonus?" · wrong guesses give the opponent "+settings.clockWrongBonus+"s":"")+"."
      :s.mode==="survival"?settings.survivalLives+" starting lives · "+settings.survivalTime+" seconds per round · a wrong or missing guess costs one life."
      :s.mode==="memeBattle"?settings.memeRounds+" round"+(settings.memeRounds===1?"":"s")+" · "+settings.captionTime+" seconds to create · "+(settings.memeFrames===4?"four-frame comic":"single frame")+" · "+(settings.sameMemeFrames?"same starting frames":"different starting frames")+(settings.memeReroll?" · "+settings.memeRerollLimit+" rerolls per round":"")+"."
      :isDrawing(s.mode)?settings.drawingRounds+(s.mode==="telephone"?" turns":" drawing rounds")+" · "+settings.drawingTime+" seconds"+(s.mode==="copyFrame"&&settings.decreasingTime?" at the start":" per turn")+(s.mode==="drawGuess"?" · Guess the episode at the end.":".")
      :settings.duration+" seconds · same screenshots in the same order · wrong answers and skips lock you for 3 seconds.";
    const handicapSummary=$("mp-handicap-summary");
    handicapSummary.hidden=!settings.handicap;
    handicapSummary.textContent=settings.handicap?"Handicap Mode · "+settings.handicap.map(({playerId,preset})=>
      s.players.find(p=>p.id===playerId)?.name+" — "+handicapLabels[preset]).join(" · "):"";
    const historyPanel=$("mp-speed-history"), historyList=$("mp-history-list"), history=s.speedHistory||s.survivalHistory||[];
    historyPanel.hidden=!history.length;
    if(historyMatch!==s.match||historyCount>history.length){
      historyMatch=s.match;historyCount=0;historyList.replaceChildren();historyPanel.open=false;
    }
    $("mp-history-count").textContent="("+history.length+")";
    for(;historyCount<history.length;historyCount++){
      const entry=history[historyCount],item=document.createElement("li"),answer=document.createElement("strong"),roundResult=document.createElement("span");
      item.setAttribute("data-round",String(entry.number));
      answer.textContent=answerLabel({answer:entry.episode,order:entry.order});
      const names=entry.correctPlayers||(entry.winnerName?[entry.winnerName]:[]);
      roundResult.textContent=(names.length?names.join(", ")+" answered correctly":"Nobody answered correctly")+
        (entry.tiebreak?" · Tiebreak: one life each.":"");
      const caption=document.createElement("div");caption.className="mp-history-caption";caption.append(answer,roundResult);
      const frames=entry.timeline||entry.images;
      if(frames){
        const screenshots=document.createElement("details"),summary=document.createElement("summary");
        summary.textContent="Round screenshots";screenshots.append(summary);
        let gallery;
        function populateScreenshots(){
          if(gallery)return;
          gallery=document.createElement("div");gallery.className="mp-history-images";
          frames.forEach((frame,index)=>{
            const figure=document.createElement("figure"),shot=document.createElement("img"),caption=document.createElement("figcaption");
            caption.textContent=entry.timeline?String.fromCharCode(65+index):String(index+1);
            shot.src=frame.image;shot.loading="lazy";shot.alt="Screenshot "+caption.textContent;figure.append(shot,caption);gallery.append(figure);
          });
          screenshots.append(gallery);
        }
        summary.addEventListener("click",populateScreenshots);
        screenshots.addEventListener("toggle",()=>{if(screenshots.open)populateScreenshots();});
        item.append(screenshots);
      }else if(entry.frame?.image){
        const shot=document.createElement("img");shot.className="mp-history-frame";shot.alt="Round "+entry.number;shot.loading="lazy";shot.decoding="async";shot.width=640;shot.height=360;
        const retry=document.createElement("button");retry.type="button";retry.className="mp-button secondary mp-history-retry";retry.textContent="Retry screenshot";retry.hidden=true;
        shot.addEventListener("error",()=>{retry.hidden=false;});shot.addEventListener("load",()=>{retry.hidden=true;});
        retry.addEventListener("click",()=>{retry.hidden=true;shot.src=entry.frame.image;});
        shot.src=entry.frame.image;item.append(shot,retry);
      }
      item.append(caption);historyList.append(item);
    }
    members.replaceChildren();
    s.players.slice().sort((a,b)=>s.mode==="survival"?b.lives-a.lives:b.score-a.score).forEach(p=>{
      const row=document.createElement("li");
      row.className="mp-player"+(p.id===state.me.id?" mp-self":"");
      const identity=document.createElement("span");identity.className="mp-player-name";
      identity.textContent=p.name+(p.id===state.me.id?" (you)":"");
      const detail=document.createElement("small");
      detail.textContent=p.forfeited?"Forfeited":p.left?"Left":!p.online?"Disconnected":s.mode==="survival"&&p.lives===0?"Eliminated":p.id===s.host?"Host":p.done?"Finished":"";
      const score=document.createElement("strong");score.textContent=s.mode==="survival"?p.lives+(p.lives===1?" life":" lives"):String(p.score);
      row.append(identity,detail);if(!drawWithoutScore(s.mode))row.appendChild(score);members.appendChild(row);
    });
    start.hidden=!waiting||!host||editing;
    const connected=s.players.filter(p=>p.online&&!p.left).length;
    start.disabled=busy||(duel?connected!==2:connected<2);
    reset.hidden=!finished||!host;reset.disabled=busy;
    leave.disabled=busy;
    gamePanel.hidden=configuring&&!editing||s.mode==="memeBattle"||isDrawing(s.mode)||waiting||finished||s.phase==="closed";
    const activeGame=configuring&&!editing?null:state;
    memeUI.render(activeGame,busy);
    drawingUI.render(activeGame,busy);
    result.hidden=!finished||drawWithoutScore(s.mode);
    ratingResult.hidden=true;
    if(finished){
      const winners=s.winners.map(id=>s.players.find(p=>p.id===id)?.name).filter(Boolean);
      result.textContent=winners.length===1?winners[0]+" wins!":"Draw"+(winners.length?": "+winners.join(", "):"");
      if(s.rankedAborted)result.textContent="Ranked match cancelled. No ratings changed.";
      const rating=s.rankedResult?.find(entry=>entry.id===state.me.id);
      if(rating){
        const current=Math.round(rating.rating), change=current-Math.round(rating.before);
        ratingResult.textContent="Place "+rating.place+" of "+s.rankedResult.length+" · "+current+" Elo ("+(change>0?"+":"")+change+")";
        ratingResult.hidden=false;
      }
      if(duel&&s.clock?.reason==="loading")result.textContent+=" The other player's screenshot did not load in time.";
      report(host?"Play again from the lobby.":"Waiting for the host to return to the lobby.");
    }else if(waiting)report(host?(start.disabled?"Waiting for another player…":"Ready when you are."):"Waiting for the host to start…");
    else report("");
    const survivalReveal=$("mp-survival-reveal");
    const showSurvivalReveal=s.mode==="survival"&&!!s.last&&(finished||now()<s.nextAt);
    survivalReveal.hidden=!showSurvivalReveal;
    const revealText=showSurvivalReveal?"Round "+s.last.number+": "+answerLabel(s.last)+(s.last.tiebreak?" · Tiebreak: one life each.":""):"";
    if(survivalReveal.textContent!==revealText)survivalReveal.textContent=revealText;
    if(s.last&&s.last.until>now()){
      const reveal=s.match+":"+s.last.until;
      if(reveal!==lastReveal){
        lastReveal=reveal;
        const winner=s.players.find(p=>p.id===s.last.winner);
        feedback((winner?winner.name+" scored! ":"Time's up. ")+answerLabel(s.last));
      }
    }
    $("mp-duel-clocks").hidden=!duel;
    $("mp-clock-guess").hidden=!duel;
    if(duel)renderClockPlayers(s);
    else {guessForm.hidden=false;showFrame(state.round);}
    skip.hidden=s.mode!=="timeAttack";
    updateClock();
  }
  function showFrame(round,force=false){
    if(!force&&(round?.token||"")===lastRound){refreshFrameEffect(round);return;}
    lastRound=round?.token||"";
    selected=null;input.value="";clearSuggestions();
    frameIndex=0;displayedFrame="";effectKey="";timelineSelection=-1;
    imageReady=false;imageFailed=false;image.hidden=true;imageStatus.hidden=false;
    image.removeAttribute("src");image.setAttribute("data-round",lastRound);
    effect.hidden=true;
    choices.replaceChildren();choices.hidden=!round?.choices;
    searchBox.hidden=!!(round?.choices||round?.timeline);
    submit.hidden=!!round?.choices;
    submit.textContent=round?.timeline?"Submit order":"Guess";
    for(const id of round?.choices||[]){
      const option=document.createElement("button");
      option.type="button";option.className="mp-button secondary";option.textContent=guessLabel(id);
      option.addEventListener("click",()=>submitRound(id));choices.append(option);
    }
    frameView.hidden=!!round?.timeline;
    timeline.hidden=!round?.timeline;
    $("mp-timeline-instructions").hidden=!round?.timeline;
    $("mp-frame-controls").hidden=!round?.images;
    $("mp-reveal-controls").hidden=!round?.stage;
    if(!round)return;
    if(round.timeline)showTimeline(round);
    else loadFrame(round);
    if(round.number===1&&(round.choices||round.timeline))fitGameView();
  }
  function loadFrame(round){
    const frame=round.images?.[frameIndex]||round;
    displayedFrame=frame.token;effectKey="";
    imageReady=false;imageFailed=false;image.hidden=true;effect.hidden=true;imageStatus.hidden=false;
    imageStatus.textContent="Loading screenshot…";
    $("mp-frame-count").textContent=round.images?(frameIndex+1)+" / "+round.images.length:"";
    const match=state.room.match;
    const display=url=>{
      if(lastRound!==round.token||displayedFrame!==frame.token||state?.room.match!==match)return;
      image.src=url;image.hidden=false;imageStatus.hidden=true;imageReady=true;updateClock();
      refreshFrameEffect(state.round||state.spectatorRound);
    };
    const cached=imageCache.ready(frame);
    if(cached)display(cached);
    else imageCache.load(frame).then(display).catch(()=>{
      if(lastRound!==round.token||displayedFrame!==frame.token||state?.room.match!==match)return;
      imageFailed=true;imageStatus.textContent="Screenshot failed to load. Click to retry.";updateClock();
    });
  }
  function refreshFrameEffect(round){
    if(!round||round.timeline||!imageReady)return;
    const stage=round.stage||5,distort=state.room.settings.guess?.features.distort;
    const key=displayedFrame+":"+stage+":"+!!distort;
    if(effectKey===key)return;
    effectKey=key;
    const style=distort?Number.parseInt(displayedFrame.slice(0,4),16):0;
    const filter=distort?"hue-rotate("+(style%360)+"deg) saturate(1.7)":"";
    const transform=distort?"rotate("+(style%27-13)+"deg) scale("+(1.15+(style%6)*.05)+")":"";
    const resolution=stage<5?[12,24,44,90][stage-1]:distort?35+style%35:0;
    effect.hidden=true;image.hidden=false;
    image.style.filter=resolution?"blur("+(stage<5?22-stage*4:2)+"px) "+filter:filter;
    image.style.transform=transform;
    if(!resolution)return;
    const draw=()=>{
      if(effectKey!==key)return;
      effect.width=resolution;
      effect.height=Math.max(1,Math.round(resolution*(image.naturalHeight||9)/(image.naturalWidth||16)));
      const context=effect.getContext("2d");
      if(!context)return;
      context.imageSmoothingEnabled=false;
      context.drawImage(image,0,0,effect.width,effect.height);
      effect.style.filter=filter;effect.style.transform=transform;
      effect.hidden=false;image.hidden=true;
    };
    if(typeof image.decode==="function")image.decode().then(draw).catch(()=>{});
    else if(image.naturalWidth)draw();
  }
  function paintTimeline(){
    timeline.replaceChildren(...timelineItems.map((item,index)=>{
      item.card.classList.toggle("mp-group-start",index%timelineColumns()===0);
      item.card.setAttribute("aria-pressed",String(index===timelineSelection));
      item.card.setAttribute("aria-label","Screenshot "+item.letter+", position "+(index+1));
      return item.card;
    }));
  }
  function timelineColumns(){
    const format=state.room.settings.guess.format;
    return format==="endTagPairs"?2:format==="episodeGroups"?4:3;
  }
  function showTimeline(round){
    const format=state.room.settings.guess.format;
    const instructions=$("mp-timeline-instructions");
    const text=format==="endTagPairs"?"Match each episode screenshot with its end tag in the same row."
      :format==="episodeGroups"?"Put each episode in its own row, in scene order with the end tag last."
      :format==="episodeTimeline"?"Arrange the scenes from earliest to latest.":"Arrange the screenshots in episode broadcast order.";
    const columns=timelineColumns();
    timeline.style.setProperty?.("--mp-columns",columns);
    timeline.style.setProperty?.("--mp-rows",Math.ceil(round.timeline.length/columns));
    instructions.textContent=text+" Select two screenshots to swap them.";
    timelineItems=round.timeline.map((frame,index)=>{
      const card=document.createElement("button"),shot=document.createElement("img"),caption=document.createElement("span");
      const letter=String.fromCharCode(65+index);
      card.type="button";card.className="mp-timeline-card";shot.alt="";caption.textContent=letter;
      card.append(shot,caption);
      card.addEventListener("click",()=>{
        const position=timelineItems.findIndex(item=>item.card===card);
        if(timelineSelection<0)timelineSelection=position;
        else{
          [timelineItems[timelineSelection],timelineItems[position]]=[timelineItems[position],timelineItems[timelineSelection]];
          timelineSelection=-1;
        }
        paintTimeline();card.focus();
      });
      return {frame,card,shot,letter};
    });
    paintTimeline();
    const items=timelineItems;
    Promise.all(items.map(async item=>{item.shot.src=await imageCache.load(item.frame);})).then(()=>{
      if(timelineItems!==items||lastRound!==round.token)return;
      imageReady=true;updateClock();
    }).catch(()=>{
      if(timelineItems!==items||lastRound!==round.token)return;
      instructions.textContent="A screenshot failed to load. ";
      const retry=document.createElement("button");retry.type="button";retry.className="mp-button secondary";
      retry.textContent="Retry";retry.addEventListener("click",()=>showTimeline(round));instructions.append(retry);
    });
  }
  function renderClockPlayers(room){
    clockLabels=[];clockValues=[];
    const board=$("mp-duel-clocks");
    board.replaceChildren();
    for(const id of room.clock?.order||[]){
      const row=document.createElement("div"),name=document.createElement("span"),time=document.createElement("strong");
      name.textContent=room.players.find(p=>p.id===id)?.name+(id===state.me.id?" (you)":"");
      row.append(name,time);board.append(row);
      clockLabels.push(row);clockValues.push(time);
    }
  }
  function updateDuelClock(room,t){
    const game=room.clock;
    if(room.phase!=="playing"||!game)return;
    const turn=game.turn%2,player=game.order[turn],yourTurn=player===state.me.id;
    const countdown=t<room.startsAt,started=game.startedAt!==null,lock=state.me.cooldownUntil>t;
    clockValues.forEach((value,i)=>{
      const time=i===turn&&started?game.deadline-t:game.remaining[i];
      value.textContent=(Math.max(0,Math.ceil(time/100)/10)).toFixed(1)+"s";
      clockLabels[i].classList.toggle("mp-clock-active",!countdown&&i===turn);
    });
    const round=yourTurn?(state.round||state.pendingRound):state.spectatorRound;
    const shown=!countdown&&started?round:null;
    const playerName=room.players.find(p=>p.id===player)?.name;
    clock.textContent=countdown?"Starting in "+Math.ceil((room.startsAt-t)/1000):yourTurn?"Your turn":playerName+" is guessing";
    showFrame(shown);
    guessForm.hidden=!yourTurn||!shown;
    if(!shown){
      imageStatus.textContent=countdown?clock.textContent:yourTurn?"Loading screenshot…":playerName+" is guessing…";
    }
    const ready=!!shown&&yourTurn&&imageReady&&!busy&&!lock&&t<game.deadline;
    const wasDisabled=input.disabled;
    input.disabled=submit.disabled=!ready;
    input.readOnly=false;
    for(const choice of choices.children)choice.disabled=!ready;
    if(ready&&wasDisabled&&!round.choices)input.focus({preventScroll:true});
    const attempt=game.lastGuess;
    const spectating=$("mp-clock-guess");
    const guessText=attempt&&attempt.player!==state.me.id&&t-attempt.at<3000
      ?(attempt.correct?"Correct: ":"Wrong guess: ")+label(attempt.episode):"";
    if(spectating.textContent!==guessText)spectating.textContent=guessText;
    spectating.hidden=!guessText;
    if(lock)answerStatus.textContent=(answerMessage?answerMessage+" · ":"")+Math.ceil((state.me.cooldownUntil-t)/1000)+"s lock";
    else if(messageUntil&&t>messageUntil){answerStatus.textContent="";answerMessage="";messageUntil=0;}
    if(yourTurn&&round&&!countdown&&!started&&t<game.deadline&&!busy&&!document.hidden){
      if(imageCache.ready(round)&&Date.now()>=clockRetryAt){
        clockRetryAt=Date.now()+1000;
        mutate("clock-ready",{match:room.match,round:round.token});
      }
    }
    if(!document.hidden&&Date.now()-lastPoll>=400)poll();
  }
  function updateClock(){
    if(!active||!state||configuring&&!editing)return;
    const s=state.room,t=now(),playing=s.phase==="playing";
    if(s.mode==="memeBattle"){memeUI.tick();return;}
    if(isDrawing(s.mode)){drawingUI.tick();return;}
    if(s.mode==="onTheClock"){updateDuelClock(s,t);return;}
    const survival=s.mode==="survival",withinMatch=survival||t<s.endsAt;
    const roundTimed=s.mode==="speed"||survival;
    if(survival&&playing&&t>=s.nextAt)$("mp-survival-reveal").hidden=true;
    // The next opaque round descriptor was already delivered. Activate its
    // decoded image at the server's scheduled time without another round-trip.
    if(playing&&!state.round&&state.pendingRound&&t>=Math.max(s.startsAt,s.nextAt||0)&&withinMatch){
      state.round=state.pendingRound;state.pendingRound=null;showFrame(state.round);
    }
    const countdown=playing&&t<s.startsAt;
    const lock=state.me.cooldownUntil>t;
    const roundOpen=playing&&!countdown&&withinMatch&&!!state.round&&!lock&&
      (!roundTimed||t<s.roundEndsAt)&&(!survival||(!state.me.submitted&&!state.me.eliminated));
    const answerRound=state.round||state.pendingRound;
    const textAnswer=!answerRound?.choices&&!answerRound?.timeline;
    const ready=!busy&&roundOpen&&imageReady;
    // Keep focus while the countdown or image load is still blocking answers.
    const preparing=!busy&&textAnswer&&(countdown||(roundOpen&&!imageReady&&!imageFailed));
    const wasReadOnly=input.readOnly;
    const wasLocked=input.disabled||wasReadOnly;
    input.disabled=!ready&&!preparing;
    if(wasReadOnly!==preparing)input.readOnly=preparing;
    submit.disabled=skip.disabled=!ready;
    for(const choice of choices.children)choice.disabled=submit.disabled;
    previousFrame.disabled=frameIndex===0;
    nextFrame.disabled=frameIndex>=(state.round?.images?.length||1)-1;
    const stage=state.round?.stage;
    revealMore.disabled=submit.disabled||!stage||stage>=5;
    $("mp-reveal-stage").textContent=stage?"Reveal "+stage+" / 5"+(survival?"":" · "+(6-stage)+" points"):"";
    if(wasLocked&&ready&&textAnswer){
      // Some browsers keep a field non-editable until it is refocused
      // after removing readonly from an already focused input.
      if(wasReadOnly&&document.activeElement===input)input.blur();
      input.focus({preventScroll:true});
    }
    if(countdown){clock.textContent="Starting in "+Math.ceil((s.startsAt-t)/1000);imageStatus.textContent=clock.textContent;}
    else if(playing){
      const deadline=s.mode==="timeAttack"?s.endsAt:state.round?s.roundEndsAt:s.nextAt;
      clock.textContent=s.mode==="timeAttack"?Math.max(0,Math.ceil((deadline-t)/1000))+"s"
        :state.round?"Round "+state.round.number+(s.mode==="speed"&&s.settings?.winCondition==="rounds"?" / "+s.settings.rounds:"")+" · "+Math.max(0,Math.ceil((deadline-t)/1000))+"s":"Next round…";
      if(!state.round)imageStatus.textContent=s.players.find(player=>player.id===state.me.id)?.forfeited
        ?"You forfeited. Waiting for the match result…"
        :state.me.done?"All screenshots completed. Waiting for the others…":"Next round…";
      else if(lock)answerStatus.textContent=(answerMessage?answerMessage+" · ":"")+Math.ceil((state.me.cooldownUntil-t)/1000)+"s lock";
      else if(imageFailed)imageStatus.textContent="Screenshot failed to load. Click to retry.";
      if(survival){
        const status=state.me.eliminated?"Eliminated · spectating":state.me.submitted?"Guess submitted · waiting for the reveal":t<messageUntil?answerMessage:"";
        if(answerStatus.textContent!==status)answerStatus.textContent=status;
      }
      if(!document.hidden){
        if(s.mode==="speed"&&Date.now()-lastPoll>=300)poll();
        if((!withinMatch||(!state.round&&!state.me.done&&t>=s.nextAt)||
            (roundTimed&&state.round&&t>=s.roundEndsAt))&&Date.now()-lastPoll>400)poll();
      }
    }else clock.textContent=s.phase==="waiting"?"2–8 players":"Game over";
    if(!survival&&!lock&&messageUntil&&t>messageUntil){answerStatus.textContent="";answerMessage="";messageUntil=0;}
  }
  function pollOnInterval(){
    const interval=document.hidden?15000:state?.room.phase==="waiting"?2000:1000;
    if(Date.now()-lastPoll>=interval)poll();
  }
  async function poll(){
    if(!active||!code||!token||busy||pollBusy||configuring&&!editing||Date.now()<nextPollAllowed)return;
    const generation=version,currentCode=code;
    pollBusy=true;lastPoll=Date.now();
    try{
      const response=await request("state");
      if(generation===version&&code===currentCode)apply(response);
    }catch(error){
      if(generation===version){
        if([403,404,410].includes(error.status))clearRoom();
        if(error.retryAfter)nextPollAllowed=Date.now()+error.retryAfter*1000;
        else if(error.status>=500)nextPollAllowed=Date.now()+5000;
        report(error.message,true);
      }
    }finally{pollBusy=false;}
  }
  async function mutate(action,details={}){
    if(busy)return;
    const generation=++version;busy=true;memeUI.render(state,busy);drawingUI.render(state,busy);updateClock();start.disabled=true;reset.disabled=true;
    $("mp-create").disabled=true;$("mp-join").disabled=true;$("mp-confirm-create").disabled=true;$("mp-setup-back").disabled=true;
    let errorMessage="";
    try{
      const response=await request(action,details);
      if(generation===version){
        if(action==="settings")editing=configuring=false;
        if(action==="settings")lobbyPassword.value="";
        if(action==="create"&&code&&token)request("leave",{code,token}).catch(()=>{});
        apply(response);
      }
    }
    catch(error){errorMessage=error.name==="AbortError"?"Connection timed out. Reconnecting…":error.message;}
    finally{
      busy=false;$("mp-create").disabled=false;$("mp-join").disabled=false;$("mp-confirm-create").disabled=false;$("mp-setup-back").disabled=false;
      if(state){render();if(active&&!gamePanel.hidden&&!input.disabled&&!input.readOnly&&!searchBox.hidden)input.focus({preventScroll:true});}
      if(errorMessage&&generation===version)report(errorMessage,true);
    }
  }
  function clearRoom(){
    configuring=false;editing=false;
    lastPoll=0;nextPollAllowed=0;
    ++version;state=null;code="";token="";lastRound="";lastReveal="";
    memeUI.clear();drawingUI.clear();imageCache.clear();image.removeAttribute("src");imageReady=false;setRoute("");render();
  }
  function activate(show,invitation=""){
    active=show;clearInterval(timer);clearInterval(clockTimer);
    if(!show){++version;window.COMMUNITY_SELECTS?.close(createMode);window.COMMUNITY_SELECTS?.close(mode);return;}
    if(invitation&&invitation!==code){
      configuring=false;
      imageCache.clear();memeUI.clear();drawingUI.clear();
      ++version;state=null;code=invitation;token="";joinCode.value=code;
      lastPoll=0;nextPollAllowed=0;
      try{token=localStorage.getItem(credentialKey(code))||"";}catch(_){}
      lastRound="";render();
    }
    if(!code&&routeCode())return activate(true,routeCode());
    if(code&&token)poll();
    else if(code)report("Join lobby "+code+".");
    timer=setInterval(pollOnInterval,1000);clockTimer=setInterval(updateClock,100);
    render();
  }
  function updateHandicapDraft(){
    const players=editing&&canEditLobby()?state.room.players.filter(p=>p.online&&!p.left):[];
    if(players.length!==handicapPlayers.length||players.some((p,i)=>p.id!==handicapPlayers[i].id)){
      handicapPlayers=players;
      const saved=state?.room.settings.handicap;
      handicapEnabled.checked=players.length===2&&!!saved;
      handicapInputs.forEach((select,i)=>{
        const player=players[i];
        $("mp-handicap-name-"+(i+1)).textContent=player?.name||"Player "+(i+1);
        select.value=saved?.find(entry=>entry.playerId===player?.id)?.preset??"normal";
      });
    }
    const episodeGuessing=isGuessGame(createMode.value)&&!advanced.hidden&&(createMode.value==="onTheClock"||!gameType.value);
    handicapSetting.hidden=!(editing&&episodeGuessing&&players.length===2);
    handicapEnabled.disabled=handicapSetting.hidden;
    const enabled=!handicapEnabled.disabled&&handicapEnabled.checked;
    $("mp-handicap-players").hidden=!enabled;
    for(const select of handicapInputs)select.disabled=!enabled;
    for(const key of ["four","numbers"])featureInput(key).disabled=!episodeGuessing||enabled;
    window.COMMUNITY_SELECTS?.sync(...handicapInputs);
  }
  function updateDraftSettings(){
    const selectedMode=createMode.value;
    const speed=selectedMode==="speed",timed=selectedMode==="timeAttack",meme=selectedMode==="memeBattle";
    const drawing=isDrawing(selectedMode),copy=selectedMode==="copyFrame",telephone=selectedMode==="telephone";
    const survival=selectedMode==="survival",duel=selectedMode==="onTheClock";
    const isChallenge=!!challengeOpponent||editing&&!!state?.room.challenge;
    createMode.disabled=visibility.disabled=isChallenge;
    $("mp-challenge-signin").hidden=!challengeOpponent||!!name.readOnly;
    $("mp-ranked-setting").hidden=!speed;
    ranked.disabled=!speed||!(editing?state?.me.account:name.readOnly);
    const rated=!ranked.disabled&&ranked.checked;
    rankedRules.textContent=ranked.disabled?"A verified account is required for Ranked Speed."
      :rated?"10 rounds · 25 seconds each · 3-second wrong guess lock · public results":"Play with custom rules and guests.";
    $("mp-clock-settings").hidden=!duel;
    for(const [id] of Object.values(clockSettings))$(id).disabled=!duel;
    $("mp-clock-watch").disabled||=$("mp-clock-same-frame").checked;
    $("mp-lock-setting").hidden=$("mp-wrong-guess-lock").disabled=!(speed&&!rated||duel);
    $("mp-survival-settings").hidden=!survival;
    $("mp-survival-lives").disabled=$("mp-survival-time").disabled=!survival;
    $("mp-speed-settings").hidden=!speed||rated;$("mp-time-settings").hidden=!timed;$("mp-meme-settings").hidden=!meme;
    winCondition.disabled=goalLimit.disabled=!speed||rated;duration.disabled=!timed;
    for(const id of ["mp-meme-rounds","mp-caption-time","mp-meme-frames","mp-meme-shared","mp-meme-reroll-enabled"])$(id).disabled=!meme;
    const reroll=meme&&$("mp-meme-reroll-enabled").checked;
    $("mp-meme-reroll-setting").hidden=$("mp-meme-reroll-limit").disabled=!reroll;
    $("mp-drawing-settings").hidden=!drawing;
    $("mp-drawing-rounds").disabled=$("mp-drawing-time").disabled=!drawing;
    $("mp-decreasing-option").hidden=$("mp-decreasing-time").disabled=!copy;
    $("mp-drawing-rounds-label").textContent=telephone?"Number of turns":"Drawing rounds";
    $("mp-drawing-time-label").textContent=telephone?"Time per turn (seconds)":"Drawing time (seconds)";
    $("mp-goal-title").textContent=winCondition.value==="rounds"?"Number of rounds":"Points to win";
    advanced.hidden=!isGuessGame(selectedMode)||rated;
    const format=duel?"":gameType.value,enabled=!advanced.hidden;
    gameType.disabled=!enabled||duel;
    $("mp-game-type").parentElement?.toggleAttribute("hidden",duel);
    for(const key of unsupportedClockFeatures)featureInput(key).parentElement?.toggleAttribute("hidden",duel);
    for(const season of seasons)$("mp-season-"+season).disabled=!enabled;
    for(const key of features){
      featureInput(key).disabled=!enabled||duel&&unsupportedClockFeatures.includes(key)||!!format&&(key!=="noEndTags"||["endTagPairs","episodeGroups"].includes(format));
    }
    if(!format){
      featureInput("endTags").disabled||=featureInput("noEndTags").checked;
      featureInput("noEndTags").disabled||=featureInput("endTags").checked;
    }
    const hideSolved=enabled&&!duel&&!format&&featureInput("once").checked;
    $("mp-hide-solved").hidden=!hideSolved;
    featureInput("hideSolved").disabled=!hideSolved;
    updateHandicapDraft();
    window.COMMUNITY_SELECTS?.sync(createMode,visibility,winCondition,gameType,$("mp-meme-frames"));
  }
  function loadGuessSettings(config){
    advanced.open=false;gameType.value=config?.format||"";
    for(const season of seasons)$("mp-season-"+season).checked=!config||config.seasons.includes(season);
    for(const key of features)featureInput(key).checked=config?.features?.[key]===true;
  }
  function loadClockSettings(settings={}){
    $("mp-wrong-guess-lock").value=settings.wrongGuessLock??3;
    for(const [key,[id,initial]] of Object.entries(clockSettings)){
      if(typeof initial==="boolean")$(id).checked=settings[key]??initial;
      else $(id).value=settings[key]??initial;
    }
  }
  function savedCustomGame(){
    try{
      const config=JSON.parse(localStorage.getItem("community-guesser-custom-v1")||"null");
      if(Array.isArray(config?.seasons)&&config.seasons.some(season=>seasons.includes(season)))return config;
    }catch(_){}
    return null;
  }
  function beginCreate(preferredMode,layout,opponent=null){
    if(busy)return;configuring=true;editing=false;visibility.value="private";lobbyPassword.value="";
    challengeOpponent=opponent;
    $("mp-setup-title").textContent=opponent?"Challenge "+opponent.nickname+" to Speed":"Lobby settings";
    if(preferredMode)createMode.value=preferredMode;
    if(layout)$("mp-meme-frames").value=String(layout);
    loadGuessSettings();loadClockSettings();
    ranked.checked=true;
    useCustom.hidden=!savedCustomGame();
    removePassword.checked=false;$("mp-password-label").textContent="Lobby password (optional)";
    winCondition.value="rounds";goalLimit.value="10";
    $("mp-meme-reroll-enabled").checked=false;$("mp-meme-reroll-limit").value="3";
    $("mp-survival-lives").value="3";$("mp-survival-time").value="15";report("");updateDraftSettings();render();name.focus();
  }
  $("mp-create").addEventListener("click",()=>beginCreate());
  document.addEventListener("community:create-meme-lobby",event=>beginCreate("memeBattle",event.detail.layout));
  document.addEventListener("community:create-speed-challenge",event=>beginCreate("speed",null,event.detail));
  $("mp-edit-settings").addEventListener("click",()=>{
    if(busy||!canEditLobby())return;
    const s=state.room.settings; editing=configuring=true;createMode.value=state.room.mode;
    challengeOpponent=null;
    $("mp-setup-title").textContent="Lobby settings";
    ranked.checked=s.ranked===true;
    visibility.value=state.room.visibility;
    lobbyPassword.value="";removePassword.checked=false;
    $("mp-password-label").textContent=state.room.locked?"New lobby password (blank keeps current)":"Lobby password (optional)";
    winCondition.value=s.winCondition;goalLimit.value=s.winCondition==="rounds"?s.rounds:s.targetScore;duration.value=s.duration;
    $("mp-survival-lives").value=s.survivalLives;$("mp-survival-time").value=s.survivalTime;
    $("mp-meme-reroll-enabled").checked=s.memeReroll;$("mp-meme-reroll-limit").value=s.memeRerollLimit;
    $("mp-meme-rounds").value=s.memeRounds;$("mp-caption-time").value=s.captionTime;$("mp-meme-frames").value=s.memeFrames;$("mp-meme-shared").checked=s.sameMemeFrames;
    $("mp-drawing-rounds").value=s.drawingRounds;$("mp-drawing-time").value=s.drawingTime;$("mp-decreasing-time").checked=s.decreasingTime;
    loadGuessSettings(s.guess);loadClockSettings(s);
    useCustom.hidden=!savedCustomGame();
    updateDraftSettings();render();
  });
  $("mp-setup-back").addEventListener("click",()=>{
    configuring=false;editing=false;challengeOpponent=null;report("");render();
  });
  ranked.addEventListener("change",updateDraftSettings);
  handicapEnabled.addEventListener("change",updateDraftSettings);
  $("mp-clock-same-frame").addEventListener("change",updateDraftSettings);
  createMode.addEventListener("change",updateDraftSettings);
  gameType.addEventListener("change",updateDraftSettings);
  useCustom.addEventListener("click",()=>{
    const config=savedCustomGame();
    if(!config)return;
    loadGuessSettings(config);advanced.open=true;updateDraftSettings();
  });
  for(const key of ["endTags","noEndTags","once"])featureInput(key).addEventListener("change",updateDraftSettings);
  $("mp-meme-reroll-enabled").addEventListener("change",updateDraftSettings);
  winCondition.addEventListener("change",updateDraftSettings);
  createSettings.addEventListener("submit",event=>{
    event.preventDefault();if(busy)return;
    if(editing&&!canEditLobby())return;
    const limit=Number(goalLimit.value);
    const speed=createMode.value==="speed",duel=createMode.value==="onTheClock";
    const rated=speed&&!ranked.disabled&&ranked.checked;
    if(challengeOpponent&&!name.readOnly){report("Sign in with a verified account to challenge this player.",true);return;}
    const action=editing?"settings":"create";
    const password=removePassword.checked?"":lobbyPassword.value||undefined;
    const handicap=handicapEnabled.checked&&!handicapEnabled.disabled?handicapPlayers.map((player,i)=>({
      playerId:player.id,preset:handicapInputs[i].value
    })):null;
    const guess=isGuessGame(createMode.value)&&!rated?{
      seasons:seasons.filter(season=>$("mp-season-"+season).checked),format:duel?"":gameType.value,
      features:Object.fromEntries(features.map(key=>[key,(!featureInput(key).disabled||handicap&&["four","numbers"].includes(key))&&featureInput(key).checked]))
    }:null;
    if(guess&&!guess.seasons.length){advanced.open=true;report("Choose at least one season.",true);$("mp-season-1").focus();return;}
    mutate(action,{name:name.value,mode:createMode.value,visibility:visibility.value||"private",password,
      ...(challengeOpponent?{opponentProfileId:challengeOpponent.profileId}:{}),
      settings:{...(speed?{ranked:rated}:{}),winCondition:speed?winCondition.value:"rounds",
      targetScore:speed&&winCondition.value==="points"?limit:10,rounds:speed&&winCondition.value==="rounds"?limit:10,
      duration:createMode.value==="timeAttack"?Number(duration.value):90,
      ...(speed||duel?{wrongGuessLock:Number($("mp-wrong-guess-lock").value)}:{}),
      ...(duel?Object.fromEntries(Object.entries(clockSettings).map(([key,[id,initial]])=>[key,
        typeof initial==="boolean"?!!$(id).checked&&!$(id).disabled:Number($(id).value)])):{}),
      ...(guess?{guess}:{}),...(handicap?{handicap}:{}),
      ...(createMode.value==="survival"?{survivalLives:Number($("mp-survival-lives").value),survivalTime:Number($("mp-survival-time").value)}:{}),
      ...(createMode.value==="memeBattle"?{memeRounds:Number($("mp-meme-rounds").value),captionTime:Number($("mp-caption-time").value),memeFrames:Number($("mp-meme-frames").value),sameMemeFrames:!!$("mp-meme-shared").checked,
        memeReroll:!!$("mp-meme-reroll-enabled").checked,memeRerollLimit:$("mp-meme-reroll-limit").disabled?3:Number($("mp-meme-reroll-limit").value)}:{}),
      ...(isDrawing(createMode.value)?{drawingRounds:Number($("mp-drawing-rounds").value),drawingTime:Number($("mp-drawing-time").value),
        decreasingTime:createMode.value==="copyFrame"&&!!$("mp-decreasing-time").checked}:{})}});
  });
  $("mp-join-form").addEventListener("submit",event=>{
    event.preventDefault();if(busy)return;
    const target=joinCode.value.trim().toUpperCase();
    let saved="";try{saved=localStorage.getItem(credentialKey(target))||"";}catch(_){}
    mutate("join",{name:joinName.value,code:target,token:saved,password:joinPassword.value});
  });
  browse.addEventListener("click",async()=>{
    browse.disabled=true;publicPanel.hidden=false;publicList.replaceChildren();
    publicStatus.textContent="Loading public lobbies…";
    try{
      const {data}=await request("list");
      publicStatus.textContent=data.rooms.length?"":"No public lobbies are open.";
      for(const room of data.rooms){
        const row=document.createElement("li"),button=document.createElement("button");
        button.type="button";button.className="mp-button secondary";
        button.textContent=(room.ranked?"Ranked Speed":title(room.mode))+" · "+room.players+"/"+(room.mode==="onTheClock"?2:8)+" · "+room.code+(room.locked?" · 🔒 Password required":"");
        button.addEventListener("click",()=>{
          if(joinCode.value!==room.code)joinPassword.value="";
          joinCode.value=room.code;
          if(room.locked)joinPassword.focus();
          else $("mp-join").focus();
        });
        row.append(button);publicList.append(row);
      }
    }catch(error){publicStatus.textContent=error.message;}
    finally{browse.disabled=false;}
  });
  mode.addEventListener("change",()=>{
    if(canEditLobby()&&!editing)mutate("mode",{mode:mode.value});
  });
  start.addEventListener("click",()=>mutate("start"));
  reset.addEventListener("click",()=>mutate("reset"));
  leave.addEventListener("click",async()=>{
    if(busy)return;
    busy=true;try{await request("leave");clearRoom();report("You left the lobby.");}
    catch(error){report(error.message,true);}finally{busy=false;render();}
  });
  $("mp-invite").addEventListener("click",async()=>{
    try{await navigator.clipboard.writeText(window.location.origin+window.location.pathname+"#/multiplayer/"+code);report("Invite link copied.");}
    catch(_){report("Share this lobby code: "+code);}
  });
  function submitRound(guess){
    const round=state?.round||(state?.room.mode==="onTheClock"?state.pendingRound:null);
    if(submit.disabled||busy||!round)return;
    mutate("guess",{guess,match:state.room.match,round:round.token});
  }
  guessForm.addEventListener("submit",event=>{
    event.preventDefault();if(submit.disabled||!state?.round)return;
    if(state.round.timeline){submitRound(timelineItems.map(item=>item.frame.token));return;}
    if(state.round.choices)return;
    const found=selected||((visible=matches(input.value,true)).length===1?visible[0]:null);
    if(!found){feedback("Choose an episode from the list.",true);showSuggestions();return;}
    clearSuggestions();
    submitRound(found.id);
  });
  for(const [button,direction] of [[previousFrame,-1],[nextFrame,1]])button.addEventListener("click",()=>{
    const round=state?.round,index=frameIndex+direction;
    if(round?.images?.[index]){frameIndex=index;loadFrame(round);}
  });
  revealMore.addEventListener("click",()=>{
    const round=state?.round;
    if(!revealMore.disabled&&round?.stage)mutate("reveal",{stage:round.stage,match:state.room.match,round:round.token});
  });
  skip.addEventListener("click",()=>{
    if(skip.disabled||!state?.round)return;
    mutate("skip",{match:state.room.match,round:state.round.token});
  });
  input.addEventListener("input",showSuggestions);
  input.addEventListener("click",()=>fitGameView(true));
  window.visualViewport?.addEventListener("resize",()=>{
    if(document.activeElement===input&&!input.disabled)fitGameView();
  });
  input.addEventListener("keydown",event=>{
    if(input.disabled||input.readOnly)return;
    if(event.key==="Escape"){clearSuggestions();return;}
    if(event.key==="ArrowDown"||event.key==="ArrowUp"){
      event.preventDefault();if(suggestions.hidden)showSuggestions();highlight(highlighted+(event.key==="ArrowDown"?1:-1));
    }else if(event.key==="Enter"&&!suggestions.hidden&&highlighted>=0){event.preventDefault();choose(visible[highlighted]);}
  });
  document.addEventListener("pointerdown",event=>{if(!event.target.closest(".mp-search"))clearSuggestions();});
  image.addEventListener("error",()=>{if(!image.getAttribute("src"))return;imageReady=false;imageFailed=true;imageStatus.hidden=false;imageStatus.textContent="Screenshot failed to load. Click to retry.";});
  imageStatus.addEventListener("click",()=>{
    const round=state?.round;
    if(imageFailed&&round){imageCache.forget(round.images?.[frameIndex]||round);loadFrame(round);}
  });
  document.addEventListener("community:multiplayer-view",event=>activate(event.detail.active,event.detail.code));
  document.addEventListener("visibilitychange",()=>{if(active&&!document.hidden)poll();});
  document.addEventListener("community:account-profile",event=>{
    const nickname=event.detail.nickname;
    name.readOnly=joinName.readOnly=Boolean(nickname);
    let guestName="";
    try{guestName=localStorage.getItem("community-guesser-mp-name")||"";}catch(_){}
    name.value=joinName.value=nickname||guestName;
    updateDraftSettings();
  });
  try{name.value=joinName.value=localStorage.getItem("community-guesser-mp-name")||"";}catch(_){}
  loadGuessSettings();
  updateDraftSettings();
  activate(!view.hidden,routeCode());
})();

