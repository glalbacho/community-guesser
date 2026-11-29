import {json} from "../../src/server/engine.js";
import {multiplayerAction} from "../../src/server/multiplayer.js";
import {rateLimit,rateLimitSession} from "../../src/server/rate-limit.js";

export async function onRequest({request,env}){
  if(!env.DB)return json({error:"The multiplayer database is not connected."},503);
  if(request.method!=="POST")return json({error:"Method not allowed."},405);
  if(Number(request.headers.get("content-length"))>2048)return json({error:"Request too large."},413);
  try{
    const input=await request.json();
    if(!input||typeof input!=="object"||Array.isArray(input))return json({error:"Invalid request."},400);
    const db=env.DB.withSession?env.DB.withSession("first-primary"):env.DB;
    const reading=input.action==="state";
    const limit=await rateLimit(db,request,reading?"mp-read":"mp-action",reading?16000:300,300);
    if(limit)return limit;
    if(["create","join"].includes(input.action)){
      const limit=await rateLimit(db,request,"mp-join",30,300);
      if(limit)return limit;
    }else{
      const limit=await rateLimitSession(db,reading?"mp-player-read":"mp-player-action",input.token,reading?1500:180,300);
      if(limit)return limit;
    }
    return await multiplayerAction(db,input);
  }catch(error){
    if(error instanceof SyntaxError)return json({error:"Invalid JSON."},400);
    console.error("Multiplayer API failed",error);
    return json({error:"Multiplayer is temporarily unavailable. Please reconnect."},503);
  }
}
