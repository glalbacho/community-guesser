(() => {
  "use strict";
  window.COMMUNITY_MEME_BATTLE_UI=({cache,now,send,save,isActive})=>{
    const $=id=>document.getElementById(id),panel=$("mp-meme-game"),editor=$("mp-meme-editor"),gallery=$("mp-meme-gallery");
    const preview=$("mp-meme-canvas"),fields=$("mp-meme-fields"),style=$("mp-meme-style"),submit=$("mp-meme-submit"),done=$("mp-meme-vote-done");
    let data=null,busy=false,id="",phase="",draft=null,pictures=[],inputs=[],cards=[],loading=false,failed=false;
    let revision=0,saved=0,lastSave=0,saving=false;
    const details=()=>({match:data.room.match,round:id});
    function draw(){if(pictures.length)window.COMMUNITY_MEME_DRAW(preview,pictures,draft.captions,draft.style);}
    function edit(){revision++;draw();tick();}
    function buildFields(){
      fields.replaceChildren();inputs=[];
      draft.captions.forEach((text,i)=>{
        const group=document.createElement("fieldset"),legend=document.createElement("legend");
        group.className="meme-caption-group";legend.textContent=draft.captions.length===1?"Caption":"Panel "+(i+1);group.appendChild(legend);
        for(const position of ["top","bottom"]){
          const label=document.createElement("label"),input=document.createElement("textarea");
          label.textContent=position==="top"?"Top text":"Bottom text";input.rows=2;input.maxLength=180;
          input.value=text[position];input.setAttribute("aria-label",(draft.captions.length===1?"Meme":"Panel "+(i+1))+" "+position+" text");
          input.addEventListener("input",()=>{text[position]=input.value;edit();});label.appendChild(input);group.appendChild(label);inputs.push(input);
        }
        fields.appendChild(group);
      });
    }
    async function load(){
      if(loading||!data?.meme)return;
      const current=id,frames=data.meme.frames;loading=true;failed=false;tick();
      try{
        const loaded=await Promise.all(frames.map(async frame=>{
          const src=await cache.load(frame),image=new Image();image.src=src;await image.decode();return image;
        }));
        if(id!==current)return;
        pictures=loaded;draw();drawCards();
      }catch(_){if(id===current)failed=true;}
      finally{if(id===current){loading=false;tick();}}
    }
    function drawCards(){
      if(!pictures.length)return;
      cards.forEach(card=>window.COMMUNITY_MEME_DRAW(card.canvas,pictures,card.entry.captions,card.entry.style));
    }
    function buildGallery(){
      gallery.replaceChildren();cards=[];
      if(phase==="create")return;
      data.meme.entries.forEach((entry,i)=>{
        const article=document.createElement("article"),heading=document.createElement("h4"),canvas=document.createElement("canvas"),actions=document.createElement("div");
        article.className="mp-meme-entry";heading.textContent=phase==="review"?entry.author+" · "+(entry.points>0?"+":"")+entry.points+" points":"Meme "+(i+1)+(entry.mine?" (yours)":"");
        canvas.className="mp-meme-canvas";canvas.setAttribute("aria-label",heading.textContent);article.append(heading,canvas);
        const buttons=[];
        if(phase==="vote"&&!entry.mine){
          actions.className="mp-meme-ratings";
          for(const [value,label] of [[1,"Like"],[0,"Neutral"],[-1,"Dislike"]]){
            const button=document.createElement("button");button.type="button";button.className="mp-button secondary";button.textContent=label;
            button.setAttribute("aria-label",label+" meme "+(i+1));
            button.addEventListener("click",()=>send("meme-vote",{...details(),meme:entry.id,value}));
            actions.appendChild(button);buttons.push({button,value});
          }
          article.appendChild(actions);
        }
        gallery.appendChild(article);cards.push({entry,canvas,buttons});
      });
      if(!cards.length){const empty=document.createElement("p");empty.textContent="No memes this round.";gallery.appendChild(empty);}
      drawCards();
    }
    function clear(){
      id="";phase="";data=null;draft=null;pictures=[];inputs=[];cards=[];loading=false;failed=false;saving=false;revision=saved=lastSave=0;
      fields.replaceChildren();gallery.replaceChildren();panel.hidden=true;
    }
    function render(next,working){
      data=next;busy=working;
      const m=data?.meme;
      panel.hidden=data?.room.mode!=="memeBattle"||!m||data.room.phase==="waiting";
      if(panel.hidden){if(id)clear();return;}
      if(id!==m.id){
        id=m.id;phase="";draft=JSON.parse(JSON.stringify(m.own));pictures=[];loading=false;failed=false;revision=saved=lastSave=0;
        style.value=draft.style;buildFields();load();
      }
      if(phase!==m.phase){phase=m.phase;buildGallery();}
      $("mp-meme-phase").textContent=(phase==="create"?"Create your meme":phase==="vote"?"Vote for the memes":"Round results")+" · "+m.number+" / "+m.total;
      editor.hidden=phase!=="create";gallery.hidden=phase==="create";done.hidden=phase!=="vote";
      tick();
    }
    function tick(){
      if(!data?.meme||panel.hidden)return;
      const m=data.meme,t=now(),running=data.room.phase==="playing",countdown=t<m.startsAt;
      const editable=isActive()&&running&&phase==="create"&&!m.submitted&&!countdown&&t<m.endsAt;
      const votable=isActive()&&running&&phase==="vote"&&!m.voted&&t<m.endsAt;
      $("mp-meme-clock").textContent=!running?"Game over":countdown?"Starting in "+Math.ceil((m.startsAt-t)/1000):Math.max(0,Math.ceil((m.endsAt-t)/1000))+"s";
      inputs.forEach(input=>input.disabled=!editable);style.disabled=!editable;
      submit.disabled=busy||!editable||!pictures.length||!draft.captions.some(text=>text.top.trim()||text.bottom.trim());
      submit.textContent=m.submitted?"Submitted":"Submit meme";done.disabled=busy||!votable;done.textContent=m.voted?"Votes submitted":"Finish voting";
      cards.forEach(card=>card.buttons.forEach(({button,value})=>{
        button.disabled=busy||!votable;button.setAttribute("aria-pressed",String((m.votes[card.entry.id]??0)===value));
      }));
      $("mp-meme-retry").hidden=!failed;
      $("mp-meme-status").textContent=failed?"Images could not load.":loading?"Loading images…":phase==="create"?
        m.submitted?"Meme submitted. Waiting for the others…":m.submittedCount+" / "+m.playerCount+" memes submitted":phase==="vote"?
        m.voted?"Waiting for the others to finish voting…":"Rate the other memes, then finish voting.":running?(m.number<m.total?"Next round shortly…":"Final scores shortly…"):"";
      // Keep the latest captions on the server so the deadline can publish them
      // even if the player never presses Submit. Only one save is in flight.
      if(editable&&!busy&&!saving&&revision!==saved&&(t-lastSave>=2000||m.endsAt-t<1000)){
        const current=id,rev=revision;lastSave=t;saving=true;
        save({...details(),captions:JSON.parse(JSON.stringify(draft.captions)),style:draft.style}).then(ok=>{if(id===current&&ok)saved=rev;}).finally(()=>{if(id===current)saving=false;});
      }
    }
    style.addEventListener("change",()=>{if(!draft)return;draft.style=style.value;edit();});
    submit.addEventListener("click",()=>{if(!submit.disabled)send("meme-submit",{...details(),...draft});});
    done.addEventListener("click",()=>{if(!done.disabled)send("meme-vote-done",details());});
    $("mp-meme-retry").addEventListener("click",()=>{data.meme.frames.forEach(frame=>cache.forget(frame));load();});
    return {render,tick,clear};
  };
})();
