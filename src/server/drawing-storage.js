export const MAX_DRAWING_BYTES = 256 * 1024;
export const DRAWING_TTL = 2 * 60 * 60 * 1000;
const signature = (bytes, start, text) => [...text].every((letter, i) => bytes[start + i] === letter.charCodeAt(0));
const validDimensions = (width, height) => width > 0 && height > 0 && width <= 1200 && height <= 1200;

function webpDimensions(bytes, view, chunk, length) {
  const start = chunk + 8;
  if (signature(bytes, chunk, "VP8 ") && length > 10 &&
      bytes[start + 3] === 0x9d && bytes[start + 4] === 0x01 && bytes[start + 5] === 0x2a) {
    return [view.getUint16(start + 6, true) & 0x3fff, view.getUint16(start + 8, true) & 0x3fff];
  }
  if (signature(bytes, chunk, "VP8L") && length > 5 && bytes[start] === 0x2f) {
    const dimensions = view.getUint32(start + 1, true);
    return [(dimensions & 0x3fff) + 1, ((dimensions >>> 14) & 0x3fff) + 1];
  }
  return [0, 0];
}

export function validDrawing(bytes, mime) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 30 || bytes.length > MAX_DRAWING_BYTES) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (mime === "image/png") {
    if (bytes.length < 57 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a ||
        view.getUint32(8) !== 13 || !signature(bytes, 12, "IHDR") ||
        !validDimensions(view.getUint32(16), view.getUint32(20))) return false;
    let imageData = false;
    for (let i = 33; i + 12 <= bytes.length;) {
      const length = view.getUint32(i), end = i + 12 + length;
      if (end > bytes.length || signature(bytes, i + 4, "acTL")) return false;
      if (signature(bytes, i + 4, "IDAT")) imageData ||= length > 0;
      if (signature(bytes, i + 4, "IEND")) return imageData && length === 0 && end === bytes.length;
      i = end;
    }
    return false;
  }
  if (mime !== "image/webp" || !signature(bytes, 0, "RIFF") || !signature(bytes, 8, "WEBP") ||
      view.getUint32(4, true) !== bytes.length - 8) return false;
  let offset = 12, width, height, profile = false, alpha = false;
  if (signature(bytes, offset, "VP8X")) {
    // Chromium's canvas includes an ICC profile. Allow static WebP with color
    // and alpha data, but reject animation and metadata chunks.
    const flags = bytes[20];
    if (view.getUint32(16, true) !== 10 || (flags & ~0x30) || (view.getUint32(20, true) >>> 8)) return false;
    width = 1 + (view.getUint32(24, true) & 0xffffff);
    height = 1 + (view.getUint16(27, true) | (bytes[29] << 16));
    if (!validDimensions(width, height)) return false;
    profile = Boolean(flags & 0x20);
    alpha = Boolean(flags & 0x10);
    offset = 30;
  }
  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset + 4, true), end = offset + 8 + length + (length % 2);
    if (!length || end > bytes.length) return false;
    if (profile && signature(bytes, offset, "ICCP")) profile = false;
    else if (alpha && signature(bytes, offset, "ALPH")) alpha = false;
    else {
      const [w, h] = webpDimensions(bytes, view, offset, length);
      return end === bytes.length && !profile && validDimensions(w, h) && (width === undefined || (w === width && h === height));
    }
    offset = end;
  }
  return false;
}

export async function setupDrawingStorage(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS cg_mp_drawings (id TEXT PRIMARY KEY, room TEXT NOT NULL, match_id TEXT NOT NULL, author TEXT NOT NULL, step INTEGER NOT NULL, mime TEXT NOT NULL, bytes BLOB NOT NULL, expires INTEGER NOT NULL)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS cg_mp_drawings_expiry ON cg_mp_drawings(expires)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS cg_mp_drawings_match ON cg_mp_drawings(room,match_id)").run();
}

// These writes precede the room update in the same transactional D1 batch.
export function writeDrawing(db, room, match, version, {id, author, step, mime, bytes}, now) {
  return db.prepare(`INSERT INTO cg_mp_drawings (id,room,match_id,author,step,mime,bytes,expires)
    SELECT ?,code,?,?,?,?,?,? FROM cg_mp_rooms WHERE code=? AND version=?
    ON CONFLICT(id) DO UPDATE SET bytes=excluded.bytes,mime=excluded.mime,expires=excluded.expires`)
    .bind(id, match, author, step, mime, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), now + DRAWING_TTL, room, version);
}

export function drawingMatchStorage(db, room, match, version, expires) {
  const guard = "room=? AND match_id=? AND EXISTS (SELECT 1 FROM cg_mp_rooms WHERE code=? AND version=?)";
  return expires === null
    ? db.prepare("DELETE FROM cg_mp_drawings WHERE " + guard).bind(room, match, room, version)
    : db.prepare("UPDATE cg_mp_drawings SET expires=? WHERE " + guard).bind(expires, room, match, room, version);
}

export async function readDrawing(db, {id, room, match}, now = Date.now()) {
  const row = await db.prepare("SELECT mime,bytes FROM cg_mp_drawings WHERE id=? AND room=? AND match_id=? AND expires>?")
    .bind(id, room, match, now).first();
  if (!row) return null;
  return new Response(new Uint8Array(row.bytes), {headers:{
    "Content-Type":row.mime, "Cache-Control":"private, no-store", "X-Content-Type-Options":"nosniff"
  }});
}

export async function cleanupDrawings(db, now = Date.now()) {
  await db.prepare("DELETE FROM cg_mp_drawings WHERE id IN (SELECT id FROM cg_mp_drawings WHERE expires<=? LIMIT 50)").bind(now).run();
}
