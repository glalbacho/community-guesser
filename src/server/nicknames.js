import {secureRandomInt} from "./engine.js";

import {CHARACTERS} from "../characters.js";

export {CHARACTERS};

export const MAX_NICKNAME_LENGTH = 64;

export function normalizeNickname(value) {
  const name = typeof value === "string" ? value.normalize("NFC").trim().replace(/\s+/g, " ") : "";
  return name.length <= MAX_NICKNAME_LENGTH && /^[\p{L}\p{N} _.'-]+$/u.test(name) ? name : "";
}
export const HECTOR = "Hector The Well-Endowed";

// User-approved running-gag templates; IDs retain the review-list numbering.
export const GAG_TEMPLATES = [
  [
    1,
    "{name} - Streets Ahead"
  ],
  [
    2,
    "{name} - Streets Behind"
  ],
  [
    3,
    "One Man Party {name}"
  ],
  [
    4,
    "My Name Is {name}"
  ],
  [
    5,
    "Evil {name}"
  ],
  [
    6,
    "{name} in the Darkest Timeline"
  ],
  [
    7,
    "{name} - Cool Cool Cool"
  ],
  [
    8,
    "Pop Pop {name}"
  ],
  [
    9,
    "{name} in the Morning"
  ],
  [
    11,
    "El Tigre {name}"
  ],
  [
    12,
    "Level 7 Susceptible {name}"
  ],
  [
    13,
    "Five-Star {name}"
  ],
  [
    15,
    "Bear Down {name}"
  ],
  [
    16,
    "Fat Dog {name}"
  ],
  [
    17,
    "{name} - Jesus Wept"
  ],
  [
    19,
    "{name} - That's Nice"
  ],
  [
    20,
    "{name} - Crisis Alert"
  ],
  [
    22,
    "{name} the Well-Endowed"
  ],
  [
    24,
    "{name} the Truest Repairman"
  ],
  [
    28,
    "Kickpuncher {name}"
  ],
  [
    30,
    "{name} the Ass Crack Bandit"
  ]
];

// Character identity and displayed name are separate draws. A character with
// more spelling variants therefore has no extra chance of being selected.
const specialVariants = {
  "Jeffrey Winger": [["Jeff", 65], ["Jeff Winger", 25], ["Jeffrey Winger", 10]],
  "Ben Chang": [["Ben", 60], ["Chang", 25], ["Ben Chang", 10], ["Senor Chang", 5]],
  "Dean Pelton": [["Craig", 60], ["Dean", 25], ["Dean Pelton", 15]],
  "Leonard": [["Leonard", 80], ["Leonard Briggs", 10], ["Leonard Rodriguez", 10]],
  "Star-Burns": [["Alex", 65], ["Star-Burns", 25], ["Alex Osbourne", 10]],
  "Buzz Hickey": [["Buzz", 70], ["Hickey", 15], ["Buzz Hickey", 15]],
  "Officer Cackowski": [["Cackowski", 70], ["Officer Cackowski", 30]],
  "Dean Spreck": [["Spreck", 70], ["Dean Spreck", 30]],
  "Vice Dean Laybourne": [["Robert", 70], ["Vice Dean Laybourne", 20], ["Robert Laybourne", 10]],
  "Professor Cornwallis": [["Cornwallis", 70], ["Professor Cornwallis", 30]],
  "Subway": [["Rick", 70], ["Subway", 30]],
  "Black Rider": [["Black Rider", 100]],
  [HECTOR]: [[HECTOR, 100]],
  "Jerry the Janitor": [["Jerry", 70], ["Jerry the Janitor", 30]]
};

export function nameVariants(character) {
  if (specialVariants[character]) return specialVariants[character];
  const first = character.split(" ")[0];
  return first === character ? [[character, 100]] : [[first, 70], [character, 30]];
}

function weightedChoice(entries, randomInt) {
  let ticket = randomInt(entries.reduce((total, [, weight]) => total + weight, 0));
  return entries.find(([, weight]) => (ticket -= weight) < 0)[0];
}

export function randomNickname(existing = [], randomInt = secureRandomInt) {
  const taken = new Set(existing.map(name => name.toLowerCase()));
  let name;
  for (let attempt = 0; attempt < 24; attempt++) {
    const character = weightedChoice(CHARACTERS, randomInt);
    const variant = weightedChoice(nameVariants(character), randomInt);
    if (character === HECTOR && randomInt(100) < 70) {
      name = variant;
    } else {
      const [, template] = GAG_TEMPLATES[randomInt(GAG_TEMPLATES.length)];
      name = template.replace("{name}", variant);
    }
    if (!taken.has(name.toLowerCase())) return name;
  }
  // Even repeated random draws must allow a nameless guest to join.
  let suffix = 2;
  while (taken.has((name + " " + suffix).toLowerCase())) suffix++;
  return name + " " + suffix;
}
