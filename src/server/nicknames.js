import {secureRandomInt} from "./engine.js";

// Character names and cast/recurring roles:
// https://en.wikipedia.org/wiki/List_of_Community_characters
// Relative weights reflect prominence across the series, with deliberate
// boosts for iconic recurring characters. They are not episode counts.
export const CHARACTERS = [
  ["Jeffrey Winger", 100], ["Britta Perry", 100], ["Abed Nadir", 100],
  ["Annie Edison", 100], ["Troy Barnes", 100], ["Shirley Bennett", 90],
  ["Pierce Hawthorne", 85], ["Ben Chang", 90], ["Dean Pelton", 90],
  ["Leonard", 50], ["Garrett Lambert", 40], ["Star-Burns", 40],
  ["Magnitude", 45], ["Ian Duncan", 30], ["Neil", 25], ["Vicki Cooper", 25],
  ["Todd Jacobson", 18], ["Frankie Dart", 18], ["Elroy Patashnik", 18],
  ["Buzz Hickey", 16], ["Officer Cackowski", 15], ["Dean Spreck", 10],
  ["Michelle Slater", 10], ["Vaughn Miller", 8], ["Rich Stephenson", 7],
  ["Andre Bennett", 7], ["Rachel", 6], ["Annie Kim", 6], ["Quendra", 5],
  ["Gobi Nadir", 4], ["Pavel", 4], ["Sean Garrity", 4], ["Marshall Kane", 4],
  ["Vice Dean Laybourne", 5], ["Professor Cornwallis", 3], ["June Bauer", 3],
  ["Koogler", 12], ["Subway", 10], ["Black Rider", 8],
  ["Jerry the Janitor", 3], ["Crazy Schmidt", 2], ["Cornelius Hawthorne", 1]
];

export const ADJECTIVES = [
  "Wobbly", "Sneaky", "Cosmic", "Dizzy", "Fancy", "Goofy", "Sleepy", "Spicy",
  "Bouncy", "Sparkly", "Chaotic", "Groovy", "Mighty", "Nifty", "Quirky", "Sassy",
  "Silly", "Snazzy", "Speedy", "Witty", "Zany", "Fuzzy", "Grumpy", "Jolly",
  "Lucky", "Mysterious", "Nervous", "Puzzled", "Smug", "Tiny", "Wacky", "Wonky",
  "Confused", "Dramatic", "Fabulous", "Suspicious", "Majestic", "Secret", "Epic", "Funky"
];

const totalWeight = CHARACTERS.reduce((total, [, weight]) => total + weight, 0);

export function randomNickname(existing = [], randomInt = secureRandomInt) {
  const taken = new Set(existing.map(name => name.toLowerCase()));
  let name;
  for (let attempt = 0; attempt < 24; attempt++) {
    let ticket = randomInt(totalWeight);
    const character = CHARACTERS.find(([, weight]) => (ticket -= weight) < 0)[0];
    name = ADJECTIVES[randomInt(ADJECTIVES.length)] + " " + character;
    if (!taken.has(name.toLowerCase())) return name;
  }
  // Even repeated random draws must allow a nameless guest to join.
  let suffix = 2;
  while (taken.has((name + " " + suffix).toLowerCase())) suffix++;
  return name + " " + suffix;
}
