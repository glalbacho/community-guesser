(() => {
  "use strict";

  window.COMMUNITY_DRAWING_UI = ({cache, episodes, matchEpisodes, now, send, isActive}) => {
    const $ = id => document.getElementById("mp-drawing-" + id);
    const panel = $("game"), form = $("form"), gallery = $("results");
    const sourceImage = $("source-image"), sourceText = $("source-text"), retry = $("retry");
    const description = $("description"), episode = $("episode"), canvas = $("canvas");
    const tools = $("tools"), submit = $("submit"), eraser = $("eraser");
    const titles = {draw: "Draw what you see", describe: "Describe the drawing", guess: "Guess the original episode"};
    const sourceNames = {frame: "Original screenshot", draw: "Previous drawing", describe: "Previous description"};
    const teamLabel = (id, players) => players.find(player => player.id === id)?.name || "Player";
    const episodeLabel = id => episodes.find(episode => episode.id === id)?.title || id;
    let data, task, editor, key = "", busy = false, saving = false, sending = false, restoring = false;
    let revision = 0, saved = 0, lastSave = 0, error = "", sourceFailed = false, submitPending = false;

    const suggestions=$("suggestions");
    let selectedEpisode=null, visibleEpisodes=[], highlighted=-1;
    const episodeText=ep=>ep.id+" "+ep.title;
    function closeSuggestions(){
      suggestions.replaceChildren();suggestions.hidden=true;highlighted=-1;
      episode.setAttribute("aria-expanded","false");episode.removeAttribute("aria-activedescendant");
    }
    function resolvedEpisode(){
      if(selectedEpisode)return selectedEpisode.id;
      const found=matchEpisodes(episode.value);
      return found.length===1?found[0].id:"";
    }
    function chooseEpisode(ep){
      selectedEpisode=ep;episode.value=episodeText(ep);closeSuggestions();change();tick();episode.focus();
    }
    function showSuggestions(){
      closeSuggestions();visibleEpisodes=matchEpisodes(episode.value);
      visibleEpisodes.forEach((ep,i)=>{
        const b=document.createElement("button");b.type="button";b.id="mp-drawing-option-"+i;b.role="option";b.tabIndex=-1;b.textContent=episodeText(ep);
        b.addEventListener("pointerdown",e=>e.preventDefault());b.addEventListener("click",()=>chooseEpisode(ep));suggestions.append(b);
      });
      suggestions.hidden=!visibleEpisodes.length;episode.setAttribute("aria-expanded",String(!suggestions.hidden));
    }
    episode.addEventListener("input",()=>{selectedEpisode=null;change();showSuggestions();tick();});
    episode.addEventListener("keydown",e=>{
      if(e.key==="Escape"){closeSuggestions();return;}
      if(e.key==="ArrowDown"||e.key==="ArrowUp"){
        e.preventDefault();if(suggestions.hidden)showSuggestions();if(!visibleEpisodes.length)return;
        highlighted=(highlighted<0?(e.key==="ArrowDown"?0:visibleEpisodes.length-1):highlighted+(e.key==="ArrowDown"?1:-1)+visibleEpisodes.length)%visibleEpisodes.length;
        Array.from(suggestions.children).forEach((b,i)=>{b.classList.toggle("active",i===highlighted);b.setAttribute("aria-selected",String(i===highlighted));});
        const item=suggestions.children[highlighted];episode.setAttribute("aria-activedescendant",item.id);item.scrollIntoView({block:"nearest"});
      }else if(e.key==="Enter"&&!suggestions.hidden&&highlighted>=0){e.preventDefault();chooseEpisode(visibleEpisodes[highlighted]);}
    });
    document.addEventListener("pointerdown",e=>{if(!e.target.closest("#mp-drawing-episode-label"))closeSuggestions();});


    const pipette=$("pipette"), color=$("color"), fill=$("fill"), pencil=$("pencil");
    const shapeButtons = Array.from(tools.querySelectorAll("[data-shape]"));
    let revealKey="", picking=false, activeTool="pencil";
    function selectTool(tool, shape = "", filled = false) {
      activeTool = tool;
      for (const [button, name] of [[pencil,"pencil"],[eraser,"eraser"],[fill,"fill"]]) {
        button.setAttribute("aria-pressed", String(tool === name));
      }
      for (const button of shapeButtons) {
        button.setAttribute("aria-pressed", String(tool === "shape" && button.dataset.shape === shape && (button.dataset.filled === "true") === filled));
      }
      editor?.setShape(tool === "shape" ? shape : "", filled);
      editor?.setEraser(tool === "eraser");
      editor?.setFill(tool === "fill");
      canvas.classList.toggle("mp-erasing", tool === "eraser");
      canvas.classList.toggle("mp-filling", tool === "fill");
      pickMode(false);
    }
    function pickMode(value){picking=value;pipette.setAttribute("aria-pressed",String(value));sourceImage.classList.toggle("mp-picking",value);}
    function selectColor(value){
      if(!/^#[0-9a-f]{6}$/i.test(value))return;
      color.value=value;color.style.borderColor=value;
      editor?.setColor(value);
      if(activeTool==="eraser")selectTool("pencil");
    }
    // Neutral/earth tones above; spectrum colors run red to violet below.
    for(const value of ["#000000","#263238","#808080","#ffffff","#795548","#f5c69c","#ec407a","#e53935","#ff9800","#fdd835","#43a047","#00acc1","#1e88e5","#673ab7"]){const b=document.createElement("button");b.type="button";b.className="mp-swatch";b.style.backgroundColor=value;b.title=value;b.setAttribute("aria-label",value);b.addEventListener("click",()=>selectColor(value));$("palette").append(b);}
    pipette.addEventListener("click",()=>pickMode(!picking));
    sourceImage.addEventListener("pointerdown",e=>{if(!picking||tools.disabled||!sourceImage.naturalWidth)return;e.preventDefault();const r=sourceImage.getBoundingClientRect(),w=sourceImage.naturalWidth,h=sourceImage.naturalHeight,scale=Math.min(r.width/w,r.height/h),x=Math.floor((e.clientX-r.left-(r.width-w*scale)/2)/scale),y=Math.floor((e.clientY-r.top-(r.height-h*scale)/2)/scale);if(x<0||y<0||x>=w||y>=h)return;try{const c=document.createElement("canvas");c.width=c.height=1;const ctx=c.getContext("2d");ctx.drawImage(sourceImage,x,y,1,1,0,0,1,1);const rgb=ctx.getImageData(0,0,1,1).data;selectColor("#"+Array.from(rgb.slice(0,3),v=>v.toString(16).padStart(2,"0")).join(""));pickMode(false);}catch(_){error="Could not sample this image.";}});
    function change() { revision++; error = ""; }
    function clear() {
      revealKey="";pickMode(false);
      key = ""; data = task = null;
      cache.clear();
      editor?.reset();
      editor?.setEnabled(false);
      form.hidden = panel.hidden = gallery.hidden = true;
      gallery.replaceChildren();closeSuggestions();selectedEpisode=null;
      sourceImage.removeAttribute("src");
      sourceImage.hidden = sourceText.hidden = retry.hidden = true;
    }

    async function showSource(source) {
      const current = key;
      sourceImage.hidden = sourceText.hidden = retry.hidden = true;
      sourceImage.removeAttribute("src");
      sourceFailed = false;
      $("source-label").textContent = sourceNames[source.kind];
      if (!source.image) {
        sourceText.hidden = false;
        sourceText.textContent = source.value || "The previous player did not submit anything.";
        return;
      }
      sourceText.hidden = false;
      sourceText.textContent = "Loading image…";
      try {
        const url = await cache.load(source.image);
        if (key !== current) return;
        sourceImage.src = url;
        sourceImage.alt = sourceNames[source.kind];
        sourceImage.hidden = false;
        sourceText.hidden = true;
      } catch (_) {
        if (key !== current) return;
        sourceFailed = true;
        sourceText.textContent = "Image could not load.";
        retry.hidden = false;
      }
    }

    async function restore(frame) {
      const current = key;
      restoring = true;
      try {
        const image = new Image();
        image.src = await cache.load(frame);
        await image.decode();
        if (current === key) editor.restore(image);
      } catch (_) {
        if (current === key) error = "The saved drawing could not load. You can still start a new drawing.";
      } finally {
        if (current === key) {
          cache.forget(frame);
          restoring = false;
          tick();
        }
      }
    }

    function startTask() {
      pickMode(false);
      form.hidden = false;
      retry.hidden = true;
      revision = saved = lastSave = 0;
      saving = sending = restoring = submitPending = false;
      error = "";
      $("editor").hidden = task.kind !== "draw";
      $("description-label").hidden = task.kind !== "describe";
      $("episode-label").hidden = task.kind !== "guess";
      description.value = task.kind === "describe" ? task.draft || "" : "";
      closeSuggestions();selectedEpisode=task.kind==="guess"?episodes.find(ep=>ep.id===task.draft)||null:null;
      episode.value=selectedEpisode?episodeText(selectedEpisode):"";
      if(task.kind==="guess")episode.focus();
      if (task.kind === "draw") {
        editor ??= window.COMMUNITY_DRAWING_EDITOR(canvas, {onChange: change});
        editor.reset();selectTool("pencil");selectColor(color.value);
        if (task.draft) restore(task.draft);
      }
      showSource(task.source);
    }

    function renderResults(chains, players) {
      gallery.classList.add("mp-telephone-chat");
      const host=data.room.host===data.me.id;
      chains.forEach((chain,i)=>{
        const revealed=data.drawing.reveals?.[i]??0;
        let chat=gallery.children[i];
        if(!chat){
          chat=document.createElement("div");chat.className="mp-chain-chat";
          const heading=document.createElement("h4"),list=document.createElement("ol"),button=document.createElement("button");
          button.type="button";button.className="mp-button mp-chain-reveal";
          chat.append(heading,list,button);gallery.append(chat);
          button.addEventListener("click",async()=>{
            if(button.disabled||data.room.host!==data.me.id)return;
            const current=key, count=data.drawing.reveals?.[i]??0;
            button.disabled=true;
            try{
              await send("drawing-reveal",{match:data.room.match,chain:i,revealed:count});
              if(key===current&&(data.drawing.reveals?.[i]??0)>count)list.lastElementChild?.scrollIntoView({block:"nearest",behavior:"smooth"});
            }
            catch(e){if(key===current){button.textContent=e.message;button.disabled=false;}}
          });
        }
        const [heading,list,button]=chat.children;
        heading.textContent=teamLabel(chain.history[0]?.author,players)+"’s chain";
        function add(label,image,text){
          const item=document.createElement("li"),figure=document.createElement("figure"),caption=document.createElement("figcaption");
          caption.textContent=label;figure.append(caption);
          if(image){
            const img=document.createElement("img"),retry=document.createElement("button");
            img.alt=label;retry.type="button";retry.className="mp-button secondary";retry.textContent="Retry image";retry.hidden=true;
            const current=key;
            async function load(){
              retry.hidden=true;
              try{const url=await cache.load(image);if(key===current)img.src=url;}
              catch(_){if(key===current)retry.hidden=false;}
            }
            retry.addEventListener("click",load);figure.append(img,retry);load();
          }else{
            const value=document.createElement("p");value.textContent=text||"No submission";figure.append(value);
          }
          item.append(figure);list.append(item);
        }
        if(!list.children.length)add("Original screenshot",chain.frame);
        for(let step=list.children.length-1;step<Math.min(revealed,chain.history.length);step++){
          const entry=chain.history[step],author=teamLabel(entry.author,players);
          if(entry.kind==="guess"){
            const answer=id=>id+(episodeLabel(id)!==id?" · "+episodeLabel(id):"");
            const guess=entry.value?answer(entry.value)+(entry.correct?" · Correct":" · Incorrect"):"No guess submitted";
            add(author+"’s guess",null,guess+(entry.correct?"":"\nCorrect episode: "+answer(chain.episode)));
          }
          else add((step+1)+". "+author+(entry.kind==="draw"?" drew":" described"),entry.image,entry.value);
        }
        const complete=revealed>=chain.history.length;
        button.textContent=complete?"Chain complete":host?"Reveal next contribution ("+(revealed+1)+"/"+chain.history.length+")":"Waiting for host to reveal ("+revealed+"/"+chain.history.length+")";
        button.disabled=complete||!host;
      });
    }

    function render(next, working) {
      if (!next?.drawing) {
        if (key) clear();
        return;
      }
      data = next;
      task = next.drawing.task;
      busy = working;
      panel.hidden = false;
      const current = next.room.match + ":" + (task?.step ?? "review");
      if (current !== key) {
        key = current;
        cache.clear();
        if (task) startTask();
        else {
          form.hidden = true;
          editor?.setEnabled(false);
          revealKey="";gallery.replaceChildren();
        }
      }
      if(!task){const rk=current+":"+JSON.stringify(next.drawing.reveals)+":"+next.room.host;if(rk!==revealKey){revealKey=rk;renderResults(next.drawing.results||[],next.room.players);}}
      gallery.hidden = !!task;
      $("phase").textContent = task ? (task.step + 1) + " · " + titles[task.kind] : "Drawing chains";
      tick();
    }

    async function save(final) {
      const current = key, step = task.step, match = data.room.match, rev = revision;
      const value = task.kind === "describe" ? description.value : resolvedEpisode();
      const drawing = task.kind === "draw";
      if(task.kind==="guess"&&!value)return;
      saving = true;
      sending = final;
      lastSave = now();
      error = "";
      try {
        const blob = drawing ? await editor.exportBlob() : null;
        if (current !== key) return;
        await send(final ? "drawing-submit" : "drawing-draft", {match, step, ...(drawing ? {} : {value})}, blob);
        if (current === key) saved = rev;
      } catch (failure) {
        if (key === current) error = failure.message || "Could not save. Retrying while time remains.";
      } finally {
        if (key === current) {
          saving = sending = false;
          const queued = submitPending;
          submitPending = false;
          if (queued && isActive() && !task.submitted && now() < task.deadline) save(true);
          else tick();
        }
      }
    }

    function tick() {
      if (!data || panel.hidden) return;
      const status = $("status");
      if (!task) {
        $("clock").textContent = "";
        status.textContent = "";
        return;
      }
      const left = task.deadline - now();
      const editable = isActive() && !task.submitted && left > 0 && !restoring && !sending && !submitPending;
      $("clock").textContent = task.submitted ? "" : Math.max(0, Math.ceil(left / 1000)) + "s";
      tools.disabled = description.disabled = episode.disabled = !editable;
      pipette.disabled=!editable||sourceImage.hidden;if(pipette.disabled&&picking)pickMode(false);
      editor?.setEnabled(editable && task.kind === "draw");
      const hasAnswer = task.kind === "draw" ? revision > 0 || !!task.draft
        : task.kind === "describe" ? !!description.value.trim() : !!resolvedEpisode();
      submit.disabled = busy || !editable || !hasAnswer;
      const message = task.submitted ? "Submitted. Waiting for the other players…"
        : left <= 0 ? "Time’s up. Advancing to the next turn…"
        : restoring ? "Restoring your saved drawing…"
        : sending || submitPending ? "Submitting…"
        : error || (saving ? "Saving…" : "Your latest saved work will be submitted when time runs out.");
      if (status.textContent !== message) status.textContent = message;
      const interval = left > 8000 ? 3500 : 700;
      if (editable && (task.kind!=="guess"||hasAnswer) && !busy && !saving && revision !== saved && now() - lastSave >= interval) save(false);
    }

    retry.addEventListener("click", () => {
      if (task?.source.image && sourceFailed) {
        cache.forget(task.source.image);
        showSource(task.source);
      }
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (submit.disabled) return;
      if (saving) {
        submitPending = true;
        tick();
      } else {
        save(true);
        tick();
      }
    });
    description.addEventListener("input", change);

    $("color").addEventListener("input", event => {
      selectColor(event.target.value);
    });
    $("size").addEventListener("input", event => editor.setSize(Number(event.target.value)));
    pencil.addEventListener("click", () => selectTool("pencil"));
    eraser.addEventListener("click", () => selectTool(activeTool === "eraser" ? "pencil" : "eraser"));
    fill.addEventListener("click", () => selectTool(activeTool === "fill" ? "pencil" : "fill"));
    shapeButtons.forEach(button => button.addEventListener("click", () =>
      selectTool("shape", button.dataset.shape, button.dataset.filled === "true")));
    $("undo").addEventListener("click", () => editor.undo());
    $("clear").addEventListener("click", () => editor.clear());
    return {render, tick, clear};
  };
})();

