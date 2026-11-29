(() => {
  "use strict";
  window.COMMUNITY_MEME_DRAW=(canvas,pictures,captions,style="impact")=>{
  const ctx=canvas.getContext("2d"),count=pictures.length===4?4:1;
  function drawCover(img,x,y,w,h) {
    if(!img || !img.naturalWidth || !img.naturalHeight) {
      ctx.fillStyle="#24252a";
      ctx.fillRect(x,y,w,h);
      return;
    }
    const scale=Math.max(w/img.naturalWidth,h/img.naturalHeight);
    const cropW=w/scale;
    const cropH=h/scale;
    ctx.drawImage(img,(img.naturalWidth-cropW)/2,(img.naturalHeight-cropH)/2,
      cropW,cropH,x,y,w,h);
  }
  function wrapText(text,maxWidth,size) {
    ctx.font="900 "+size+"px Impact, 'Arial Black', sans-serif";
    const words=text.toUpperCase().trim().replace(/\s+/g," ").split(" ");
    if(!text.trim())return [];
    const lines=[];
    let line="";
    for(const word of words) {
      const test=line?line+" "+word:word;
      if(ctx.measureText(test).width<=maxWidth || !line) line=test;
      else {lines.push(line);line=word;}
    }
    if(line)lines.push(line);
    return lines;
  }
  function caption(text,x,y,w,h,position,bars) {
    if(!text?.trim())return;
    const preferred=count===1?69:37;
    let size=preferred, lines=[];
    const maxWidth=w-30;
    const maxLines=bars?3:3;
    for(;size>=15;size-=2) {
      lines=wrapText(text,maxWidth,size);
      if(lines.length<=maxLines && lines.every(line=>ctx.measureText(line).width<=maxWidth) &&
        lines.length*size*1.08 <= (bars?h:Math.min(h*.43,count===1?230:130)))break;
    }
    if(size<15)size=15;
    lines=wrapText(text,maxWidth,size);
    const lineHeight=size*1.08;
    const total=lines.length*lineHeight;
    ctx.save();
    ctx.textAlign="center";
    ctx.textBaseline="middle";
    ctx.lineJoin="round";
    ctx.font="900 "+size+"px Impact, 'Arial Black', sans-serif";
    ctx.fillStyle=bars?"#111":"#fff";
    ctx.strokeStyle="#000";
    ctx.lineWidth=Math.max(2,size*.12);
    const start=bars ? y+(h-total)/2+lineHeight/2 :
      (position==="top"?y+16+lineHeight/2:y+h-16-total+lineHeight/2);
    lines.forEach((line,i)=>{
      const baseline=start+i*lineHeight;
      if(!bars)ctx.strokeText(line,x+w/2,baseline,maxWidth);
      ctx.fillText(line,x+w/2,baseline,maxWidth);
    });
    ctx.restore();
  }
  function paintPanel(img,text,x,y,w,h,withBars) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x,y,w,h);
    ctx.clip();
    if(withBars) {
      const bar=Math.round(count===1?110:77);
      ctx.fillStyle="#fff";
      ctx.fillRect(x,y,w,h);
      drawCover(img,x,y+bar,w,h-2*bar);
      caption(text?.top||"",x,y,w,bar,"top",true);
      caption(text?.bottom||"",x,y+h-bar,w,bar,"bottom",true);
    } else {
      drawCover(img,x,y,w,h);
      caption(text?.top||"",x,y,w,h,"top",false);
      caption(text?.bottom||"",x,y,w,h,"bottom",false);
    }
    ctx.restore();
  }
  function draw() {
    if(!ctx)return;
    const bars=style==="bars";
    const single=count===1;
    canvas.width=1200;
    canvas.height=single?(bars?895:675):(bars?1030:740);
    ctx.fillStyle=bars?"#fff":"#17181c";
    ctx.fillRect(0,0,canvas.width,canvas.height);
    if(single) {
      paintPanel(pictures[0],captions[0],0,0,1200,canvas.height,bars);
    } else {
      const gutter=16;
      const width=(canvas.width-gutter*3)/2;
      const height=(canvas.height-gutter*3)/2;
      for(let i=0;i<4;i++) {
        const x=gutter+(i%2)*(width+gutter);
        const y=gutter+Math.floor(i/2)*(height+gutter);
        paintPanel(pictures[i],captions[i],x,y,width,height,bars);
      }
    }

  }
  draw();
  };
})();
