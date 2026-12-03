(() => {
  "use strict";
  const running=new WeakMap();
  const reducedMotion=window.matchMedia("(prefers-reduced-motion: reduce)");

  document.addEventListener("click",event=>{
    const summary=event.target.closest?.("summary");
    const details=summary?.parentElement;
    if(event.defaultPrevented||details?.tagName!=="DETAILS"||summary!==details.firstElementChild||
      reducedMotion.matches||typeof details.animate!=="function")return;

    let content=summary.nextElementSibling;
    if(!content?.classList.contains("disclosure-content")){
      content=document.createElement("div");
      content.className="disclosure-content";
      while(summary.nextSibling)content.append(summary.nextSibling);
      details.append(content);
    }

    event.preventDefault();
    const previous=running.get(details);
    const opening=previous?!previous.opening:!details.open;
    const start=details.open?content.getBoundingClientRect().height:0;
    const opacity=details.open?getComputedStyle(content).opacity:0;
    previous?.motion.cancel();
    if(opening)details.open=true;
    content.inert=!opening;
    details.classList.toggle("disclosure-closing",!opening);
    const end=opening?content.getBoundingClientRect().height:0;
    content.classList.add("disclosure-moving");
    const motion=content.animate([
      {height:start+"px",opacity},
      {height:end+"px",opacity:opening?1:0}
    ],{duration:210,easing:"cubic-bezier(.2,.7,.25,1)"});
    running.set(details,{motion,opening});
    motion.onfinish=()=>{
      if(running.get(details)?.motion!==motion)return;
      running.delete(details);
      if(!opening)details.open=false;
      content.inert=false;
      content.classList.remove("disclosure-moving");
      details.classList.remove("disclosure-closing");
    };
  });
})();
