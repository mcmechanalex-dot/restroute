export const REST_WORDS = [
  { stars: 1, phrase: "No rest for the weary" },
  { stars: 2, phrase: "Restless" },
  { stars: 3, phrase: "A short rest" },
  { stars: 4, phrase: "Worth the rest" },
  { stars: 5, phrase: "Returning to rest" },
] as const;

export const SAFETY_WORDS = [
  { stars: 1, phrase: "Hard to rest easy" },
  { stars: 2, phrase: "A little restless" },
  { stars: 3, phrase: "Rest with one eye open" },
  { stars: 4, phrase: "Rest easy" },
  { stars: 5, phrase: "Safe to rest" },
] as const;

export function restPhrase(stars: number) {
  return REST_WORDS.find((item) => item.stars === Math.round(stars))?.phrase ?? "";
}
