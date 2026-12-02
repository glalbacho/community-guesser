/* Pointer-based drawing editor for multiplayer. */
(() => {
  "use strict";
  window.COMMUNITY_DRAWING_EDITOR = (canvas, {onChange = () => {}, maxUndo = 20} = {}) => {
    const ctx = canvas.getContext("2d", {alpha:false});
    if (!ctx) throw new Error("Canvas unavailable");
    canvas.style.touchAction = "none";
    let color = "#000000", size = 5, eraser = false, filling = false, enabled = true, pointer = null, last = null;
    let shape = "", filled = false, shapeBase = null;
    const history = [];
    const snapshot = () => ctx.getImageData(0,0,canvas.width,canvas.height);
    function remember(image = snapshot()) {
      history.push(image);
      if (history.length > maxUndo) history.shift();
    }
    function white() {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0,0,canvas.width,canvas.height);
    }
    white();
    function point(e) {
      const r = canvas.getBoundingClientRect();
      return {x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height};
    }
    function stroke(a,b) {
      ctx.strokeStyle = ctx.fillStyle = eraser ? "#ffffff" : color;
      ctx.lineWidth = size;
      ctx.lineCap = ctx.lineJoin = "round";
      ctx.beginPath();
      if(a.x===b.x && a.y===b.y) {
        ctx.arc(a.x,a.y,size/2,0,Math.PI*2);ctx.fill();
      } else {
        ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
      }
    }
    // Four-connected flood fill. Compare against the seed color, not the
    // previous pixel, so a gradient cannot gradually cross a drawn boundary.
    function fillArea(p) {
      const w=canvas.width,h=canvas.height,x=Math.floor(p.x),y=Math.floor(p.y);
      if(x<0||y<0||x>=w||y>=h)return;
      const image=snapshot(),pixels=image.data,seed=y*w+x,offset=4*seed;
      const r=pixels[offset],g=pixels[offset+1],b=pixels[offset+2];
      const replacement=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16));
      if(r===replacement[0]&&g===replacement[1]&&b===replacement[2])return;
      const original=snapshot(),seen=new Uint8Array(w*h),queue=new Int32Array(w*h);
      let head=0,tail=0;
      function visit(i){
        if(seen[i])return;
        seen[i]=1;
        const j=4*i;
        // A small tolerance handles anti-aliased and restored WebP drawings.
        if(Math.max(Math.abs(pixels[j]-r),Math.abs(pixels[j+1]-g),Math.abs(pixels[j+2]-b))>24)return;
        queue[tail++]=i;
        pixels[j]=replacement[0];pixels[j+1]=replacement[1];pixels[j+2]=replacement[2];pixels[j+3]=255;
      }
      visit(seed);
      while(head<tail){
        const i=queue[head++],col=i%w;
        if(col>0)visit(i-1);
        if(col<w-1)visit(i+1);
        if(i>=w)visit(i-w);
        if(i<w*(h-1))visit(i+w);
      }
      history.push(original);
      if(history.length>maxUndo)history.shift();
      ctx.putImageData(image,0,0);onChange();
    }
    function previewShape(end) {
      ctx.putImageData(shapeBase, 0, 0);
      let dx = end.x - last.x, dy = end.y - last.y;
      if (shape === "square" || shape === "circle") {
        const length = Math.max(Math.abs(dx), Math.abs(dy));
        dx = dx < 0 ? -length : length;
        dy = dy < 0 ? -length : length;
      }
      const x = Math.min(last.x, last.x + dx), y = Math.min(last.y, last.y + dy);
      const width = Math.abs(dx), height = Math.abs(dy);
      if (!width || !height) return false;
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.lineWidth = size;
      ctx.lineJoin = "round";
      ctx.beginPath();
      if (shape === "circle" || shape === "ellipse") {
        ctx.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
      } else if (shape === "triangle") {
        ctx.moveTo(x + width / 2, y);
        ctx.lineTo(x + width, y + height);
        ctx.lineTo(x, y + height);
        ctx.closePath();
      } else {
        ctx.rect(x, y, width, height);
      }
      if (filled) ctx.fill(); else ctx.stroke();
      return true;
    }
    function down(e) {
      if(!enabled || pointer!==null || e.button!==0) return;
      e.preventDefault();
      if(filling){fillArea(point(e));return;}
      pointer=e.pointerId;
      canvas.setPointerCapture(pointer);last=point(e);
      if (shape) { shapeBase = snapshot(); return; }
      remember();stroke(last,last);onChange();
    }
    function move(e) {
      if(e.pointerId!==pointer || !enabled) return;
      e.preventDefault();
      if (shapeBase) { previewShape(point(e)); return; }
      const samples=e.getCoalescedEvents?.();
      for(const sample of samples?.length ? samples : [e]) {
        const next=point(sample);stroke(last,next);last=next;
      }
      onChange();
    }
    function finish(e) {
      if(e && e.pointerId!==pointer) return;
      if(pointer===null) return;
      if (shapeBase) {
        if (e?.type === "pointerup" && previewShape(point(e))) {
          remember(shapeBase);
          onChange();
        } else {
          ctx.putImageData(shapeBase, 0, 0);
        }
        shapeBase = null;
      }
      const old=pointer;pointer=null;last=null;
      if(canvas.hasPointerCapture(old)) canvas.releasePointerCapture(old);
    }
    const listeners = {pointerdown:down,pointermove:move,pointerup:finish,pointercancel:finish,lostpointercapture:finish};
    Object.entries(listeners).forEach(([name,fn])=>canvas.addEventListener(name,fn));
    return {
      setColor(value) { if(/^#[0-9a-f]{6}$/i.test(value)){color=value;eraser=false;} },
      setSize(value) { if(Number.isFinite(value))size=Math.max(1,Math.min(80,value)); },
      setEraser(value) { eraser=Boolean(value);if(eraser){finish();filling=false;shape="";} },
      setFill(value) { filling=Boolean(value);if(filling){finish();eraser=false;shape="";} },
      setShape(value, solid) {
        finish();
        shape = value;
        filled = Boolean(solid);
        if (shape) eraser = filling = false;
      },
      setEnabled(value) { enabled=Boolean(value);if(!enabled)finish(); },
      undo() { if(enabled && pointer===null && history.length){ctx.putImageData(history.pop(),0,0);onChange();} },
      clear() { if(enabled && pointer===null){remember();white();onChange();} },
      reset() { finish();history.length=0;filling=false;eraser=false;shape="";white(); },
      restore(image) { ctx.drawImage(image,0,0,canvas.width,canvas.height); },
      async exportBlob() {
        const encode = (surface, type, quality) => new Promise((resolve,reject) =>
          surface.toBlob(blob=>blob?resolve(blob):reject(new Error("Drawing export failed.")),type,quality));
        let surface = canvas;
        if (shapeBase) {
          surface = document.createElement("canvas");
          surface.width = canvas.width;
          surface.height = canvas.height;
          surface.getContext("2d").putImageData(shapeBase, 0, 0);
        }
        for(const quality of [0.85,0.55]){
          const blob=await encode(surface,"image/webp",quality);
          if(blob.size<=256*1024)return blob;
          if(blob.type!=="image/webp")break;
        }
        const small=document.createElement("canvas");
        small.width=320;small.height=180;
        small.getContext("2d",{alpha:false}).drawImage(surface,0,0,small.width,small.height);
        return encode(small,"image/png");
      },
      destroy() { finish();Object.entries(listeners).forEach(([name,fn])=>canvas.removeEventListener(name,fn));history.length=0; }
    };
  };
})();
