import test from "node:test";
import assert from "node:assert/strict";
import {CHARACTERS, ADJECTIVES, randomNickname} from "../src/server/nicknames.js";

test("Weighted draws give every character exactly its configured share", () => {
  const total = CHARACTERS.reduce((sum, [, weight]) => sum + weight, 0);
  const counts = new Map();
  for (let ticket = 0; ticket < total; ticket++) {
    let draw = 0;
    const name = randomNickname([], limit => draw++ === 0 ? ticket : 0);
    const character = name.slice(ADJECTIVES[0].length + 1);
    counts.set(character, (counts.get(character) || 0) + 1);
  }
  for (const [character, weight] of CHARACTERS) assert.equal(counts.get(character), weight);
  assert.ok(counts.get("Jeffrey Winger") > counts.get("Magnitude"));
  assert.ok(counts.get("Magnitude") > counts.get("Todd Jacobson"));
  assert.ok(counts.get("Koogler") > counts.get("Cornelius Hawthorne"));
});

test("Names fit intact and collision fallback ignores case", () => {
  for (const [character] of CHARACTERS) for (const adjective of ADJECTIVES) {
    assert.match(adjective + " " + character + " 8", /^[\p{L}\p{N} _.-]{1,40}$/u);
  }
  const first = randomNickname([], () => 0);
  assert.equal(first, "Wobbly Jeffrey Winger");
  assert.equal(randomNickname([first.toUpperCase(), first + " 2"], () => 0), first + " 3");
});
