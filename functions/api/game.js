import {rateLimit,rateLimitSession} from "../../src/server/rate-limit.js";
import {action, json, setup} from "../../src/server/engine.js";
import {AccountError, requireActiveAccount, verifiedAccountId} from "../../src/server/accounts.js";

export async function onRequest({request,env}) {
  if(!env.DB)return json({error:"Cloudflare D1 is not configured. Bind DB in Pages settings."},503);
  if(request.method!=="POST")return json({error:"Method not allowed."},405);
  if(Number(request.headers.get("content-length"))>8192)return json({error:"Request too large."},413);
  try {
    const payload=await request.json();
    const limit=await rateLimit(env.DB,request,"game-api",300,300);
    if(limit)return limit;
    if(payload.action==="start"){
      const newGameLimit=await rateLimit(env.DB,request,"game-start",30,300);
      if(newGameLimit)return newGameLimit;
    }
    if(payload.action!=="start"){
      const sessionLimit=await rateLimitSession(env.DB,"game-session",payload.session,240,300);
      if(sessionLimit)return sessionLimit;
    }
    await setup(env.DB);
    let accountId=null;
    if(payload.action==="guess"&&request.headers.has("Authorization")){
      try{accountId=await verifiedAccountId(request);}
      catch(error){if(!(error instanceof AccountError))throw error;}
    }
    if(accountId)await requireActiveAccount(env.DB,accountId);
    return await action(env.DB,payload,accountId);
  } catch(error) {
    if(error instanceof AccountError)return json({error:error.message},error.status);
    if(error instanceof SyntaxError)return json({error:"Invalid JSON."},400);
    console.error("Game API failed",error);
    return json({error:"Game service temporarily unavailable."},503);
  }
}
