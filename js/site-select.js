(() => {
  "use strict";
  const pickers=new WeakMap();
  const reducedMotion=window.matchMedia("(prefers-reduced-motion: reduce)");
  function enhance(select){
    const picker=document.createElement("div"),trigger=document.createElement("button");
    const value=document.createElement("span"),chevron=document.createElement("span"),menu=document.createElement("div");
    const label=select.labels[0];
    const labelText=label?.querySelector("strong")?.textContent||label?.textContent.trim()||"Select";
    picker.className="site-select";
    trigger.type="button";trigger.id=select.id+"-trigger";trigger.className="site-select-trigger";
    trigger.setAttribute("aria-haspopup","listbox");trigger.setAttribute("aria-expanded","false");
    chevron.className="site-select-chevron";chevron.setAttribute("aria-hidden","true");trigger.append(value,chevron);
    menu.id=select.id+"-choices";menu.className="site-select-menu";menu.inert=true;menu.hidden=true;
    menu.setAttribute("role","listbox");menu.setAttribute("aria-label",labelText);trigger.setAttribute("aria-controls",menu.id);
    const options=[];
    function appendOption(option,parent){
      const row=document.createElement("button"),check=document.createElement("span");
      row.type="button";row.tabIndex=-1;row.className="site-select-option";
      row.textContent=option.textContent;row.setAttribute("role","option");
      check.className="site-select-check";check.setAttribute("aria-hidden","true");row.append(check);
      row.addEventListener("click",()=>{
        const changed=select.value!==option.value;
        select.value=option.value;close(true);sync();
        if(changed)select.dispatchEvent(new Event("change",{bubbles:true}));
      });
      options.push({row,option});parent.append(row);
    }
    for(const source of select.children){
      if(source.tagName==="OPTION"){appendOption(source,menu);continue;}
      if(source.tagName!=="OPTGROUP")continue;
      const group=document.createElement("div"),heading=document.createElement("div");
      group.className="site-select-group";group.setAttribute("role","group");
      heading.className="site-select-group-label";heading.textContent=source.label;
      heading.id=menu.id+"-group-"+options.length;group.setAttribute("aria-labelledby",heading.id);group.append(heading);
      for(const option of source.children)appendOption(option,group);
      menu.append(group);
    }
    picker.append(trigger,menu);select.after(picker);select.hidden=true;
    label?.setAttribute("for",trigger.id);
    select.addEventListener("change",sync);
    new MutationObserver(sync).observe(select,{attributes:true,subtree:true,attributeFilter:["disabled","selected"]});
    function sync(){
      value.textContent=select.selectedOptions[0]?.textContent||"Choose an option";
      trigger.setAttribute("aria-label",labelText+": "+value.textContent);
      trigger.disabled=select.disabled;
      for(const {row,option} of options){
        row.disabled=option.disabled||option.closest("optgroup")?.disabled===true;
        row.setAttribute("aria-selected",String(option.selected));
      }
      if(trigger.disabled)close();
    }
    let hideTimer;
    function close(refocus=false){
      if(menu.inert)return;
      if(refocus&&!trigger.disabled)trigger.focus();
      trigger.setAttribute("aria-expanded","false");menu.inert=true;
      if(reducedMotion.matches)menu.hidden=true;
      else hideTimer=setTimeout(()=>{if(menu.inert)menu.hidden=true;},150);
    }
    function open(index){
      const rect=trigger.getBoundingClientRect();
      const below=window.innerHeight-rect.bottom-12,above=rect.top-12;
      const upwards=below<300&&above>below;
      menu.classList.toggle("site-select-menu-above",upwards);
      menu.style.setProperty("--site-select-height",Math.min(340,Math.max(85,upwards?above:below))+"px");
      clearTimeout(hideTimer);
      menu.hidden=false;
      menu.getBoundingClientRect();
      trigger.setAttribute("aria-expanded","true");menu.inert=false;
      const available=options.filter(({row})=>!row.disabled);
      (available[index]||available.find(({option})=>option.selected)||available[0])?.row.focus();
    }
    trigger.addEventListener("click",()=>menu.inert?open():close(true));
    trigger.addEventListener("keydown",event=>{
      if(event.key!=="ArrowDown"&&event.key!=="ArrowUp")return;
      event.preventDefault();open();
    });
    menu.addEventListener("keydown",event=>{
      const available=options.filter(({row})=>!row.disabled);
      const index=available.findIndex(({row})=>row===document.activeElement);
      const target=({ArrowDown:Math.min(available.length-1,index+1),ArrowUp:Math.max(0,index-1),Home:0,End:available.length-1})[event.key];
      if(event.key==="Escape"){event.preventDefault();close(true);}
      else if(target!==undefined){event.preventDefault();available[target]?.row.focus();}
    });
    picker.addEventListener("focusout",event=>{if(!picker.contains(event.relatedTarget))close();});
    document.addEventListener("pointerdown",event=>{if(!picker.contains(event.target))close();});
    sync();
    return {sync,close};
  }
  window.COMMUNITY_SELECTS={
    sync(...selects){ for(const select of selects)pickers.get(select)?.sync(); },
    close(select){ pickers.get(select)?.close(); }
  };
  document.addEventListener("DOMContentLoaded",()=>{
    for(const select of document.querySelectorAll("select[data-site-select]"))pickers.set(select,enhance(select));
  });
})();
