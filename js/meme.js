(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const view = $("meme-view");
  if (!view) return;
  const canvas = $("meme-canvas");
  const ctx = canvas.getContext("2d");
  const fields = $("meme-fields");
  const status = $("meme-status");
  const randomButton = $("meme-random");
  const downloadButton = $("meme-download");
  const styleSelect = $("meme-style");
  const layoutButtons = Array.from(view.querySelectorAll("[data-meme-layout]"));
  let count = 1;
  let pictures = [];
  let captions = [{top:"",bottom:""}];
  let loading = false;
  let version = 0;
  let initialized = false;

  const setStatus = (message, error=false) => {
    status.textContent = message;
    status.classList.toggle("is-error",error);
  };
  const active = () => pictures.length === count &&
    pictures.every(img => img && img.complete && img.naturalWidth > 0);
  function updateButtons() {
    layoutButtons.forEach(button => {
      const selected = Number(button.dataset.memeLayout) === count;
      button.classList.toggle("active",selected);
      button.setAttribute("aria-pressed",String(selected));
    });
    randomButton.disabled=loading;
    downloadButton.disabled=loading || !active();
  }
  function buildFields() {
    fields.replaceChildren();
    for(let i=0;i<count;i++) {
      const panel=document.createElement("fieldset");
      panel.className="meme-caption-group";
      const heading=document.createElement("legend");
      heading.textContent=count===1?"Caption":"Panel "+(i+1);
      panel.appendChild(heading);
      for(const position of ["top","bottom"]) {
        const label=document.createElement("label");
        label.textContent=position==="top"?"Top text":"Bottom text";
        const field=document.createElement("textarea");
        field.rows=2;
        field.maxLength=180;
        field.placeholder=position==="top"?"Text at the top…":"Text at the bottom…";
        field.value=captions[i]?.[position]||"";
        field.setAttribute("aria-label",(count===1?"Single frame":"Panel "+(i+1))+" "+position+" text");
        field.addEventListener("input",()=>{
          captions[i][position]=field.value;
          draw();
        });
        label.appendChild(field);
        panel.appendChild(label);
      }
      fields.appendChild(panel);
    }
  }
  function draw() {
    window.COMMUNITY_MEME_DRAW(canvas,pictures,captions,styleSelect.value);
    updateButtons();
  }
  function loadPicture(src) {
    return new Promise((resolve,reject)=>{
      const img=new Image();
      img.decoding="async";
      img.onload=()=>resolve(img);
      img.onerror=()=>reject(new Error("A screenshot could not be loaded."));
      img.src=src;
    });
  }
  async function randomFrames() {
    const requestVersion=++version;
    loading=true;
    initialized=true;
    updateButtons();
    setStatus("Loading random Community frames…");
    try {
      const response=await fetch("/api/meme",{
        method:"POST",headers:{"content-type":"application/json"},
        body:JSON.stringify({count}),cache:"no-store"
      });
      const data=await response.json();
      if(!response.ok || !Array.isArray(data.images) || data.images.length!==count)
        throw new Error(data.error||"Could not get screenshots.");
      const loaded=await Promise.all(data.images.map(loadPicture));
      if(requestVersion!==version)return;
      pictures=loaded;
      captions=Array.from({length:count},()=>({top:"",bottom:""}));
      buildFields();
      setStatus("Write your captions and download your meme as a PNG.");
    }catch(error){
      if(requestVersion!==version)return;
      pictures=[];
      setStatus(error.message||"Could not load frames.",true);
    }finally {
      if(requestVersion===version){
        loading=false;
        draw();
      }
    }
  }
  async function chooseLayout(next) {
    if(next===count)return;
    version++;
    count=next;
    if(next===1 && pictures.length===4){
      pictures=[pictures[0]];
      captions=[captions[0]||{top:"",bottom:""}];
      buildFields();
      draw();
    } else {
      pictures=[];
      captions=Array.from({length:count},()=>({top:"",bottom:""}));
      buildFields();
      draw();
      await randomFrames();
    }
  }
  // Take a canvas snapshot of what the player actually sees, including
  // pixelation, hue filters, zoom and rotation. Never use the unmodified
  // source image as a shortcut to guessing a distorted screenshot.
  function snapshotVisible(source) {
    if(!(source instanceof HTMLImageElement) &&
       !(source instanceof HTMLCanvasElement))throw new Error("No screenshot to import.");
    const out=document.createElement("canvas");
    out.width=1200;
    out.height=675;
    const c=out.getContext("2d");
    const parent=source.parentElement;
    const computed=getComputedStyle(source);
    const sw=source instanceof HTMLImageElement?source.naturalWidth:source.width;
    const sh=source instanceof HTMLImageElement?source.naturalHeight:source.height;
    if(!sw||!sh)throw new Error("Wait until the screenshot has finished loading.");
    c.fillStyle="#24262b";
    c.fillRect(0,0,out.width,out.height);
    let dw=out.width,dh=out.height;
    if(sw/sh>out.width/out.height)dh=out.width*sh/sw;
    else dw=out.height*sw/sh;
    const boxWidth=parent?.clientWidth || source.clientWidth || out.width;
    const boxHeight=parent?.clientHeight || source.clientHeight || out.height;
    const scaleX=out.width/boxWidth,scaleY=out.height/boxHeight;
    c.save();
    c.beginPath();c.rect(0,0,out.width,out.height);c.clip();
    c.translate(out.width/2,out.height/2);
    if(computed.transform && computed.transform!=="none") {
      const matrix=new DOMMatrix(computed.transform);
      c.transform(matrix.a,matrix.b,matrix.c,matrix.d,
        matrix.e*scaleX,matrix.f*scaleY);
    }
    if(computed.filter && computed.filter!=="none")c.filter=computed.filter;
    c.imageSmoothingEnabled=!(source instanceof HTMLCanvasElement ||
      computed.imageRendering==="pixelated");
    c.drawImage(source,-dw/2,-dh/2,dw,dh);
    c.restore();
    return out.toDataURL("image/png");
  }
  window.addEventListener("community:meme-import", async event=>{
    const requestVersion=++version;
    initialized=true;
    loading=true;
    const sources=event.detail.sources?.length===4?event.detail.sources:[event.detail.source];
    count=sources.length;
    pictures=[];
    captions=Array.from({length:count},()=>({top:"",bottom:""}));
    buildFields();
    updateButtons();
    setStatus("Preparing the selected screenshots…");
    try {
      const snapshots=sources.map(snapshotVisible);
      const images=await Promise.all(snapshots.map(loadPicture));
      if(requestVersion!==version)return;
      pictures=images;
      setStatus("Selected game screenshots imported. Your game is still paused in the background.");
    }catch(error){
      if(requestVersion!==version)return;
      setStatus(error.message||"Could not import the screenshot.",true);
    }finally {
      if(requestVersion===version){loading=false;draw();}
    }
  });
  window.addEventListener("community:meme-open",()=>{
    if(!initialized)randomFrames();
  });
  layoutButtons.forEach(button=>{
    button.addEventListener("click",()=>chooseLayout(Number(button.dataset.memeLayout)));
  });
  randomButton.addEventListener("click",randomFrames);
  styleSelect.addEventListener("change",draw);
  downloadButton.addEventListener("click",()=>{
    if(!active()||loading)return;
    draw();
    canvas.toBlob(blob=>{
      if(!blob){setStatus("Could not export PNG.",true);return;}
      const url=URL.createObjectURL(blob);
      const anchor=document.createElement("a");
      anchor.href=url;
      anchor.download=count===1?"community-meme.png":"community-comic.png";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(()=>URL.revokeObjectURL(url),1000);
      setStatus("PNG created. You can keep editing or make another meme.");
    },"image/png");
  });
  buildFields();
  draw();
  // game.js handles direct #/meme navigation during startup before this
  // script has registered its event listeners.
  if(window.location.hash==="#/meme")randomFrames();
})();
