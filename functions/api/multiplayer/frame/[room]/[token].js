import {loadRoom,allowedFrame,bearerToken} from "../../../../../src/server/multiplayer.js";
import {deliverFrame} from "../../../../../src/server/image-delivery.js";
import {rateLimit} from "../../../../../src/server/rate-limit.js";

export async function onRequestGet({params,env,request}){
  if(!env.DB)return new Response("Unavailable",{status:503});
  try{
    const db=env.DB.withSession?env.DB.withSession("first-primary"):env.DB;
    const limit=await rateLimit(db,request,"mp-frame",2400,300);
    if(limit)return limit;
    const at=Date.now();
    const row=await loadRoom(db,params.room,at);
    const credential=bearerToken(request);
    const image=row&&allowedFrame(row.state,params.token,at,credential);
    if(!image)return new Response("Not found",{status:404,headers:{"Cache-Control":"no-store"}});
    const response=await deliverFrame(env,image.episode,image.frame);
    if((row.state.mode==="speed"&&!row.state.settings?.ranked)||row.state.mode==="timeAttack")return response;
    const headers=new Headers(response.headers);
    headers.set("Cache-Control","private, no-store");
    return new Response(response.body,{status:response.status,headers});
  }catch(error){
    console.error("Multiplayer frame failed",error);
    return new Response("Image temporarily unavailable",{status:503});
  }
}
