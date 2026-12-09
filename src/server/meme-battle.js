import {EPISODES, secureRandomInt} from "./engine.js";
import {COMMUNITY_FRAME_NUMBERS} from "./frames.js";

const VOTE_MS = 15000;
const FAVORITE_MS = 20000;
const REVIEW_MS = 8000;
export class MemeError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const check = (value, message, status = 400) => { if (!value) throw new MemeError(message, status); };
const players = s => s.players.filter(p => !p.left);
const hasText = draft => draft?.captions.some(text => text.top.trim() || text.bottom.trim());

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = secureRandomInt(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
function randomFrames(episodes, count) {
  return shuffle(episodes.slice()).slice(0, count).map(episode => {
    const list = COMMUNITY_FRAME_NUMBERS[episode];
    return {token: crypto.randomUUID(), episode, frame: list[secureRandomInt(list.length)]};
  });
}
function rerollsLeft(s, id) {
  return s.settings.memeReroll ? s.settings.memeRerollLimit - (s.meme.rerolls?.[id]?.count ?? 0) : 0;
}
function rerollFrames(s, p, input) {
  const m = s.meme;
  check(rerollsLeft(s, p.id) > 0, "No rerolls left this round.", 409);
  const current = assignedFrames(m, p.id);
  check(input.frame === current[0], "These frames have already changed.", 409);
  const rerolls = m.rerolls ??= {};
  const history = rerolls[p.id] ??= {count: 0, previous: []};
  const blocked = new Set([...history.previous, ...current]);
  const episodes = new Set(s.sequence.filter(frame => blocked.has(frame.token)).map(frame => frame.episode));
  const images = randomFrames(EPISODES.filter(episode => !episodes.has(episode)), current.length);
  s.sequence.push(...images);
  history.count++;
  history.previous.push(...current);
  (m.framesByAuthor ??= {})[p.id] = images.map(frame => frame.token);
}
export function beginMemeRound(s, at) {
  const people = players(s), count = s.settings.memeFrames, shared = s.settings.sameMemeFrames;
  const images = randomFrames(EPISODES, count * (shared ? 1 : people.length));
  const framesByAuthor = Object.fromEntries(people.map((p, i) => [
    p.id, images.slice(shared ? 0 : i * count, shared ? count : (i + 1) * count).map(frame => frame.token)
  ]));
  s.sequence.push(...images);
  s.meme = {
    id: crypto.randomUUID(), number: (s.meme?.number || 0) + 1, phase: "create", startsAt: at + 3000,
    endsAt: at + 3000 + s.settings.captionTime * 1000, framesByAuthor, drafts: {}, submitted: [],
    entries: [], ballots: {}, favorites: {}
  };
}
function assignedFrames(m, author) {
  return m.framesByAuthor?.[author] || m.frames?.map(frame => frame.token) || [];
}
function entryFrames(m, entry) {
  return entry.frames || assignedFrames(m, entry.author);
}
function visibleEntries(m) {
  if (m.phase === "create") return [];
  if (m.phase === "vote") return m.entries.slice(m.presented ?? 0, (m.presented ?? 0) + 1);
  return m.entries;
}
function review(s, at) {
  const m = s.meme, eligible = players(s);
  const roundPlayers = m.framesByAuthor ? Object.keys(m.framesByAuthor) : eligible.map(p => p.id);
  const entries = m.entries.map(entry => {
    const voters = eligible.filter(p => p.id !== entry.author);
    const total = voters.reduce((sum, p) => sum + (m.ballots[p.id]?.[entry.id] ?? 0), 0);
    const owner = eligible.find(p => p.id === entry.author);
    const points = owner && voters.length ? Math.round(1000 * total / voters.length) : 0;
    if (owner) owner.score += points;
    const favorites = Object.values(m.favorites).filter(id => id === entry.id).length;
    const unanimous = Boolean(owner) && roundPlayers.length >= 5 &&
      roundPlayers.every(id => id === entry.author || m.ballots[id]?.[entry.id] === 1);
    return {...entry, frames: entryFrames(m, entry), points, favorites, unanimous};
  });
  m.entries = entries;
  m.phase = "review";
  m.startsAt = at;
  m.endsAt = at + REVIEW_MS;
  (s.memeResults ??= []).push({number: m.number, entries});
}
function voting(s, at) {
  const m = s.meme;
  m.entries = shuffle(players(s).filter(p => hasText(m.drafts[p.id])).map(p => ({
    id: crypto.randomUUID(), author: p.id, frames: assignedFrames(m, p.id), ...m.drafts[p.id]
  })));
  m.favorites ??= {};
  if (!m.entries.length) return review(s, at);
  m.phase = "vote";
  m.presented = 0;
  m.startsAt = at;
  m.endsAt = at + VOTE_MS;
}
function allVotesSubmitted(s) {
  const m = s.meme;
  if (m.phase === "vote") {
    const entry = m.entries[m.presented];
    const voters = players(s).filter(p => p.id !== entry.author);
    return voters.length > 0 && voters.every(p => m.ballots[p.id]?.[entry.id] !== undefined);
  }
  if (m.phase === "favorite") {
    const voters = players(s).filter(p => m.entries.some(entry => entry.author !== p.id));
    return voters.length > 0 && voters.every(p => m.favorites?.[p.id]);
  }
  return false;
}
export function tickMeme(s, at, finish) {
  const m = s.meme;
  if (!m) return false;
  // A room saved before sequential presentation may still have a bulk ballot open.
  if (m.phase === "vote" && m.presented === undefined) {
    m.presented = 0;
    m.favorites = {};
    m.startsAt = at;
    m.endsAt = at + VOTE_MS;
    return true;
  }
  if (m.phase === "create") {
    const allReady = at >= m.startsAt && players(s).every(p => m.submitted.includes(p.id));
    if (at < m.endsAt && !allReady) return false;
    voting(s, at);
    return true;
  }
  let changed = false;
  while (at >= m.endsAt || allVotesSubmitted(s)) {
    changed = true;
    const next = Math.min(at, m.endsAt);
    if (m.phase === "vote") {
      m.presented++;
      m.startsAt = next;
      if (m.presented === m.entries.length) {
        m.phase = "favorite";
        m.endsAt = next + FAVORITE_MS;
      } else {
        m.endsAt = next + VOTE_MS;
      }
    } else if (m.phase === "favorite") {
      review(s, next);
    } else {
      if (m.number >= s.settings.memeRounds) finish(s, at);
      else beginMemeRound(s, at);
      break;
    }
  }
  return changed;
}
function draftFrom(input, count) {
  check(["impact", "bars"].includes(input.style), "Choose a valid caption style.");
  check(Array.isArray(input.captions) && input.captions.length === count, "Add captions for each panel.");
  const captions = input.captions.map(text => {
    check(text && typeof text.top === "string" && typeof text.bottom === "string" &&
      text.top.length <= 180 && text.bottom.length <= 180, "Each caption can contain at most 180 characters.");
    return {top: text.top, bottom: text.bottom};
  });
  return {captions, style: input.style};
}
export function memeAction(s, p, input, at) {
  const m = s.meme;
  check(s.phase === "playing" && m, "The meme game is not running.", 409);
  check(input.match === s.match && input.round === m.id, "That meme round has already ended.", 409);
  if (["meme-draft", "meme-submit", "meme-reroll"].includes(input.action)) {
    check(m.phase === "create" && at >= m.startsAt && at < m.endsAt, "The creation time has ended.", 409);
    check(!m.submitted.includes(p.id), "Your meme is already submitted.", 409);
    if (input.action === "meme-reroll") { rerollFrames(s, p, input); return; }
    const draft = draftFrom(input, s.settings.memeFrames);
    if (input.action === "meme-submit") check(hasText(draft), "Add at least one caption before submitting.");
    m.drafts[p.id] = draft;
    if (input.action === "meme-submit") m.submitted.push(p.id);
    return;
  }
  const favorite = input.action === "meme-favorite";
  check(m.phase === (favorite ? "favorite" : "vote") && at < m.endsAt, "This voting window has ended.", 409);
  const entry = visibleEntries(m).find(entry => entry.id === input.meme);
  check(entry, "That meme is unavailable in this voting window.", 409);
  check(entry.author !== p.id, "You cannot vote for your own meme.", 403);
  if (favorite) {
    check(!Object.hasOwn(m.favorites, p.id), "Your favorite is already submitted.", 409);
    m.favorites[p.id] = entry.id;
  } else {
    check([-1, 0, 1].includes(input.value), "Choose Like, Neutral or Dislike.");
    const ballot = m.ballots[p.id] ??= {};
    check(!Object.hasOwn(ballot, entry.id), "You already rated this meme.", 409);
    ballot[entry.id] = input.value;
  }
}
export function allowedMemeFrame(s, p, token) {
  const m = s.meme;
  if (!m) return false;
  if (m.phase === "create" && assignedFrames(m, p.id).includes(token)) return true;
  if (visibleEntries(m).some(entry => entryFrames(m, entry).includes(token))) return true;
  return s.phase === "finished" && (s.memeResults || []).some(round => round.entries.some(entry => entry.frames.includes(token)));
}
export function publicMeme(s, p, frameLink) {
  const m = s.meme;
  if (!m) return null;
  function publicEntry(entry, reveal, number = m.number) {
    return {id: entry.id, captions: entry.captions, style: entry.style, mine: entry.author === p.id,
      frames: entryFrames(m, entry).map(frameLink),
      ...(reveal ? {round: number, author: s.players.find(p => p.id === entry.author)?.name || "Player",
        points: entry.points ?? m.points?.[entry.id] ?? 0, favorites: entry.favorites ?? 0} : {})};
  }
  const reveal = m.phase === "review";
  const favorites = s.phase === "finished" ? (s.memeResults || []).flatMap(round =>
    round.entries.filter(entry => entry.favorites > 0).map(entry => publicEntry(entry, true, round.number))) : [];
  const best = Math.max(0, ...favorites.map(entry => entry.favorites));
  const rounds = s.phase === "finished" ? (s.memeResults || []).map(({number, entries}) => {
    const top = Math.max(...entries.map(entry => entry.points));
    return {number, winners: entries.filter(entry => entry.points === top).map(entry => ({author: s.players.find(p => p.id === entry.author)?.name || "Player", points: entry.points}))};
  }) : [];
  return {
    id: m.id, number: m.number, total: s.settings.memeRounds, phase: m.phase, startsAt: m.startsAt, endsAt: m.endsAt,
    rerollsLeft: rerollsLeft(s, p.id),
    frames: m.phase === "create" ? assignedFrames(m, p.id).map(frameLink) : [],
    own: m.drafts[p.id] || {captions: Array.from({length: s.settings.memeFrames}, () => ({top: "", bottom: ""})), style: "impact"},
    submitted: m.submitted.includes(p.id), submittedCount: players(s).filter(p => m.submitted.includes(p.id)).length,
    playerCount: players(s).length, presented: (m.presented ?? 0) + 1, entryCount: m.entries.length,
    votes: m.ballots[p.id] || {}, favorite: m.favorites?.[p.id] || null,
    entries: visibleEntries(m).map(entry => publicEntry(entry, reveal)),
    awards: favorites.filter(entry => entry.favorites === best), rounds
  };
}
