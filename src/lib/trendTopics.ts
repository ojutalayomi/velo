import { TREND_STOPWORDS } from "@/lib/trendStopwords";

/**
 * Finds what a post is about without needing a hashtag: single words and two-word phrases in the
 * caption text. Pure and dependency-free so it can be tested and reused by the server and scripts.
 *
 * Text is read as Unicode (accents, Yoruba tone marks, Igbo dots) and lowercased here, in
 * JavaScript, because MongoDB's `$toLower` only handles ASCII: it turns "ÉCOLE" into "École".
 */

/** Only the start of a very long caption is read: this bounds the work done for one post. It is not the posting limit (`postLimits.ts`). */
const MAX_CAPTION_CHARS = 5000;
export const TOPIC_MIN_WORD_LENGTH = 3;
export const TOPIC_MAX_WORD_LENGTH = 24;

/** Stands in for anything that separates one thought from the next, so phrases never span it. */
const BOUNDARY = "|";
const HASHTAG_ATTEMPT = /#[\p{L}\p{M}\p{N}_]+/gu;
const WORD = /[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*/gu;
/**
 * What may sit between two words of one phrase: spaces, or a single hyphen touching both
 * ("cross-border"). Anything else ends it, including a spaced dash: "Lagos - Abuja" is two things.
 */
const JOINS_WORDS = /^(?:\s*|-)$/u;
const NOT_A_KEY_CHARACTER = /[^\p{L}\p{M}\p{N}]+/gu;
const HAS_LETTER = /\p{L}/u;
/** "hahaha", "heheh", "aaaaa": the same one or two characters over and over. */
const REPEATED_UNIT = /^(.{1,2})\1{2,}$/u;

export type TextTopic = {
  /** Identity: see {@link topicKey}. */
  key: string;
  /** As written in the post, e.g. "Fuel price". */
  label: string;
  /** The key of each word, so a phrase can be matched to the words inside it. */
  words: string[];
};

/**
 * The identity of a topic: lowercase letters and digits only. "Fuel price", "fuel_price" and
 * "#FuelPrice" all become "fuelprice", so people who tag and people who don't count together.
 */
export function topicKey(text: string): string {
  return text.normalize("NFC").toLowerCase().replace(NOT_A_KEY_CHARACTER, "");
}

/** Links, @mentions and e-mail addresses are not topics, and a hashtag is handled on its own. */
function proseOf(caption: string): string {
  return caption
    .slice(0, MAX_CAPTION_CHARS)
    .normalize("NFC")
    .replace(/[\r\n]+/g, ` ${BOUNDARY} `)
    .split(/\s+/u)
    .map((chunk) =>
      chunk.includes("@") || chunk.includes("://") || /^www\./i.test(chunk) ? BOUNDARY : chunk
    )
    .join(" ")
    .replace(HASHTAG_ATTEMPT, BOUNDARY);
}

/** Runs of words with nothing but spaces between them, as typed. */
function clausesOf(prose: string): string[][] {
  const clauses: string[][] = [];
  let current: string[] = [];
  let previousEnd = 0;
  for (const match of prose.matchAll(WORD)) {
    const start = match.index ?? 0;
    if (current.length > 0 && !JOINS_WORDS.test(prose.slice(previousEnd, start))) {
      clauses.push(current);
      current = [];
    }
    current.push(match[0]);
    previousEnd = start + match[0].length;
  }
  if (current.length > 0) clauses.push(current);
  return clauses;
}

/** The key of a word that can carry a topic, or null for filler, numbers and noise. */
function contentKey(word: string): string | null {
  const key = topicKey(word);
  const length = [...key].length;
  if (length < TOPIC_MIN_WORD_LENGTH || length > TOPIC_MAX_WORD_LENGTH) return null;
  if (!HAS_LETTER.test(key)) return null;
  if (TREND_STOPWORDS.has(key) || REPEATED_UNIT.test(key)) return null;
  return key;
}

/**
 * Single words and adjacent two-word phrases from the caption, once each per post. A word that is
 * filler ("the", "lol"), a number, or too short or long breaks a phrase: "price of fuel" gives
 * "price" and "fuel", not "price fuel". Hashtags are not read here: see `extractHashtags`.
 */
export function extractTextTopics(caption: unknown): TextTopic[] {
  if (typeof caption !== "string" || !caption) return [];
  const found = new Map<string, TextTopic>();
  const add = (topic: TextTopic) => {
    if (!found.has(topic.key)) found.set(topic.key, topic);
  };
  for (const clause of clausesOf(proseOf(caption))) {
    let previous: { raw: string; key: string } | null = null;
    for (const raw of clause) {
      const key = contentKey(raw);
      if (!key) {
        previous = null;
        continue;
      }
      add({ key, label: raw, words: [key] });
      if (previous) {
        add({
          key: previous.key + key,
          label: `${previous.raw} ${raw}`,
          words: [previous.key, key],
        });
      }
      previous = { raw, key };
    }
  }
  return [...found.values()];
}
