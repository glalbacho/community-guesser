import {secureRandomInt} from "./engine.js";

const LOAD_GRACE_MS = 15000;

export function startClock(s, players) {
  const previous = players.findIndex(p => p.id === s.clockStarter);
  const starter = players[previous < 0 ? secureRandomInt(2) : 1 - previous];
  const opponent = players.find(p => p !== starter);
  const {clockTime, clockStartBonus} = s.settings;
  s.clockStarter = starter.id;
  s.clock = {
    order: [starter.id, opponent.id],
    remaining: [(clockTime + clockStartBonus) * 1000, clockTime * 1000],
    turn: 0,
    startedAt: null,
    deadline: s.startsAt + LOAD_GRACE_MS
  };
}

export const clockPlayer = clock => clock.order[clock.turn % 2];
export const clockFrameIndex = s => s.settings.clockSameFrame ? Math.floor(s.clock.turn / 2) : s.clock.turn;
export const clockCanWatch = s => !s.settings.clockSameFrame && s.settings.clockWatch;

export function startClockTurn(clock, at) {
  clock.startedAt = at;
  clock.deadline = at + clock.remaining[clock.turn % 2];
}

export function completeClockTurn(clock, at) {
  const side = clock.turn % 2;
  clock.remaining[side] = clock.deadline - at;
  if (clock.remaining[side] > 0 && clock.remaining[side] < 5000) {
    (clock.reachedLowTime ??= [false,false])[side] = true;
  }
  clock.turn++;
  clock.startedAt = null;
  clock.deadline = at + LOAD_GRACE_MS;
}

export function clockWinnerReachedLowTime(clock, id, at) {
  const side = clock.order.indexOf(id);
  if (side < 0) return false;
  const remaining = clock.startedAt !== null && clock.turn % 2 === side ? clock.deadline - at : clock.remaining[side];
  return clock.reachedLowTime?.[side] || remaining > 0 && remaining < 5000;
}

export function expireClock(s, at) {
  const clock = s.clock;
  if (at < clock.deadline) return false;
  const loser = clock.turn % 2;
  const reason = clock.startedAt === null ? "loading" : "timeout";
  clock.remaining[loser] = 0;
  clock.reason = reason;
  s.phase = "finished";
  s.finishedAt = clock.deadline;
  s.winners = [clock.order[1 - loser]];
  return true;
}

export function publicClock(s) {
  if (!s.clock) return null;
  const {order, turn, remaining, startedAt, deadline, lastGuess, reason} = s.clock;
  return {order, turn, remaining, startedAt, deadline, reason,
    ...(clockCanWatch(s) && lastGuess ? {lastGuess} : {})};
}
