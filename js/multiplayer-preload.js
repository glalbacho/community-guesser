(() => {
  "use strict";
  // Keep decoded images in memory: the protected image endpoint intentionally
  // uses no-store, so warming the HTTP cache alone would still download twice.
  window.COMMUNITY_MP_PRELOAD = function(fetchFrame = (frame, options) => fetch(frame.image, options)){
    const entries=new Map();
    function release(entry){
      entry.controller.abort();
      if(entry.url){URL.revokeObjectURL(entry.url);entry.url=null;}
    }
    function clear(){for(const entry of entries.values())release(entry);entries.clear();}
    function load(frame){
      if(entries.has(frame.token))return entries.get(frame.token).promise;
      const entry={controller:new AbortController(),url:null,ready:false,decoded:null};
      entries.set(frame.token,entry);
      entry.promise=(async()=>{
        try{
          const response=await fetchFrame(frame,{cache:"no-store",signal:entry.controller.signal});
          if(!response.ok)throw new Error("Screenshot unavailable");
          const blob=await response.blob();
          if(entry.controller.signal.aborted)throw new Error("Preload cancelled");
          entry.url=URL.createObjectURL(blob);
          entry.decoded=new Image();
          entry.decoded.src=entry.url;
          await entry.decoded.decode();
          if(entry.controller.signal.aborted)throw new Error("Preload cancelled");
          entry.ready=true;
          return entry.url;
        }catch(error){
          if(entries.get(frame.token)===entry)entries.delete(frame.token);
          release(entry);
          throw error;
        }
      })();
      return entry.promise;
    }
    return {
      prepare(frames){
        const wanted=new Set(frames.map(frame=>frame.token));
        for(const [token,entry] of entries)if(!wanted.has(token)){release(entry);entries.delete(token);}
        for(const frame of frames)load(frame).catch(()=>{});
      },
      ready(frame){const entry=entries.get(frame.token);return entry?.ready?entry.url:null;},
      load,
      forget(frame){const entry=entries.get(frame.token);if(entry){release(entry);entries.delete(frame.token);}},
      clear
    };
  };
})();
