import {setupProfiles} from "../../src/server/accounts.js";
import {json} from "../../src/server/engine.js";
import {rateLimit} from "../../src/server/rate-limit.js";
import {readSpeedLeaderboard} from "../../src/server/speed-ratings.js";

export async function onRequest({request,env}) {
  if(request.method!=="GET")return json({error:"Method not allowed."},405);
  if(!env.DB)return json({error:"Speed rankings are temporarily unavailable."},503);
  try{
    const limit=await rateLimit(env.DB,request,"speed-rankings",60,300,env.DB);
    if(limit)return limit;
    await setupProfiles(env.DB);
    return json({players:await readSpeedLeaderboard(env.DB)});
  }catch(error){
    console.error("Speed rankings failed",error);
    return json({error:"Speed rankings are temporarily unavailable."},503);
  }
}
