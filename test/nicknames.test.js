import test from "node:test";
import assert from "node:assert/strict";
import {CHARACTERS, GAG_TEMPLATES, HECTOR, MAX_NICKNAME_LENGTH, nameVariants, randomNickname} from "../src/server/nicknames.js";

function draws(...values) {
  let next = 0;
  return limit => {
    const value = values[next++];
    assert.ok(Number.isInteger(value) && value >= 0 && value < limit, `Invalid test draw ${value} for ${limit}`);
    return value;
  };
}
const ticketFor = character => CHARACTERS.slice(0, CHARACTERS.findIndex(([name]) => name === character)).reduce((sum, [, weight]) => sum + weight, 0);

test("Separate variant draws preserve character weights and the late main-cast tier", () => {
  const total = CHARACTERS.reduce((sum, [, weight]) => sum + weight, 0);
  const counts = new Map();
  for (let ticket = 0; ticket < total; ticket++) {
    const hector = ticket >= ticketFor(HECTOR);
    const name = randomNickname([], draws(ticket, 99, hector ? 99 : 0, 0));
    const character = name.replace(" - Streets Ahead", "");
    counts.set(character, (counts.get(character) || 0) + 1);
  }
  for (const [character, weight] of CHARACTERS) assert.equal(counts.get(nameVariants(character).at(-1)[0]), weight);
  const weights = new Map(CHARACTERS);
  for (const character of ["Frankie Dart", "Elroy Patashnik", "Buzz Hickey"]) {
    assert.ok(weights.get(character) < weights.get("Pierce Hawthorne"));
    for (const [name, weight] of CHARACTERS.slice(9)) {
      if (!["Frankie Dart", "Elroy Patashnik", "Buzz Hickey"].includes(name)) assert.ok(weights.get(character) > weight);
    }
  }
});

test("Only the 21 approved gag templates are used, including the corrected darkest timeline", () => {
  assert.deepEqual(GAG_TEMPLATES.map(([id]) => id), [1,2,3,4,5,6,7,8,9,11,12,13,15,16,17,19,20,22,24,28,30]);
  assert.equal(GAG_TEMPLATES.find(([id]) => id === 6)[1], "{name} in the Darkest Timeline");
  for (let i = 0; i < GAG_TEMPLATES.length; i++) {
    assert.equal(randomNickname([], draws(0, 0, i)), GAG_TEMPLATES[i][1].replace("{name}", "Jeff"));
  }
});

test("Every full name and gag fits intact, and duplicate names are handled case-insensitively", () => {
  for (const [character] of CHARACTERS) for (const [variant] of nameVariants(character)) for (const [, template] of GAG_TEMPLATES) {
    const name = template.replace("{name}", variant) + " 8";
    assert.ok(name.length <= MAX_NICKNAME_LENGTH, name);
    assert.match(name, /^[\p{L}\p{N} _.'-]+$/u);
    assert.ok(!name.includes("{name}"));
  }
  const first = randomNickname([], () => 0);
  assert.equal(first, "Jeff - Streets Ahead");
  assert.equal(randomNickname([first.toUpperCase(), first + " 2"], () => 0), first + " 3");
  const longestDraw = randomNickname([], limit => limit - 1);
  assert.equal(longestDraw, HECTOR + " the Ass Crack Bandit");
});

test("Jeff's displayed name is an independent 65/25/10 draw", () => {
  const counts = new Map();
  for (let ticket = 0; ticket < 100; ticket++) {
    const name = randomNickname([], draws(0, ticket, 0));
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  assert.equal(counts.get("Jeff - Streets Ahead"), 65);
  assert.equal(counts.get("Jeff Winger - Streets Ahead"), 25);
  assert.equal(counts.get("Jeffrey Winger - Streets Ahead"), 10);
});

test("Abed's first name is more likely than his full name", () => {
  const counts = new Map();
  for (let ticket = 0; ticket < 100; ticket++) {
    const name = randomNickname([], draws(ticketFor("Abed Nadir"), ticket, 0));
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  assert.equal(counts.get("Abed - Streets Ahead"), 70);
  assert.equal(counts.get("Abed Nadir - Streets Ahead"), 30);
});

test("Hector keeps his whole name and appears without a gag 70 percent of the time", () => {
  const counts = new Map();
  for (let ticket = 0; ticket < 100; ticket++) {
    const name = randomNickname([], draws(ticketFor(HECTOR), 0, ticket, 0));
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  assert.equal(counts.get(HECTOR), 70);
  assert.equal(counts.get(HECTOR + " - Streets Ahead"), 30);
  assert.equal(counts.size, 2);
});
