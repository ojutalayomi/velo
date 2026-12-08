import {
  extractHashtags,
  TREND_MIN_AUTHORS,
  TREND_TOPIC_MIN_AUTHORS,
  type Trend,
} from "@/lib/trends";
import { extractTextTopics, topicKey, type TextTopic } from "@/lib/trendTopics";

/**
 * What is trending, decided from public posts alone. Pure: the database lives in trendsServer.ts.
 *
 * A trend is a hashtag (people chose to tag it) or a topic (a word or two-word phrase people wrote
 * in plain text), so trends do not depend on anyone using hashtags. Both are one thing under
 * {@link topicKey}: `#fuelprice` and "fuel price" add up.
 *
 * Plain text is full of words that are always popular ("god", "love", "today"), in every language
 * people mix in. Instead of listing them, a topic only counts when it is running well above its
 * own normal level over the last week (the "baseline"), so a new topic stands out and an
 * everyday word does not. Without enough history to know what is normal, plain-text topics are
 * switched off and only hashtags trend, as before.
 */

/** How many times its normal level a plain-text topic must be running at. */
export const TREND_TOPIC_MIN_LIFT = 3;
export const TREND_BASELINE_DAYS = 7;
/** History needed before "normal" means anything. */
export const TREND_BASELINE_MIN_DAYS = 2;
export const TREND_BASELINE_MIN_POSTS = 50;
/** A term used less than this in the whole baseline is as good as new; not worth remembering. */
export const TREND_BASELINE_MIN_MENTIONS = 3;
/** More than the 20 shown, so hiding some trends still leaves a full list. */
export const TREND_CANDIDATE_LIMIT = 60;
/** A single word is dropped when a phrase containing it has at least this share of its people. */
const COVERED_BY_PHRASE = 0.6;

export type TrendPost = {
  /** Already trimmed; posts without an author are ignored. */
  author: string;
  caption: unknown;
  /** ISO time, used to find the newest post of a trend. */
  time: string;
};

/** How busy each term normally is, from the posts before the last 24 hours. */
export type Baseline = {
  /** Days of history actually seen (at most {@link TREND_BASELINE_DAYS}). */
  days: number;
  posts: number;
  /** Posts that mentioned each term in the whole baseline, leaving out rare ones. */
  counts: ReadonlyMap<string, number>;
};

export type Inference = {
  /** False when there is not enough history, so only hashtags can trend. */
  enabled: boolean;
  baselineDays: number;
  baselinePosts: number;
};

export function baselineUsable(baseline: Baseline | null | undefined): baseline is Baseline {
  return (
    !!baseline &&
    baseline.days >= TREND_BASELINE_MIN_DAYS &&
    baseline.posts >= TREND_BASELINE_MIN_POSTS
  );
}

export const inferenceOf = (baseline: Baseline | null): Inference => ({
  enabled: baselineUsable(baseline),
  baselineDays: baseline?.days ?? 0,
  baselinePosts: baseline?.posts ?? 0,
});

/** Distinct people, held as one number until a second person appears: most terms are used once. */
class People {
  private first: number | undefined;
  private others: Set<number> | undefined;

  add(person: number) {
    if (this.first === undefined) this.first = person;
    else if (person !== this.first) (this.others ??= new Set()).add(person);
  }

  get size() {
    return this.first === undefined ? 0 : 1 + (this.others?.size ?? 0);
  }

  *[Symbol.iterator]() {
    if (this.first !== undefined) yield this.first;
    if (this.others) yield* this.others;
  }
}

const unionSize = (a: People, b: People) => new Set([...a, ...b]).size;

const bump = (counts: Map<string, number>, form: string) =>
  counts.set(form, (counts.get(form) ?? 0) + 1);

/** The most common spelling; ties go to the one that sorts first, so the result is stable. */
function mostCommon(forms: Map<string, number> | undefined): string | undefined {
  let best: string | undefined;
  let bestCount = 0;
  for (const [form, count] of forms ?? []) {
    if (count > bestCount || (count === bestCount && best !== undefined && form < best)) {
      best = form;
      bestCount = count;
    }
  }
  return best;
}

type Mention = {
  words: string[];
  tagPeople: People;
  textPeople: People;
  tagPosts: number;
  textPosts: number;
  /** Posts that used it either way: a post that tags and writes it out counts once. */
  anyPosts: number;
  latest: string;
  tagForms?: Map<string, number>;
  textForms?: Map<string, number>;
};

export type Collected = {
  mentions: Map<string, Mention>;
  /** Posts read, so a busy day can be told from a normal one. */
  posts: number;
};

type PostHits = Map<string, { tag?: string; text?: TextTopic }>;

/** Every term a post mentions, as a hashtag, in its text, or both, keyed by identity. */
function hitsOf(caption: unknown): PostHits {
  const hits: PostHits = new Map();
  for (const tag of extractHashtags(caption)) {
    const key = topicKey(tag);
    if (!key) continue;
    const hit = hits.get(key) ?? {};
    hit.tag ??= tag;
    hits.set(key, hit);
  }
  for (const topic of extractTextTopics(caption)) {
    const hit = hits.get(topic.key) ?? {};
    hit.text ??= topic;
    hits.set(topic.key, hit);
  }
  return hits;
}

