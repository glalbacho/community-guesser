// Lightweight abuse guard for the existing free Cloudflare D1 database.
// No account, cookie or additional Cloudflare binding is required.
// Only short-lived pseudonymous hashes are stored, never raw IP addresses.
const pollCreditsByDatabase=new WeakMap();
const POLL_RESERVATION=5;
const MAX_CACHED_BUCKETS=4096;

export async function rateLimit(db,request,category,maxRequests,windowSeconds=300,pollDatabase) {
  const ip=request.headers.get("CF-Connecting-IP");
  // Never put all local/preview visitors into a shared "unknown" IP bucket.
  if(!ip)return null;
  return rateLimitIdentity(db,category,"ip:"+ip,maxRequests,windowSeconds,pollDatabase);
}
export async function rateLimitSession(db,category,session,maxRequests,windowSeconds=300,pollDatabase) {
  if(typeof session!=="string"||!/^[0-9a-f-]{36}$/i.test(session))
    return new Response("Invalid session",{status:404});
  return rateLimitIdentity(db,category,"session:"+session,maxRequests,windowSeconds,pollDatabase);
}

function pollCredits(database){
  if(!database)return null;
  let credits=pollCreditsByDatabase.get(database);
  if(!credits){
    credits=new Map();
    pollCreditsByDatabase.set(database,credits);
  }
  return credits;
}

async function reserve(db,key,expiresAt,maxRequests,amount){
  const {meta}=await db.prepare(
    `INSERT INTO cg_rate_buckets (bucket_key,hits,expires_at) VALUES (?,?,?)
     ON CONFLICT(bucket_key) DO UPDATE SET hits=hits+excluded.hits WHERE hits<=?`
  ).bind(key,amount,expiresAt,maxRequests-amount).run();
  return meta.changes>0;
}

export async function rateLimitIdentity(db,category,identity,maxRequests,windowSeconds,pollDatabase) {
  const started=Math.floor(Date.now()/(windowSeconds*1000));
  const input=new TextEncoder().encode(category+"|"+identity+"|"+started);
  const digest=await crypto.subtle.digest("SHA-256",input);
  const fingerprint=Array.from(new Uint8Array(digest).slice(0,20))
    .map(byte=>byte.toString(16).padStart(2,"0")).join("");
  const key=category+":"+fingerprint;
  const credits=pollCredits(pollDatabase);
  const remaining=credits?.get(key);
  if(remaining){
    if(remaining===1)credits.delete(key);
    else credits.set(key,remaining-1);
    return null;
  }

  await db.prepare("CREATE TABLE IF NOT EXISTS cg_rate_buckets (bucket_key TEXT PRIMARY KEY,hits INTEGER NOT NULL,expires_at INTEGER NOT NULL)").run();
  const expiresAt=(started+1)*windowSeconds;
  let amount=credits?Math.min(POLL_RESERVATION,maxRequests):1;
  let allowed=await reserve(db,key,expiresAt,maxRequests,amount);
  if(!allowed&&amount>1){
    // A previous isolate or version can leave fewer than a full reservation.
    amount=1;
    allowed=await reserve(db,key,expiresAt,maxRequests,amount);
  }
  if(allowed&&amount>1){
    // Every local credit has already been charged to the global D1 limit.
    // Credits lost when an isolate is recycled can only tighten that limit.
    if(!credits.has(key)&&credits.size>=MAX_CACHED_BUCKETS)credits.delete(credits.keys().next().value);
    credits.set(key,(credits.get(key)||0)+amount-1);
  }
  if(crypto.getRandomValues(new Uint32Array(1))[0]%1000<15){
    // Opportunistic cleanup, bounded to avoid large delete transactions.
    try {
      await db.prepare("DELETE FROM cg_rate_buckets WHERE bucket_key IN (SELECT bucket_key FROM cg_rate_buckets WHERE expires_at<? LIMIT 100)")
        .bind(Math.floor(Date.now()/1000)-windowSeconds).run();
    } catch(_){ /* Cleanup is best effort. */ }
  }
  if(allowed)return null;
  const wait=Math.max(1,expiresAt-Math.floor(Date.now()/1000));
  return new Response(JSON.stringify({error:"Too many requests. Please try again shortly."}),{
    status:429,headers:{"content-type":"application/json; charset=utf-8",
      "cache-control":"no-store","retry-after":String(wait)}
  });
}
