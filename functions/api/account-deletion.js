import {AccountError, requireActiveAccount, verifiedAccount} from "../../src/server/accounts.js";
import {restoreAccount, validRecovery} from "../../src/server/account-deletion.js";
import {json} from "../../src/server/engine.js";
import {rateLimit, rateLimitIdentity} from "../../src/server/rate-limit.js";
import {boundedBody} from "../../src/server/request-body.js";

export async function onRequest({request,env}){
  if(request.method!=="POST")return json({error:"Method not allowed."},405);
  if(!env.DB)return json({error:"Account deletion is temporarily unavailable."},503);
  try{
    const limited=await rateLimit(env.DB,request,"account-deletion",15);
    if(limited)return limited;
    const body=await boundedBody(request,1024);
    if(!body)return json({error:"Request too large."},413);
    const input=JSON.parse(new TextDecoder().decode(body));
    if(input?.action==="check"){
      if(!await validRecovery(env.DB,input.token))return json({error:"This recovery link is no longer valid."},410);
      return json({available:true});
    }
    const account=await verifiedAccount(request);
    if(input?.action==="restore"){
      if(!await restoreAccount(env.DB,account.id,input.token))return json({error:"This recovery link is no longer valid for this account."},410);
      return json({restored:true});
    }
    if(input?.action!=="request"&&input?.action!=="resend")return json({error:"Invalid request."},400);
    if(!env.ACCOUNT_DELETION)return json({error:"Account deletion is temporarily unavailable."},503);
    const resend=input.action==="resend";
    if(!resend){
      if(input.confirmation!=="DELETE"||Date.now()-account.authenticatedAt>5*60_000)
        return json({error:"Enter DELETE and confirm your password again."},403);
      await requireActiveAccount(env.DB,account.id);
    }
    const accountLimit=await rateLimitIdentity(env.DB,"account-recovery",account.id,3,3600);
    if(accountLimit)return accountLimit;
    const response=await env.ACCOUNT_DELETION.fetch("https://account-deletion.internal/request",{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({id:account.id,email:account.email,resend})
    });
    return json(await response.json(),response.status);
  }catch(error){
    if(error instanceof AccountError)return json({error:error.message},error.status);
    if(error instanceof SyntaxError)return json({error:"Invalid request."},400);
    return json({error:"Account deletion is temporarily unavailable."},503);
  }
}
