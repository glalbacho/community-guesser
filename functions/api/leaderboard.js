import {boundedBody} from "../../src/server/request-body.js";
import {rateLimit} from "../../src/server/rate-limit.js";
// Verified website-wide high scores. The client never supplies an authoritative score.
import { load, setup as setupGame, json } from "../../src/server/engine.js";
import {AccountError} from "../../src/server/accounts.js";
import {profileLink, rankingIdentity, setupLeaderboard} from "../../src/server/rankings-db.js";
import {existingRankingClaim, prepareRankingClaim, rankingClaimHash} from "../../src/server/ranking-claims.js";
import {visibleProfile} from "../../src/server/deletion-state.js";
import {profileSlugsById} from "../../src/server/profile-routes.js";
import {preserveRankedHighScores, setupPersonalHighScores} from "../../src/server/personal-high-scores.js";

const allowedMode=mode=>typeof mode==="string"&&(
  /^classic:(easy|normal|hard|impossible)$/.test(mode)||
  /^challenge:(endTags|endTagPairs|episodeGroups|four|timeline|episodeTimeline|progressive)$/.test(mode)
);
const visibleEntry=visibleProfile("cg_leaderboard.profile_id");
async function getBoard(db,mode){
  const rows=await db.prepare("SELECT id,name,score,profile_id FROM cg_leaderboard WHERE mode=? AND "+visibleEntry+" ORDER BY score DESC,created_at ASC,id ASC LIMIT 3").bind(mode).all();
  return rows.results||[];
}
const publicRow=(row,slugs)=>({name:row.name,score:row.score,...profileLink(row,slugs)});
async function publicRows(db,rows){
  const slugs=await profileSlugsById(db,rows.map(row=>row.profile_id));
  return rows.map(row=>publicRow(row,slugs));
}
export async function onRequest({request,env}){
  if(!env.DB)return json({error:"Cloudflare D1 not configured. Bind a D1 database as DB."},503);
  if(!["GET","POST"].includes(request.method))return json({error:"Method not allowed."},405);
  try{
    const limit=await rateLimit(env.DB,request,request.method==="POST"?"score-post":"score-read",
      request.method==="POST"?12:240,300);
    if(limit)return limit;
    await setupLeaderboard(env.DB);
    if(request.method==="GET"){
      const q=new URL(request.url).searchParams;
      if(q.get("catalog")==="1"){
        const rows=await env.DB.prepare(
          "SELECT mode,name,score,profile_id FROM cg_leaderboard WHERE "+visibleEntry+" ORDER BY mode ASC,score DESC,created_at ASC,id ASC LIMIT 1500"
        ).all();
        const grouped=new Map();
        for(const e of rows.results||[]){
          if(!allowedMode(e.mode))continue;
          if(!grouped.has(e.mode))grouped.set(e.mode,[]);
          if(grouped.get(e.mode).length<3)grouped.get(e.mode).push(e);
        }
        const slugs=await profileSlugsById(env.DB,[...grouped.values()].flat().map(row=>row.profile_id));
        return json({boards:Array.from(grouped,([mode,entries])=>({mode,entries:entries.map(row=>publicRow(row,slugs))}))});
      }
      const mode=q.get("mode");
      if(!allowedMode(mode))return json({error:"Invalid mode."},400);
      const sessionId=q.get("session");
      const found=sessionId?await load(env.DB,sessionId):null;
      return json({entries:await publicRows(env.DB,await getBoard(env.DB,mode)),
        submitted:found?.mode===mode&&found.submitted===1});
    }
    const body=await boundedBody(request, 2048);
    if(!body)return json({error:"Request too large."},413);
    let input;
    try{input=JSON.parse(new TextDecoder().decode(body));}catch(_){return json({error:"Invalid JSON."},400);}
    if(!input||!allowedMode(input.mode))return json({error:"Invalid mode."},400);
    const {name,profileId}=await rankingIdentity(env.DB,request,input.name);
    const hash=!profileId&&input.claimCode!==undefined?await rankingClaimHash(input.claimCode):null;
    await setupGame(env.DB);
    const session=await load(env.DB,input.session);
    if(!session||session.mode!==input.mode||!session.state.finished)
      return json({error:"A completed, server-verified game is required."},403);
    const submitted=async()=>json({error:"This result has already been submitted.",submitted:true,
      entries:await publicRows(env.DB,await getBoard(env.DB,input.mode)),...await existingRankingClaim(env.DB,hash,session.id)},409);
    if(session.submitted)return await submitted();
    const score=session.state.score;
    if(!Number.isInteger(score)||score<1||score>100000)
      return json({error:"At least 1 verified point is required."},400);
    const createdAt=Date.now();
    const {statements,receipt}=await prepareRankingClaim(env.DB,hash,session.id,input.mode,score,createdAt);
    await setupPersonalHighScores(env.DB);
    // Keep insertion, the session claim, the guest receipt and the Top 3 cutoff in one transaction.
    const [inserted]=await env.DB.batch([
      env.DB.prepare(`INSERT INTO cg_leaderboard (mode,name,score,created_at,profile_id)
        SELECT ?,?,?,?,? FROM cg_sessions WHERE id=? AND version=? AND submitted=0
        AND (? IS NULL OR `+visibleProfile("?")+`)
        AND (SELECT COUNT(*) FROM cg_leaderboard WHERE mode=? AND score>=? AND `+visibleEntry+`)<3`)
        .bind(input.mode,name,score,createdAt,profileId,session.id,session.version,profileId,profileId,input.mode,score),
      env.DB.prepare("UPDATE cg_sessions SET submitted=1 WHERE id=? AND version=? AND submitted=0 AND changes()=1")
        .bind(session.id,session.version),
      ...statements,
      preserveRankedHighScores(env.DB,input.mode),
      env.DB.prepare("DELETE FROM cg_leaderboard WHERE mode=? AND "+visibleEntry+
        " AND id NOT IN (SELECT id FROM cg_leaderboard WHERE mode=? AND "+visibleEntry+" ORDER BY score DESC,created_at ASC,id ASC LIMIT 3)")
        .bind(input.mode,input.mode)
    ]);
    const entries=await publicRows(env.DB,await getBoard(env.DB,input.mode));
    if(inserted.meta?.changes!==1){
      const current=await load(env.DB,input.session);
      if(current?.submitted)return await submitted();
      return json({error:"This result is not in the website Top 3.",accepted:false,entries},409);
    }
    return json({accepted:true,score,entries,...receipt},201);
  }catch(error){
    if(error instanceof AccountError)return json({error:error.message},error.status);
    console.error("Leaderboard error",error);
    return json({error:"Website leaderboard temporarily unavailable."},503);
  }
}
