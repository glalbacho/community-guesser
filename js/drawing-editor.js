/* Standalone drawing editor for future multiplayer drawing modes. */
(() => {
  "use strict";
  window.COMMUNITY_DRAWING_EDITOR = (canvas, {onChange = () => {}, maxUndo = 20} = {}) => {
    const ctx = canvas.getContext("2d", {alpha:false});
    if (!ctx) throw new Error("Canvas unavailable");
    canvas.style.touchAction = "none";
    let color = "#000000", size = 5, eraser = false, enabled = true, pointer = null, last = null;
    const history = [];
    const snapshot = () => ctx.getImageData(0,0,canvas.width,canvas.height);
    function remember() {
      history.push(snapshot());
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
    function down(e) {
      if(!enabled || pointer!==null || e.button!==0) return;
      e.preventDefault();remember();pointer=e.pointerId;
      canvas.setPointerCapture(pointer);last=point(e);stroke(last,last);
    }
    function move(e) {
      if(e.pointerId!==pointer || !enabled) return;
      e.preventDefault();
      for(const sample of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
        const next=point(sample);stroke(last,next);last=next;
      }
    }
    function finish(e) {
      if(e && e.pointerId!==pointer) return;
      if(pointer===null) return;
      const old=pointer;pointer=null;last=null;
      if(canvas.hasPointerCapture(old)) canvas.releasePointerCapture(old);
      onChange();
    }
    const listeners = {pointerdown:down,pointermove:move,pointerup:finish,pointercancel:finish,lostpointercapture:finish};
    Object.entries(listeners).forEach(([name,fn])=>canvas.addEventListener(name,fn));
    return {
      setColor(value) { if(/^#[0-9a-f]{6}$/i.test(value)){color=value;eraser=false;} },
      setSize(value) { if(Number.isFinite(value))size=Math.max(1,Math.min(80,value)); },
      setEraser(value) { eraser=Boolean(value); },
      setEnabled(value) { enabled=Boolean(value);if(!enabled)finish(); },
      undo() { if(enabled && pointer===null && history.length){ctx.putImageData(history.pop(),0,0);onChange();} },
      clear() { if(enabled && pointer===null){remember();white();onChange();} },
      reset() { finish();history.length=0;white(); },
      exportBlob(type="image/webp",quality=0.85) { return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Drawing export failed")),type,quality)); },
      destroy() { finish();Object.entries(listeners).forEach(([name,fn])=>canvas.removeEventListener(name,fn));history.length=0; }
    };
  };
})();
