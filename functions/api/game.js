import {boundedBody} from "../../src/server/request-body.js";
import {rateLimit,rateLimitSession} from "../../src/server/rate-limit.js";
import {action, configFrom, EPISODES, json, keyFor, setup} from "../../src/server/engine.js";
import {AccountError, requireActiveAccount, verifiedAccountId} from "../../src/server/accounts.js";
import {readPersonalHighScore} from "../../src/server/personal-high-scores.js";

export async function onRequest({request,env}) {
  if(!env.DB)return json({error:"Cloudflare D1 is not configured. Bind DB in Pages settings."},503);
  if(request.method!=="POST")return json({error:"Method not allowed."},405);
  try {
    const body=await boundedBody(request, 8192);
    if(!body)return json({error:"Request too large."},413);
    const payload=JSON.parse(new TextDecoder().decode(body));
    if(!payload||typeof payload!=="object")return json({error:"Invalid request."},400);
    const limit=await rateLimit(env.DB,request,"game-api",300,300);
    if(limit)return limit;
    if(payload.action==="highScore"){
      const accountId=await requireActiveAccount(env.DB,await verifiedAccountId(request));
      let config;
      try{config=configFrom(payload.settings);}catch(error){return json({error:error.message},400);}
      await setup(env.DB);
      return json({highScore:await readPersonalHighScore(env.DB,accountId,keyFor(config),EPISODES.length)});
    }
    if(payload.action==="start"){
      const newGameLimit=await rateLimit(env.DB,request,"game-start",30,300);
      if(newGameLimit)return newGameLimit;
    }
    if(payload.action!=="start"){
      const sessionLimit=await rateLimitSession(env.DB,"game-session",payload.session,240,300);
      if(sessionLimit)return sessionLimit;
    }
    await setup(env.DB);
    const accountId=(payload.action==="start"||payload.action==="guess")&&request.headers.has("Authorization")
      ?await requireActiveAccount(env.DB,await verifiedAccountId(request)):null;
    return await action(env.DB,payload,accountId);
  } catch(error) {
    if(error instanceof AccountError)return json({error:error.message},error.status);
    if(error instanceof SyntaxError)return json({error:"Invalid JSON."},400);
    console.error("Game API failed",error);
    return json({error:"Game service temporarily unavailable."},503);
  }
}
