import {importPKCS8, SignJWT} from "jose";
import {firebaseConfig} from "../../js/firebase-project.js";
import {DeletionError, purgeExpiredAccounts, retireAccountLobbies, scheduleDeletion} from "../../src/server/account-deletion.js";
import {setupDeletion} from "../../src/server/deletion-state.js";

const tokenUrl="https://oauth2.googleapis.com/token";
const identityUrl="https://identitytoolkit.googleapis.com/v1/projects/"+firebaseConfig.projectId+"/accounts:";
const siteOrigin="https://community-guesser.pages.dev";
let cachedToken;

async function accessToken(env){
  if(cachedToken?.expires>Date.now()+30_000)return cachedToken.value;
  const credentials=JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  if(!credentials.client_email||!credentials.private_key||credentials.project_id!==firebaseConfig.projectId)
    throw new Error("The deletion service account is not configured for this Firebase project.");
  const key=await importPKCS8(credentials.private_key,"RS256");
  const assertion=await new SignJWT({scope:"https://www.googleapis.com/auth/identitytoolkit"})
    .setProtectedHeader({alg:"RS256"})
    .setIssuer(credentials.client_email).setAudience(tokenUrl).setIssuedAt().setExpirationTime("10m").sign(key);
  const response=await fetch(tokenUrl,{method:"POST",body:new URLSearchParams({
    grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion
  }),signal:AbortSignal.timeout(10_000)});
  if(!response.ok)throw new Error("Could not authorize the Firebase deletion service.");
  const {access_token,expires_in}=await response.json();
  if(!access_token||!expires_in)throw new Error("Invalid Firebase service authorization response.");
  cachedToken={value:access_token,expires:Date.now()+expires_in*1000};
  return cachedToken.value;
}

async function firebaseAction(env,method,body){
  return fetch(identityUrl+method,{
    method:"POST",headers:{Authorization:"Bearer "+await accessToken(env),"Content-Type":"application/json"},
    body:JSON.stringify(body),signal:AbortSignal.timeout(10_000)
  });
}

async function sendRecovery(env,email,token){
  const continuation=new URL("/",siteOrigin);
  continuation.searchParams.set("recoverAccount",token);
  const response=await firebaseAction(env,"sendOobCode",{
    requestType:"EMAIL_SIGNIN",email,continueUrl:continuation.href,canHandleCodeInApp:true
  });
  if(!response.ok)throw new DeletionError("The recovery email could not be sent. Please try again.",503);
}

async function removeFirebaseAccount(env,id){
  const response=await firebaseAction(env,"delete",{localId:id});
  if(response.ok)return;
  const result=await response.json().catch(()=>({}));
  // A retry after the login was deleted still needs to finish the D1 cleanup.
  if(result.error?.message!=="USER_NOT_FOUND")throw new Error("Firebase account deletion failed.");
}

export default {
  // This Worker has no public route. Pages calls it through ACCOUNT_DELETION.
  async fetch(request,env){
    if(request.method!=="POST"||new URL(request.url).pathname!=="/request")
      return new Response(null,{status:404});
    try{
      const {id,email,resend}=await request.json();
      if(typeof id!=="string"||!id||id.length>128||typeof email!=="string"||!email.includes("@")||email.length>254)
        return Response.json({error:"Invalid account details."},{status:400});
      const deadline=await scheduleDeletion(env.DB,{id,email},(address,token)=>sendRecovery(env,address,token),{resend:resend===true});
      if(!resend)await retireAccountLobbies(env.DB,id).catch(()=>console.error("The lobby cleanup will be retried."));
      return Response.json({deadline});
    }catch(error){
      if(error instanceof DeletionError)return Response.json({error:error.message},{status:error.status});
      console.error("Could not process account deletion request.");
      return Response.json({error:"Account deletion is temporarily unavailable."},{status:503});
    }
  },
  async scheduled(_controller,env){
    await setupDeletion(env.DB);
    await accessToken(env);
    await env.DB.prepare("INSERT OR REPLACE INTO cg_deletion_worker(id,checked_at) VALUES (1,?)").bind(Date.now()).run();
    await purgeExpiredAccounts(env.DB,id=>removeFirebaseAccount(env,id));
  }
};
