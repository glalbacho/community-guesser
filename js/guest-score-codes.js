const storageKey = "community-guesser-guest-score-v1:";
const lifetime = 24 * 60 * 60 * 1000;
const drafts = new Map();
const memory = new Map();

function read(key) {
  let value;
  try { value = JSON.parse(localStorage.getItem(storageKey + key)); }
  catch (_) { value = memory.get(key); }
  return value?.expiresAt > Date.now() ? value : null;
}

function write(key, value) {
  if (value) memory.set(key, value);
  else memory.delete(key);
  try {
    if (value) localStorage.setItem(storageKey + key, JSON.stringify(value));
    else localStorage.removeItem(storageKey + key);
  } catch (_) { /* The current tab still has a copy. */ }
}

export function guestScoreCode(session) {
  if (drafts.has(session)) return drafts.get(session);
  const key = storageKey + "draft";
  let saved;
  try { saved = JSON.parse(sessionStorage.getItem(key)); } catch (_) {}
  const code = saved?.session === session ? saved.code : crypto.randomUUID();
  drafts.set(session, code);
  try { sessionStorage.setItem(key, JSON.stringify({session, code})); } catch (_) {}
  return code;
}

export function rememberGuestScore(code, expiresAt) {
  write("latest", {code, expiresAt});
}

export function latestGuestScore() {
  return read("latest")?.code || "";
}

export function pendingScoreClaim() {
  return read("pending")?.code || "";
}

export function queueScoreClaim(code) {
  const latest = read("latest");
  write("pending", {code, expiresAt: latest?.code === code ? latest.expiresAt : Date.now() + lifetime});
}

export function clearPendingScoreClaim(code, discardCode = false) {
  if (pendingScoreClaim() === code) write("pending", null);
  if (discardCode && latestGuestScore() === code) write("latest", null);
}
