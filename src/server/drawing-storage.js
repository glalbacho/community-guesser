const MAX_BYTES=256*1024;
const TTL=2*60*60*1000;
export async function setupDrawingStorage(db){
  await db.prepare("CREATE TABLE IF NOT EXISTS cg_mp_drawings (id TEXT PRIMARY KEY, room TEXT NOT NULL, match_id TEXT NOT NULL, author TEXT NOT NULL, step INTEGER NOT NULL, mime TEXT NOT NULL, bytes BLOB NOT NULL, expires INTEGER NOT NULL)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS cg_mp_drawings_expiry ON cg_mp_drawings(expires)").run();
}
export async function storeDrawing(db,{room,match,author,step,bytes,mime},now=Date.now()){
  if(!(bytes instanceof Uint8Array)||bytes.length<12||bytes.length>MAX_BYTES)throw new Error("Invalid drawing size");
  const png=bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10;
  const webp=String.fromCharCode(...bytes.slice(0,4))==="RIFF"&&String.fromCharCode(...bytes.slice(8,12))==="WEBP";
  if(!((mime==="image/png"&&png)||(mime==="image/webp"&&webp)))throw new Error("Invalid drawing format");
  if(!Number.isInteger(step)||step<0||step>10)throw new Error("Invalid drawing step");
  const id=crypto.randomUUID();
  await db.prepare("INSERT INTO cg_mp_drawings (id,room,match_id,author,step,mime,bytes,expires) VALUES (?,?,?,?,?,?,?,?)").bind(id,room,match,author,step,mime,bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),now+TTL).run();
  return id;
}
// Call only after checking the authenticated player's current task or review access.
export async function readDrawing(db,{id,room,match},now=Date.now()){
  const row=await db.prepare("SELECT mime,bytes FROM cg_mp_drawings WHERE id=? AND room=? AND match_id=? AND expires>?").bind(id,room,match,now).first();
  if(!row)return null;
  return new Response(new Uint8Array(row.bytes),{headers:{"Content-Type":row.mime,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
}
export async function cleanupDrawings(db,now=Date.now()){
  await db.prepare("DELETE FROM cg_mp_drawings WHERE id IN (SELECT id FROM cg_mp_drawings WHERE expires<=? LIMIT 50)").bind(now).run();
}
