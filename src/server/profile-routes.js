import {oncePerDatabase} from "./schema.js";
import {visibleAccount} from "./deletion-state.js";

export const isPublicProfileId = value => typeof value === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);

const routeKey = name => name.normalize("NFC").toLowerCase().normalize("NFC");
const profileRouteColumns = "cg_profiles.account_id,cg_profiles.public_id,cg_profiles.nickname,cg_profiles.favorite_episode,cg_profiles.least_favorite_episode,cg_profiles.favorite_character,cg_profiles.share_stats";
const visible = visibleAccount("cg_profiles.account_id");

export const setupProfileRoutes = oncePerDatabase(async db => {
  await db.prepare(`CREATE TABLE IF NOT EXISTS cg_profile_routes (
    route_key TEXT PRIMARY KEY NOT NULL,
    account_id TEXT NOT NULL,
    name_key TEXT NOT NULL,
    suffix TEXT NOT NULL,
    UNIQUE(account_id,name_key)
  ) WITHOUT ROWID`).run();
});

async function findCurrentRoutes(db,profiles) {
  const {results}=await db.prepare(`SELECT route.account_id,route.suffix
    FROM cg_profile_routes route JOIN json_each(?) profile
    ON route.account_id=json_extract(profile.value,'$.id') AND route.name_key=json_extract(profile.value,'$.name')`)
    .bind(JSON.stringify(profiles)).all();
  return new Map(results.map(row=>[row.account_id,row.suffix]));
}

export async function withProfileSlugs(db,profiles) {
  if(!profiles.length)return profiles;
  await setupProfileRoutes(db);
  const requested=profiles.map(profile=>({
    id:profile.account_id,name:routeKey(profile.nickname),publicId:profile.public_id
  }));
  let routes=await findCurrentRoutes(db,requested);
  const missing=requested.filter(profile=>!routes.has(profile.id));
  if(missing.length){
    const insert=(entries,suffix)=>db.prepare(`INSERT OR IGNORE INTO cg_profile_routes(route_key,account_id,name_key,suffix)
      SELECT json_extract(value,'$.name')||json_extract(value,'$.suffix'),
        json_extract(value,'$.id'),json_extract(value,'$.name'),json_extract(value,'$.suffix')
      FROM json_each(?)`).bind(JSON.stringify(entries.map(profile=>({...profile,suffix:suffix(profile)}))));
    // Reserve the first name, then disambiguate any collisions with a stable suffix.
    // UUID-shaped nicknames need a suffix so existing UUID links remain unambiguous.
    await db.batch([
      insert(missing.filter(profile=>!isPublicProfileId(profile.name)),()=>""),
      insert(missing,profile=>"~"+profile.publicId.slice(0,8)),
      insert(missing,profile=>"~"+profile.publicId)
    ]);
    routes=await findCurrentRoutes(db,requested);
  }
  return profiles.map(profile=>({...profile,
    profile_slug:routes.has(profile.account_id)?profile.nickname+routes.get(profile.account_id):profile.public_id
  }));
}

export async function profileSlugsById(db,ids) {
  const publicIds=[...new Set(ids.filter(Boolean))];
  if(!publicIds.length)return new Map();
  const {results}=await db.prepare(`SELECT account_id,nickname,public_id FROM cg_profiles
    WHERE public_id IN (SELECT value FROM json_each(?)) AND `+visible).bind(JSON.stringify(publicIds)).all();
  const named=await withProfileSlugs(db,results);
  return new Map(named.map(row=>[row.public_id,row.profile_slug]));
}

export async function resolvePublicProfile(db,reference) {
  if(typeof reference!=="string"||!reference||reference.length>101)return null;
  if(isPublicProfileId(reference)){
    return db.prepare("SELECT "+profileRouteColumns+" FROM cg_profiles WHERE public_id=? AND "+visible)
      .bind(reference.toLowerCase()).first();
  }
  const key=routeKey(reference);
  const mapped=await db.prepare(`SELECT `+profileRouteColumns+", "+visible+` AS visible
    FROM cg_profile_routes JOIN cg_profiles USING(account_id) WHERE route_key=?`).bind(key).first();
  if(mapped)return mapped.visible?mapped:null;
  // Existing profiles can be opened by nickname even before any list visits allocate their route.
  return db.prepare("SELECT "+profileRouteColumns+` FROM cg_profiles WHERE nickname=? COLLATE NOCASE
    AND public_id IS NOT NULL AND `+visible+" ORDER BY rowid LIMIT 1").bind(reference).first();
}
