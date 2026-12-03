(() => {
  "use strict";
  const $=id=>document.getElementById(id);
  const view=$("multiplayer-view");
  if(!view)return;
  const imageCache=window.COMMUNITY_MP_PRELOAD();
  const episodes=window.COMMUNITY_EPISODES||[],byId=Object.fromEntries(episodes.map(ep=>[ep.id,ep]));
  const entrance=$("mp-entrance"),roomPanel=$("mp-room"),gamePanel=$("mp-game");
  const name=$("mp-name"),joinName=$("mp-join-name"),joinCode=$("mp-join-code"),mode=$("mp-mode");
  const createSettings=$("mp-create-form"),createMode=$("mp-create-mode");
  const visibility=$("mp-visibility"),lobbyPassword=$("mp-create-password"),joinPassword=$("mp-join-password");
  const removePassword=$("mp-remove-password"),browse=$("mp-browse");
  const publicPanel=$("mp-public-lobbies"),publicStatus=$("mp-public-status"),publicList=$("mp-public-list");
  const winCondition=$("mp-win-condition"),goalLimit=$("mp-goal-limit"),duration=$("mp-duration");
  const status=$("mp-status"),members=$("mp-players"),clock=$("mp-clock");
  const start=$("mp-start"),reset=$("mp-reset"),leave=$("mp-leave");
  const input=$("mp-guess"),submit=$("mp-guess-submit"),skip=$("mp-skip");
  const suggestions=$("mp-suggestions"),image=$("mp-image"),imageStatus=$("mp-image-status");
  const answerStatus=$("mp-answer-status"),result=$("mp-result"),rules=$("mp-rules");
  const title=mode=>({speed:"Speed",timeAttack:"Time Attack",survival:"Survival Battle",memeBattle:"Meme Battle",
    copyFrame:"Copy the Frame",telephone:"Telephone",drawGuess:"Draw & Guess"})[mode];
  const isDrawing=mode=>["copyFrame","telephone","drawGuess"].includes(mode);
  const drawWithoutScore=mode=>mode==="copyFrame"||mode==="telephone";
  let active=false,code="",token="",state=null,offset=0,busy=false,pollBusy=false;
  let configuring=false, editing=false, historyMatch=null, historyCount=0;
  let timer=null,clockTimer=null,version=0,selected=null,highlighted=-1,visible=[];
  let imageReady=false,imageFailed=false,lastRound="",lastReveal="",messageUntil=0,lastPoll=0,answerMessage="";
  let nextPollAllowed=0;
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
  const now=()=>Date.now()+offset;
  const routeCode=()=>window.location.hash.match(/^#\/multiplayer\/([A-HJ-NP-Z2-9]{6})$/i)?.[1].toUpperCase()||"";
  function setRoute(room){
    const url=window.location.pathname+window.location.search+"#/multiplayer"+(room?"/"+room:"");
    window.history.replaceState(null,"",url);
  }
  function remember(){
    const nickname=state.room.players.find(p=>p.id===state.me.id)?.name||name.value.trim();
    name.value=nickname;joinName.value=nickname;
    try{localStorage.setItem(credentialKey(code),token);localStorage.setItem("community-guesser-mp-name",name.value.trim());}catch(_){}
  }
  function report(message,error=false){status.textContent=message;status.classList.toggle("mp-error",error);}
  function feedback(message,error=false){
    answerMessage=message;
    answerStatus.textContent=message;answerStatus.classList.toggle("mp-error",error);
    messageUntil=now()+3000;
  }
  function clearSuggestions(){suggestions.replaceChildren();suggestions.hidden=true;input.setAttribute("aria-expanded","false");input.removeAttribute("aria-activedescendant");highlighted=-1;}
  function matches(query){
    const q=query.trim().toLowerCase();
    if(!q)return [];
    const numeric=q.match(/^s?0*(\d+)\s*(?:e|x|\s)\s*0*(\d+)$/);
    if(numeric)return episodes.filter(ep=>Number(ep.id.slice(1,3))===Number(numeric[1])&&Number(ep.id.slice(4))===Number(numeric[2]));
    const season=q.match(/^s?0*(\d+)(?:e|x)?$/);
    if(season)return episodes.filter(ep=>Number(ep.id.slice(1,3))===Number(season[1]));
    const normalized=q.replace(/[^a-z0-9]+/g," ").trim();
    return episodes.filter(ep=>(ep.id+" "+ep.title).toLowerCase().replace(/[^a-z0-9]+/g," ").includes(normalized));
  }
  function choose(ep){selected=ep;input.value=label(ep.id);clearSuggestions();input.focus();}
  function showSuggestions(){
    selected=null;visible=matches(input.value);clearSuggestions();
    if(!visible.length)return;
    visible.forEach((ep,i)=>{
      const item=document.createElement("button");item.type="button";item.role="option";
      item.id="mp-option-"+i;item.textContent=label(ep.id);item.tabIndex=-1;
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
      imageCache.clear();memeUI.clear();drawingUI.clear();showFrame(null,true);
    }
    if(data.credentials){joinPassword.value="";lobbyPassword.value="";publicPanel.hidden=true;code=data.room.code;token=data.credentials.token;remember();setRoute(code);}
    if(!editing||data.room.phase!=="waiting"||data.room.host!==data.me.id) {configuring=false;editing=false;}
    imageCache.prepare([data.round||data.pendingRound,...(data.prefetch||[])].filter(Boolean));
    render();
    if(data.outcome){
      const {correct,answer,skipped}=data.outcome;
      feedback(correct?"Correct!":(skipped?"Skipped. ":"Wrong. ")+(answer?label(answer):""),!correct);
      if(!correct){selected=null;input.value="";}
      window.COMMUNITY_SOUNDS?.answer(correct);
    }else if(data.notice)feedback(data.notice);
  }
  function canEditLobby(){
    return state?.room.phase==="waiting"&&state.room.host===state.me.id;
  }
  function render(){
    const s=state?.room;
    $("mp-remove-password-label").hidden=!editing||!s?.locked;
    entrance.hidden=!!s||configuring;createSettings.hidden=(!editing&&!!s)||!configuring;roomPanel.hidden=!s;
    if(!s){gamePanel.hidden=true;memeUI.clear();drawingUI.clear();return;}
    const host=s.host===state.me.id,waiting=s.phase==="waiting",finished=s.phase==="finished";
    $("mp-code").textContent=s.code;
    $("mp-room-title").textContent=title(s.mode);
    const showLobbyControls=canEditLobby()&&!editing;
    $("mp-edit-settings").hidden=!showLobbyControls;
    $("mp-edit-settings").disabled=busy;
    $("mp-confirm-create").textContent=editing?"Save settings":"Enter lobby";
    start.hidden=editing;
    mode.value=s.mode;mode.disabled=!showLobbyControls||busy;
    $("mp-mode-setting").hidden=!showLobbyControls;
    const settings=s.settings||{winCondition:"rounds",targetScore:10,rounds:10,duration:90};
    const goal=settings.winCondition==="rounds"?settings.rounds+" round"+(settings.rounds===1?"":"s")+" · most points wins":"First to "+settings.targetScore+" point"+(settings.targetScore===1?"":"s");
    rules.textContent=s.mode==="speed"?goal+" · first correct answer wins the round · wrong answer locks you for 3 seconds."
      :s.mode==="survival"?settings.survivalLives+" starting lives · "+settings.survivalTime+" seconds per round · a wrong or missing guess costs one life."
      :s.mode==="memeBattle"?settings.memeRounds+" round"+(settings.memeRounds===1?"":"s")+" · "+settings.captionTime+" seconds to create · "+(settings.memeFrames===4?"four-frame comic":"single frame")+" · "+(settings.sameMemeFrames?"same starting frames":"different starting frames")+(settings.memeReroll?" · "+settings.memeRerollLimit+" rerolls per round":"")+"."
      :isDrawing(s.mode)?settings.drawingRounds+(s.mode==="telephone"?" turns":" drawing rounds")+" · "+settings.drawingTime+" seconds"+(s.mode==="copyFrame"&&settings.decreasingTime?" at the start":" per turn")+(s.mode==="drawGuess"?" · Guess the episode at the end.":".")
      :settings.duration+" seconds · same screenshots in the same order · wrong answers and skips lock you for 3 seconds.";
    const historyPanel=$("mp-speed-history"), historyList=$("mp-history-list"), history=s.speedHistory||[];
    historyPanel.hidden=s.mode!=="speed"||!history.length;
    if(historyMatch!==s.match||historyCount>history.length){
      historyMatch=s.match;historyCount=0;historyList.replaceChildren();historyPanel.open=false;
    }
    $("mp-history-count").textContent="("+history.length+")";
    for(;historyCount<history.length;historyCount++){
      const entry=history[historyCount],item=document.createElement("li"),answer=document.createElement("strong"),winner=document.createElement("span");
      answer.textContent=label(entry.episode);
      winner.textContent=entry.winnerName?entry.winnerName+" guessed correctly":"Nobody guessed correctly";
      const caption=document.createElement("div");caption.className="mp-history-caption";caption.append(answer,winner);
      if(entry.frame?.image){
        const shot=document.createElement("img");shot.className="mp-history-frame";shot.alt="Round "+entry.number+" · "+label(entry.episode);shot.loading="lazy";shot.decoding="async";shot.width=640;shot.height=360;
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
      detail.textContent=p.left?"Left":!p.online?"Disconnected":s.mode==="survival"&&p.lives===0?"Eliminated":p.id===s.host?"Host":p.done?"Finished":"";
      const score=document.createElement("strong");score.textContent=s.mode==="survival"?p.lives+(p.lives===1?" life":" lives"):String(p.score);
      row.append(identity,detail);if(!drawWithoutScore(s.mode))row.appendChild(score);members.appendChild(row);
    });
    start.hidden=!waiting||!host||editing;
    start.disabled=busy||s.players.filter(p=>p.online&&!p.left).length<2;
    reset.hidden=!finished||!host;reset.disabled=busy;
    leave.disabled=busy;
    gamePanel.hidden=s.mode==="memeBattle"||isDrawing(s.mode)||waiting||finished||s.phase==="closed";
    memeUI.render(state,busy);
    drawingUI.render(state,busy);
    result.hidden=!finished||drawWithoutScore(s.mode);
    if(finished){
      const winners=s.winners.map(id=>s.players.find(p=>p.id===id)?.name).filter(Boolean);
      result.textContent=winners.length===1?winners[0]+" wins!":"Draw"+(winners.length?": "+winners.join(", "):"");
      report(host?"Play again from the lobby.":"Waiting for the host to return to the lobby.");
    }else if(waiting)report(host?(start.disabled?"Waiting for another player…":"Ready when you are."):"Waiting for the host to start…");
    else report("");
    const survivalReveal=$("mp-survival-reveal");
    const showSurvivalReveal=s.mode==="survival"&&!!s.last&&(finished||now()<s.nextAt);
    survivalReveal.hidden=!showSurvivalReveal;
    const revealText=showSurvivalReveal?"Round "+s.last.number+": "+label(s.last.answer)+(s.last.tiebreak?" · Tiebreak: one life each.":""):"";
    if(survivalReveal.textContent!==revealText)survivalReveal.textContent=revealText;
    if(s.last&&s.last.until>now()){
      const reveal=s.match+":"+s.last.until;
      if(reveal!==lastReveal){
        lastReveal=reveal;
        const winner=s.players.find(p=>p.id===s.last.winner);
        feedback((winner?winner.name+" scored! ":"Time's up. ")+label(s.last.answer));
      }
    }
    showFrame(state.round);
    skip.hidden=s.mode!=="timeAttack";
    updateClock();
  }
  function showFrame(round,force=false){
    if(!force&&(round?.token||"")===lastRound)return;
    lastRound=round?.token||"";
    selected=null;input.value="";clearSuggestions();
    imageReady=false;imageFailed=false;image.hidden=true;imageStatus.hidden=false;
    image.removeAttribute("src");image.setAttribute("data-round",lastRound);
    if(!round)return;
    imageStatus.textContent="Loading screenshot…";
    const match=state.room.match;
    const display=url=>{
      if(lastRound!==round.token||state?.room.match!==match)return;
      image.src=url;image.hidden=false;imageStatus.hidden=true;imageReady=true;updateClock();
    };
    const cached=imageCache.ready(round);
    if(cached)display(cached);
    else imageCache.load(round).then(display).catch(()=>{
      if(lastRound!==round.token||state?.room.match!==match)return;
      imageFailed=true;imageStatus.textContent="Screenshot failed to load. Click to retry.";updateClock();
    });
  }
  function updateClock(){
    if(!active||!state)return;
    const s=state.room,t=now(),playing=s.phase==="playing";
    if(s.mode==="memeBattle"){memeUI.tick();return;}
    if(isDrawing(s.mode)){drawingUI.tick();return;}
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
    const ready=playing&&!countdown&&withinMatch&&!!state.round&&!lock&&imageReady&&
      (!roundTimed||t<s.roundEndsAt)&&(!survival||(!state.me.submitted&&!state.me.eliminated));
    const wasDisabled=input.disabled;
    input.disabled=busy||!ready;submit.disabled=busy||!ready;skip.disabled=busy||!ready;
    if(wasDisabled&&!input.disabled)input.focus();
    if(countdown){clock.textContent="Starting in "+Math.ceil((s.startsAt-t)/1000);imageStatus.textContent=clock.textContent;}
    else if(playing){
      const deadline=s.mode==="timeAttack"?s.endsAt:state.round?s.roundEndsAt:s.nextAt;
      clock.textContent=s.mode==="timeAttack"?Math.max(0,Math.ceil((deadline-t)/1000))+"s"
        :state.round?"Round "+state.round.number+(s.mode==="speed"&&s.settings?.winCondition==="rounds"?" / "+s.settings.rounds:"")+" · "+Math.max(0,Math.ceil((deadline-t)/1000))+"s":"Next round…";
      if(!state.round)imageStatus.textContent=state.me.done?"All screenshots completed. Waiting for the others…":"Next round…";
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
    if(!active||!code||!token||busy||pollBusy||Date.now()<nextPollAllowed)return;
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
        apply(response);
      }
    }
    catch(error){errorMessage=error.name==="AbortError"?"Connection timed out. Reconnecting…":error.message;}
    finally{
      busy=false;$("mp-create").disabled=false;$("mp-join").disabled=false;$("mp-confirm-create").disabled=false;$("mp-setup-back").disabled=false;
      if(state){render();if(active&&!gamePanel.hidden&&!input.disabled)input.focus();}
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
    if(!show){++version;return;}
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
  function updateDraftSettings(){
    const selectedMode=createMode.value;
    const speed=selectedMode==="speed",timed=selectedMode==="timeAttack",meme=selectedMode==="memeBattle";
    const drawing=isDrawing(selectedMode),copy=selectedMode==="copyFrame",telephone=selectedMode==="telephone";
    const survival=selectedMode==="survival";
    $("mp-survival-settings").hidden=!survival;
    $("mp-survival-lives").disabled=$("mp-survival-time").disabled=!survival;
    $("mp-speed-settings").hidden=!speed;$("mp-time-settings").hidden=!timed;$("mp-meme-settings").hidden=!meme;
    winCondition.disabled=!speed;goalLimit.disabled=!speed;duration.disabled=!timed;
    for(const id of ["mp-meme-rounds","mp-caption-time","mp-meme-frames","mp-meme-shared","mp-meme-reroll-enabled"])$(id).disabled=!meme;
    const reroll=meme&&$("mp-meme-reroll-enabled").checked;
    $("mp-meme-reroll-setting").hidden=$("mp-meme-reroll-limit").disabled=!reroll;
    $("mp-drawing-settings").hidden=!drawing;
    $("mp-drawing-rounds").disabled=$("mp-drawing-time").disabled=!drawing;
    $("mp-decreasing-option").hidden=$("mp-decreasing-time").disabled=!copy;
    $("mp-drawing-rounds-label").textContent=telephone?"Number of turns":"Drawing rounds";
    $("mp-drawing-time-label").textContent=telephone?"Time per turn (seconds)":"Drawing time (seconds)";
    $("mp-goal-title").textContent=winCondition.value==="rounds"?"Number of rounds":"Points to win";
  }
  $("mp-create").addEventListener("click",()=>{
    if(busy)return;configuring=true;visibility.value="private";lobbyPassword.value="";
    removePassword.checked=false;$("mp-password-label").textContent="Lobby password (optional)";
    winCondition.value="rounds";goalLimit.value="10";
    $("mp-meme-reroll-enabled").checked=false;$("mp-meme-reroll-limit").value="3";
    $("mp-survival-lives").value="3";$("mp-survival-time").value="15";report("");updateDraftSettings();render();name.focus();
  });
  $("mp-edit-settings").addEventListener("click",()=>{
    if(busy||!canEditLobby())return;
    const s=state.room.settings; editing=configuring=true;createMode.value=state.room.mode;
    visibility.value=state.room.visibility;
    lobbyPassword.value="";removePassword.checked=false;
    $("mp-password-label").textContent=state.room.locked?"New lobby password (blank keeps current)":"Lobby password (optional)";
    winCondition.value=s.winCondition;goalLimit.value=s.winCondition==="rounds"?s.rounds:s.targetScore;duration.value=s.duration;
    $("mp-survival-lives").value=s.survivalLives;$("mp-survival-time").value=s.survivalTime;
    $("mp-meme-reroll-enabled").checked=s.memeReroll;$("mp-meme-reroll-limit").value=s.memeRerollLimit;
    $("mp-meme-rounds").value=s.memeRounds;$("mp-caption-time").value=s.captionTime;$("mp-meme-frames").value=s.memeFrames;$("mp-meme-shared").checked=s.sameMemeFrames;
    $("mp-drawing-rounds").value=s.drawingRounds;$("mp-drawing-time").value=s.drawingTime;$("mp-decreasing-time").checked=s.decreasingTime;
    updateDraftSettings();render();
  });
  $("mp-setup-back").addEventListener("click",()=>{
    configuring=false;editing=false;report("");render();
  });
  createMode.addEventListener("change",updateDraftSettings);
  $("mp-meme-reroll-enabled").addEventListener("change",updateDraftSettings);
  winCondition.addEventListener("change",updateDraftSettings);
  createSettings.addEventListener("submit",event=>{
    event.preventDefault();if(busy)return;
    if(state&&(!editing||!canEditLobby()))return;
    const limit=Number(goalLimit.value);
    const speed=createMode.value==="speed";
    const action=editing?"settings":"create";
    const password=removePassword.checked?"":lobbyPassword.value||undefined;
    mutate(action,{name:name.value,mode:createMode.value,visibility:visibility.value||"private",password,settings:{winCondition:speed?winCondition.value:"rounds",
      targetScore:speed&&winCondition.value==="points"?limit:10,rounds:speed&&winCondition.value==="rounds"?limit:10,
      duration:createMode.value==="timeAttack"?Number(duration.value):90,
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
        button.textContent=title(room.mode)+" · "+room.players+"/8 · "+room.code+(room.locked?" · 🔒 Password required":"");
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
  $("mp-guess-form").addEventListener("submit",event=>{
    event.preventDefault();if(input.disabled||!state?.round)return;
    const found=selected||((visible=matches(input.value)).length===1?visible[0]:null);
    if(!found){feedback("Choose an episode from the list.",true);showSuggestions();return;}
    clearSuggestions();
    mutate("guess",{guess:found.id,match:state.room.match,round:state.round.token});
  });
  skip.addEventListener("click",()=>{
    if(skip.disabled||!state?.round)return;
    mutate("skip",{match:state.room.match,round:state.round.token});
  });
  input.addEventListener("input",showSuggestions);
  input.addEventListener("keydown",event=>{
    if(event.key==="Escape"){clearSuggestions();return;}
    if(event.key==="ArrowDown"||event.key==="ArrowUp"){
      event.preventDefault();if(suggestions.hidden)showSuggestions();highlight(highlighted+(event.key==="ArrowDown"?1:-1));
    }else if(event.key==="Enter"&&!suggestions.hidden&&highlighted>=0){event.preventDefault();choose(visible[highlighted]);}
  });
  document.addEventListener("pointerdown",event=>{if(!event.target.closest(".mp-search"))clearSuggestions();});
  image.addEventListener("error",()=>{if(!image.getAttribute("src"))return;imageReady=false;imageFailed=true;imageStatus.hidden=false;imageStatus.textContent="Screenshot failed to load. Click to retry.";});
  imageStatus.addEventListener("click",()=>{if(imageFailed&&state?.round){imageCache.forget(state.round);showFrame(state.round,true);}});
  document.addEventListener("community:multiplayer-view",event=>activate(event.detail.active,event.detail.code));
  document.addEventListener("visibilitychange",()=>{if(active&&!document.hidden)poll();});
  try{name.value=joinName.value=localStorage.getItem("community-guesser-mp-name")||"";}catch(_){}
  updateDraftSettings();
  activate(!view.hidden,routeCode());
})();

