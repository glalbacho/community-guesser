import {loadRoom,allowedFrame} from "../../../../../src/server/multiplayer.js";
import {deliverFrame} from "../../../../../src/server/image-delivery.js";
import {rateLimit} from "../../../../../src/server/rate-limit.js";

export async function onRequestGet({params,env,request}){
  if(!env.DB)return new Response("Unavailable",{status:503});
  try{
    const limit=await rateLimit(env.DB,request,"mp-frame",2400,300);
    if(limit)return limit;
    const row=await loadRoom(env.DB,params.room);
    const image=row&&allowedFrame(row.state,params.token);
    if(!image)return new Response("Not found",{status:404});
    return await deliverFrame(env,image.episode,image.frame);
  }catch(error){
    console.error("Multiplayer frame failed",error);
    return new Response("Image temporarily unavailable",{status:503});
  }
}