export function collectMentions(posts: Iterable<TrendPost>): Collected {
  const mentions = new Map<string, Mention>();
  const people = new Map<string, number>();
  let read = 0;
  for (const post of posts) {
    if (!post.author) continue;
    read++;
    let person = people.get(post.author);
    if (person === undefined) {
      person = people.size;
      people.set(post.author, person);
    }
    for (const [key, hit] of hitsOf(post.caption)) {
      let mention = mentions.get(key);
      if (!mention) {
        mention = {
          words: hit.text?.words ?? [key],
          tagPeople: new People(),
          textPeople: new People(),
          tagPosts: 0,
          textPosts: 0,
          anyPosts: 0,
          latest: "",
        };
        mentions.set(key, mention);
      }
      mention.anyPosts++;
      if (post.time > mention.latest) mention.latest = post.time;
      if (hit.tag) {
        mention.tagPeople.add(person);
        mention.tagPosts++;
        bump((mention.tagForms ??= new Map()), hit.tag);
      }
      if (hit.text) {
        mention.textPeople.add(person);
        mention.textPosts++;
        bump((mention.textForms ??= new Map()), hit.text.label);
        // A phrase says more about what the key means than a single word does.
        if (hit.text.words.length > mention.words.length) mention.words = hit.text.words;
      }
    }
  }
  return { mentions, posts: read };
}

/** Builds the baseline one post at a time, so a week of posts need not be held in memory. */
export class BaselineBuilder {
  private readonly counts = new Map<string, number>();
  private posts = 0;
  private lastDay = -1;

  /** `day` counts back from the start of the last 24 hours: 0 is the day before, 1 the one before. */
  add(post: TrendPost & { day: number }) {
    if (!post.author) return;
    this.posts++;
    this.lastDay = Math.max(this.lastDay, post.day);
    for (const key of hitsOf(post.caption).keys()) {
      this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
    }
  }

  build(): Baseline {
    for (const [key, count] of this.counts) {
      if (count < TREND_BASELINE_MIN_MENTIONS) this.counts.delete(key);
    }
    return { days: this.lastDay + 1, posts: this.posts, counts: this.counts };
  }
}

type Ranked = {
  tag: string;
  kind: "hashtag" | "topic";
  words: string[];
  authors: number;
  posts: number;
  latest: string;
};

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function rankTrends(collected: Collected, baseline: Baseline | null): Trend[] {
  const usable = baselineUsable(baseline);
  const normalPostsPerDay = usable ? baseline.posts / baseline.days : 0;
  // On a busy day everything is up; compare each term with the day's traffic, not with a quiet one.
  const traffic = usable ? Math.max(1, collected.posts / normalPostsPerDay) : 1;

  const ranked: Ranked[] = [];
  for (const [key, mention] of collected.mentions) {
    const tagged = mention.tagPeople.size >= TREND_MIN_AUTHORS;
    // Cannot reach the bar however it is counted: skip the work.
    if (!tagged && (!usable || mention.textPosts === 0 || mention.anyPosts < TREND_TOPIC_MIN_AUTHORS)) {
      continue;
    }

    // Plain-text mentions only count when the term is running well above its normal level.
    // "#love" tagged by three people stays three people: the whole country saying "love" is normal.
    let withText = false;
    if (usable && mention.textPosts > 0) {
      const normal = (baseline.counts.get(key) ?? 0) / baseline.days;
      withText = (mention.anyPosts + 1) / (normal + 1) / traffic >= TREND_TOPIC_MIN_LIFT;
    }
    const authors = withText ? unionSize(mention.tagPeople, mention.textPeople) : mention.tagPeople.size;
    const posts = withText ? mention.anyPosts : mention.tagPosts;

    // The words of a phrase only matter when the people who wrote it out are part of the count.
    const words = withText ? mention.words : [key];
    if (tagged) {
      ranked.push({
        tag: mostCommon(mention.tagForms)!,
        kind: "hashtag",
        words,
        authors,
        posts,
        latest: mention.latest,
      });
    } else if (withText && authors >= TREND_TOPIC_MIN_AUTHORS) {
      ranked.push({
        tag: mostCommon(mention.textForms)!,
        kind: "topic",
        words,
        authors,
        posts,
        latest: mention.latest,
      });
    }
  }

  // "fuel" and "price" are both said by nearly everyone who said "fuel price": show the phrase.
  // A phrase that people also tagged covers its words just the same.
  const bestPhrase = new Map<string, number>();
  for (const trend of ranked) {
    if (trend.words.length < 2) continue;
    for (const word of trend.words) {
      bestPhrase.set(word, Math.max(bestPhrase.get(word) ?? 0, trend.authors));
    }
  }
  const shown = ranked.filter(
    (trend) =>
      !(
        trend.kind === "topic" &&
        trend.words.length === 1 &&
        (bestPhrase.get(trend.words[0]) ?? 0) >= COVERED_BY_PHRASE * trend.authors
      )
  );

  shown.sort(
    (a, b) =>
      b.authors - a.authors ||
      b.posts - a.posts ||
      compare(b.latest, a.latest) ||
      compare(a.tag, b.tag)
  );
  return shown.slice(0, TREND_CANDIDATE_LIMIT).map((trend) => ({
    tag: trend.tag,
    kind: trend.kind,
    postCount: trend.posts,
    authorCount: trend.authors,
  }));
}
