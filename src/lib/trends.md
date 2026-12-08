# Trends

Trending shows what lots of different people are posting about in the last 24 hours. It does
**not** depend on hashtags: people who never use one still make a topic trend.

`GET /api/trends?limit=5` is public. `limit` must be a single decimal integer in
1..20; omitted means 5. Invalid limits return 400; non-GET methods return 405.

```json
{
  "data": [
    { "tag": "velo", "kind": "hashtag", "postCount": 8, "authorCount": 4 },
    { "tag": "Fuel price", "kind": "topic", "postCount": 31, "authorCount": 19 }
  ],
  "windowHours": 24,
  "generatedAt": "2026-11-02T12:00:00.000Z"
}
```

## What counts as a trend

A trend is one of two kinds, and a post can add to both at once.

| | `hashtag` | `topic` |
| --- | --- | --- |
| What it is | a `#tag` people used | a word or two-word phrase people wrote in plain text |
| People needed | 3 (`TREND_MIN_AUTHORS`) | 5 (`TREND_TOPIC_MIN_AUTHORS`) |
| Must be unusual | no | yes: running at 3× its normal level or more |
| Needs history | no | yes: 2 days and 50 public posts (see "What is normal") |
| `tag` is | lowercase ASCII, no `#` | the phrase as people wrote it, e.g. `Fuel price` |
| Links to | `/hashtag/<tag>` | `/search?q=<phrase>` (a topic has no feed of its own) |

A topic needs more people than a hashtag because nobody chose to publicise it: a `#` is an
explicit choice to join a conversation, plain words are not.

**One thing, however it is written.** `#fuelprice`, `#fuel_price` and "fuel price" in a sentence
are the same trend, and the people add up (a person who tags and writes it out counts once). The
identity is `topicKey` (`trendTopics.ts`): lowercase letters and digits only. A trend is shown as a
`hashtag` when three people used the tag, else as a `topic` when enough people wrote it out.

**A tag is never inflated by everyday words.** If a word is only counted as plain text when it is
unusual, then `#love` tagged by three people stays three people: the country saying "love" is
normal. See "What is normal".

### Who counts

Only `Posts` that are public (`Visibility: "everyone"`), original (`Type: "post"`), published (no
`scheduledFor`) and **not hidden by a moderator** (`hidden` is not `true`) count. Shares, comments,
likes and raw analytics events never count. Authors are trimmed before counting distinct people, so
one person posting ten times is one person. A post with no usable author is ignored.

Behaviour change worth knowing: posts a moderator had hidden used to count towards trends. They no
longer do.

## How topics are found (`trendTopics.ts`)

- The caption is read as Unicode (accents, Yoruba tone marks, Igbo dots, any script) and lowercased
  in JavaScript. MongoDB's `$toLower` only handles ASCII (it turns `ÉCOLE` into `École`), which is
  why this is not done in the database.
- A post gives single words and adjacent two-word phrases, once each. A word must be 3 to 24
  characters, contain a letter, not be a stopword and not be a repeated pattern (`hahaha`).
- A phrase never spans punctuation, a line break, a hashtag, a link, an `@mention` or e-mail address,
  a stopword or a number: `price of fuel` gives `price` and `fuel`, not `price fuel`. A single hyphen
  joins (`cross-border`); a spaced dash does not (`Lagos - Abuja` is two things).
- At most 5000 characters of a caption are read (the limit the socket server enforces).
- Stopwords (`trendStopwords.ts`) are English function words, chat filler (`lol`, `pls`), Nigerian
  Pidgin particles (`dey`, `wetin`, `abeg`) and calendar words (`monday`, `tonight`). The list is
  deliberately small: add a word only if it can never be what a post is about. Words that are merely
  very common (`god`, `love`, `good`) are *not* listed; the baseline handles them in any language.

## What is normal (`trendRanking.ts`)

Plain text is full of words that are always popular. Rather than list them per language, a topic
only counts when it is running well above **its own normal level** over the last week.

- The *baseline* counts, for each term, the public posts that mentioned it in the 7 days before the
  last 24 hours (terms mentioned fewer than 3 times in all are forgotten). Its `normal` level is
  mentions per day.
- A topic counts when `lift = (postsNow + 1) / (normal + 1) / traffic >= 3`
  (`TREND_TOPIC_MIN_LIFT`). `traffic = max(1, postsNow / normalPostsPerDay)`, so a day when
  everybody posts more does not lift every word.
- When it counts, authors are the union of people who tagged and people who wrote it; when it
  does not, only people who tagged it count.
- The baseline needs at least 2 days and 50 posts of history (`TREND_BASELINE_MIN_DAYS`,
  `TREND_BASELINE_MIN_POSTS`). Without that, plain-text topics are **off** and only hashtags trend,
  exactly as before. A new deployment therefore starts hashtag-only and grows into topics. The admin
  page says when this is the case.
- The baseline ends where the last 24 hours begin, so a burst that is happening now cannot count as
  "normal" and hide itself. It is read at most once an hour per server instance
  (`TREND_BASELINE_TTL_MS`). If it cannot be read, trends fall back to hashtags only, the error is
  logged, and the next snapshot tries again.

### Order and duplicates

- Order: authors descending, posts descending, newest post descending, then tag ascending.
- A single-word topic is dropped when a phrase that contains it has at least 60% of its people:
  `fuel` and `price` give way to `fuel price`. A tagged phrase covers its words the same way.
- Up to 60 candidates are kept (`TREND_CANDIDATE_LIMIT`), though at most 20 are served, so hiding
  some still leaves a full list.

## Storage and reads (`trendsServer.ts`)

The last 24 hours are read with one `find` that hints the compound index
`{ Visibility: 1, Type: 1, TimeOfPost: -1 }` (`trends_visibility_type_time`), projects only
`UserId`, `Caption` and `TimeOfPost`, and sorts newest first. Counting is done in JavaScript
(`trendRanking.ts`), not in an aggregation, because lowercasing and phrase-making need Unicode.

- `TimeOfPost` is an ISO string written by `PostMaker.tsx`. Comparing the strings uses the index;
  noncanonical legacy formats need a separate migration, not an unindexed date conversion here.
- The last-24-hours read stops at the newest 20,000 posts (`TREND_SCAN_LIMIT`) and warns when it hits
  that. The baseline stops at the newest 50,000 (`TREND_BASELINE_SCAN_LIMIT`), is streamed, and only
  keeps counts. Both reads have a 10-second MongoDB execution limit.
- Index setup is coalesced and cached per Mongo client/database and retried after a failure. The
  database principal needs permission to create the index.
- The range is inclusive `[generatedAt - 24h, generatedAt]`; future posts are excluded.

## Hiding a trend (admin)

An admin can keep any word, phrase or hashtag out of Trending, now or in advance:
`/admin/trends` (the **Trends** tab). It lists what qualifies right now (with a **Hide** button),
a box to hide anything by typing it, and what is already hidden (**Show again**). A reason is
optional and goes in the audit log.

- Stored in `Hidden_Trends` (`_id` is the `topicKey`; also `term`, `reason?`, `hiddenBy`,
  `hiddenAt`), at most 500 entries. `Fuel price`, `fuel_price` and `#FuelPrice` are one entry.
- A trend is hidden when its own key is hidden **or** it contains a hidden word as a separate word:
  hiding `price` also hides `Fuel price` and `#fuel_price`. A hashtag written as one word
  (`#fuelprice`) cannot be split, so it is only hidden as itself.
- Hiding removes it from Trending only. Posts, search results and the hashtag page are untouched.
- This is the control for anything automation cannot judge. A name in plain text (a private
  person, say) looks like any other two words, so it can trend if five people write it; an admin
  hides it, or hides it before it happens.
- `GET`, `POST {term, reason?}` and `DELETE {key}` on `/api/admin/trends` use `requireAdmin` (admin
  role from the database plus a recent passkey step-up) and write `trend_hide` / `trend_unhide` to
  the audit log. Nothing here is cached.

Hiding is applied when the list is **served** (`getPublicTrends`), not when it is computed, so it
does not wait for the five-minute snapshot. The instance that handled the change forgets at once.
Other instances re-read the hidden list every 30 seconds (`HIDDEN_TREND_TTL_MS`), the CDN may keep a
copy for 2 minutes, and a browser may keep a copy it already holds for a few more. So "within a few
minutes", and at worst about seven.

## Client imports

Import only from `@/lib/trends` (no server dependencies):

- `TrendsResponse`, `Trend`, `TrendKind`, `trendKind`, `trendLabel` (`#velo` or `Fuel price`),
  `trendHref`
- `TREND_CACHE_TTL_MS` = 300000
- `TREND_EDGE_MAX_AGE_SECONDS` = 60, `TREND_EDGE_STALE_SECONDS` = 60
- `TREND_WINDOW_HOURS` = 24
- `TREND_MAX_LIMIT` = 20
- `TREND_SIDEBAR_LIMIT` = 5
- `TREND_MIN_AUTHORS` = 3, `TREND_TOPIC_MIN_AUTHORS` = 5
- `extractHashtags`, `parseTrendLimit`, `TREND_HASHTAG_PATTERN`

`kind` is absent on responses and saved lists from before topics existed: treat that as a hashtag
(`trendKind`). Hashtag tags are lowercase ASCII **without `#`**; prefix `#` for display (use
`trendLabel`) and use the bare tag for `/api/hashtag/[tag]`. Extraction matches the renderer:
`#\w+` (ASCII letters/digits/underscore), including embedded tokens; e.g. `#café` contributes `caf`.
Each post contributes at most once per tag.

## Cache and privacy

| Layer | Holds | For |
| --- | --- | --- |
| Process snapshot (`globalThis`) | the full computed list, before hiding | 5 minutes |
| Baseline (`globalThis`) | what is normal | 1 hour |
| Hidden terms (`globalThis`) | the admin's hidden keys | 30 seconds |
| CDN | the public response | 60 s, plus 60 s stale while revalidating |
| Browser | the public response, from `generatedAt` | 5 minutes, rechecked each minute |

Requests slice a single full snapshot cached per process (not a distributed cache). Concurrent
refreshes coalesce. TTL begins when loading completes; `generatedAt` is the query's time cutoff, not
response time. A failed refresh returns 500, is not cached, and is retried by the next request;
expired snapshots are not served as fallback.

Errors and rejections (400, 405, 500) use `Cache-Control: no-store`. A successful response uses
`public, s-maxage=60, stale-while-revalidate=60` (`TREND_EDGE_MAX_AGE_SECONDS`,
`TREND_EDGE_STALE_SECONDS`). The response is the same for everyone and has no personal data, so a
shared cache such as the CDN may reuse it; this stops every serverless instance from computing its
own snapshot. `s-maxage` applies to shared caches only: browsers get no freshness lifetime from it.
Visibility changes and deletions can remain reflected in counts until the next refresh: at most one
application TTL after snapshot completion, plus up to
`TREND_EDGE_MAX_AGE_SECONDS + TREND_EDGE_STALE_SECONDS` through a CDN.

Only `tag`, `kind` and the two counts leave the server: no author ids and no captions, only the
phrase that at least five people wrote in public posts.

While testing by hand, a new post can therefore take several minutes to appear. Restart the dev
server to clear the in-process snapshot (it lives on `globalThis`), and expect the CDN window on top
of that when testing a deployment.

Caption search (text and hashtag) filters all three collections to public posts before pagination.
Hashtag queries accept only complete ASCII tag names and cannot match longer tag prefixes. Search
intentionally retains public shares and comments; trends do not include them.

## User interface

`TrendingTopics` renders five entries in `RightSideBar` and up to twenty at `/trending`. Explore
shows them as a rail and links to the full page. A hashtag opens its feed, a topic opens a search
for the phrase. Loading, empty, retry and stale-on-error states are explicit; no sample or fallback
trends are made up. The empty state does not mention hashtags only.

`trendsClient.ts` shares the full response and concurrent request across mounts. It validates the
response, including the kind of each entry and the people each kind needs. Its expiry uses
`generatedAt`, so it does not add another five minutes to an old server snapshot. Mounted views
check freshness every minute and on focus or visibility restoration; hidden documents do not poll
the endpoint. Requests time out after 15 seconds. This is in-memory SPA caching plus a saved copy
for the next visit, not a source of truth.

Analytics v2 is shipped separately; see `postAnalytics.md`. Do not add analytics boosts or migrate
historical events into ranking until exposure coverage has been reviewed against real traffic.
Later steps are an offline comparison of activity-only vs. qualified-interest rankings and
time-bucket aggregation if raw-event volume warrants it; neither is enabled automatically.

## Tuning

| Constant | Value | Where |
| --- | --- | --- |
| `TREND_MIN_AUTHORS` | 3 | `trends.ts` |
| `TREND_TOPIC_MIN_AUTHORS` | 5 | `trends.ts` |
| `TREND_TOPIC_MIN_LIFT` | 3 | `trendRanking.ts` |
| `TREND_BASELINE_DAYS` | 7 | `trendRanking.ts` |
| `TREND_BASELINE_MIN_DAYS` / `_MIN_POSTS` | 2 / 50 | `trendRanking.ts` |
| `TREND_BASELINE_MIN_MENTIONS` | 3 | `trendRanking.ts` |
| `TREND_CANDIDATE_LIMIT` | 60 | `trendRanking.ts` |
| `TREND_SCAN_LIMIT` / `TREND_BASELINE_SCAN_LIMIT` | 20,000 / 50,000 | `trendsServer.ts` |
| `HIDDEN_TREND_LIMIT` / `HIDDEN_TREND_TTL_MS` | 500 / 30 s | `hiddenTrends.ts` |

Raise `TREND_TOPIC_MIN_AUTHORS` or `TREND_TOPIC_MIN_LIFT` if everyday phrases slip through; lower
them if real topics are missed on a small user base. Judge by what `/admin/trends` shows, not by the
numbers alone.

## Validation

Backend unit tests live in `src/lib/__tests__/`: `trendTopics`, `trendRanking`, `trends`,
`trendsServer`, `trendsApi`, `trendsClient`, `hiddenTrends`, `refreshCache`, `adminTrendsRoute`, and
`postSearch`. In those, MongoDB is mocked: query, index and cache invariants and HTTP behaviour are
covered, but not what the database actually returns. The UI is covered by
`components/__tests__/TrendingTopics.test.tsx` and `app/admin/trends/__tests__/TrendsAdmin.test.tsx`.

`trendsMongo.integration.test.ts` runs the real `loadTrendsSnapshot`, `getPublicTrends` and the
hide helpers against a real MongoDB. It starts its own throwaway `mongod` on a random localhost port
with a temp data directory, so it never touches `.env.local` or any existing database. It covers
the eligibility rules (one control-checked case per exclusion), hashtags, plain-text topics
(Unicode, code-mixed text, everyday words, merging with tags, the baseline and its cold start),
ranking order, the cap on the list, hiding, and index use. It needs a `mongod` binary on `PATH` (or
`MONGOD_PATH`); without one it is reported as skipped, and `REQUIRE_MONGOD=1` turns that into a
failure.

```
NODE_ENV=test npx jest --forceExit src/lib/__tests__/trendsMongo.integration.test.ts
```

It runs against a local `mongod`, not a deployed cluster, so it does not replace a check against
the real database (index permissions, real timestamp formats, how long the baseline read takes).
`npm run sim:trends:live` (below) is that check. `npm run backfill:trends` also prints the current
snapshot, but beware that it writes to the database in `.env.local`, and with `-- --seed` it inserts
posts as the first three users it finds.

## Simulating a day

`npm run sim:trends` plays a day of public posting through the real code and prints, after every
step, what Trending showed **before** plain-text topics (hashtags only, worked out separately from
the raw posts) next to what it shows **now**. It is the quickest way to see how the rules behave.

```
npm run sim:trends                 # the default day
npm run sim:trends -- --seed 7     # a different day, repeatable
npm run sim:trends -- --keep       # leave the database running, to look at it in the app
```

It starts its own throwaway `mongod` (the same helper as the integration test,
`src/lib/devtools/throwawayMongod.ts`), points the app's database code at it before loading it, and
deletes everything when it finishes. It never reads `.env.local` and cannot reach Atlas. It needs a
`mongod` binary, like the integration test.

The day: 150 people, a week of everyday chatter as the baseline (300 posts a day, with "God",
"love" and "Lagos traffic" in it all the time), then today in twelve steps: people who use hashtags
and people who do not, tagged and untagged posts adding up, Pidgin-mixed English and Yoruba with
its tone marks, topics with too few people, posts that must not count (private, friends-only,
scheduled, moderator-hidden), an everyday topic getting a bit busier, a private person's name going
round, an admin hiding it and showing it again, and likes, comments and reposts that change nothing.
Each step states what must happen and the script exits 1 if any expectation fails, so it doubles
as a smoke test of the whole feature. Breaking the ranking (no lift test, no merging of
tagged and written posts, a lower people bar) makes it fail.

Under `--keep` it prints the `MONGOLINK` and `MONGODB_DATABASE` to start the web app with. The
people are `sim_user_001` to `sim_user_150`.

## Simulating on the real database

`npm run sim:trends:live` plays a smaller day into the database in `.env.local`, for when you want to
know how Trending behaves on the real deployment (Atlas, the real index, real timestamps), or to
look at it in the app signed in as yourself. It writes into a real database, so it is built to leave
no trace:

```
npm run sim:trends:live                          # dry run: looks, writes nothing
npm run sim:trends:live -- --apply=<db>          # adds the posts, shows Trending after each step, removes them
npm run sim:trends:live -- --apply=<db> --keep   # leaves them in, to look at in the app
npm run sim:trends:live -- --clean=<db>          # removes what --keep left
```

- **A write needs the database name spelled out** (`--apply=mydb`), so a copied command cannot
  reach another database. It prints the cluster host and database name, never the connection string.
- **It inserts posts and nothing else.** No users, likes, comments or hidden trends, and no index:
  it stops if the trends index is missing. The simulated people have no account, so the app shows
  their posts as "Deleted user".
- **Every post is marked** `_seed: "trends-sim-live"` with the id of the run, and only those are
  ever deleted. At the end it checks that none are left and says whether the real posts changed.
  Ctrl-C removes what was added (it waits for an insert already on its way, so nothing is missed).
  A second `--apply` is refused while a `--keep` is still in place.
- **Looking at the kept posts makes the app record analytics for them** (`Post_Analytics`, which never
  expires). Those rows name the post by its PostID, so `--clean` finds them by the `sim-live-`
  prefix that only simulated posts have and removes them too. Likes, comments, bookmarks and hidden
  terms you add yourself are not touched: just look.
- **Real posts count like any others**, so the result is Trending with this day on top of the real
  posts. If real posts from the last 24 hours exist, "exactly these are trending" is relaxed to
  "these are trending", because the real posts may add trends of their own.
- **The day is smaller** than the throwaway one: 40 people, three days of ordinary chatter (40 posts
  a day) as the baseline, then a hashtag that others also write out, a plain-text topic, a Yoruba
  and English topic, a spammer and a private person's name (189 posts, 16 expectations). It leaves out
  the steps that need other collections (private, friends-only and scheduled posts, hiding, likes);
  the throwaway day covers those.
- **Under `--keep`** the bursts are dated within the last three hours, so Trending keeps showing
  them for about 21 hours. The app caches the list for up to 5 minutes. If you try the hide switch
  on the name, use Show again afterwards: `--clean` does not touch hidden terms.

It reuses the throwaway day's captions (`src/lib/devtools/trendSimCorpus.ts`), so both tell the same
story.

## Known limits

- **Hashtag grammar is ASCII-only.** `#Nàìjíríà` is read as the tag `n`, and `#Ẹ̀kọ́` is ignored.
  The renderer, `/api/hashtag/[tag]` and caption search share that grammar, so changing it is a
  separate piece of work across all of them. Plain-text topics are read as Unicode, so such words
  can still trend as topics.
- **No stemming or translation.** `price` and `prices` are separate; so are a word and its
  translation.
- **Posts without text cannot count.** A photo or voice note with no caption says nothing to read.
- **Phrases are two words.** `Burna Boy concert` gives `Burna Boy` and `Boy concert`.
- **Stopwords are English and Pidgin.** Yoruba, Igbo and Hausa filler is not listed (the baseline
  keeps most of it out anyway); a list needs review by speakers of those languages.
- **A small or new user base trends little.** Topics need five people and two days of history.
- **Each server instance computes its own snapshot** (the CDN absorbs most of that), so two
  instances can differ by a few minutes.
- **A hashtag's count can include people who never used it.** When a topic is both tagged by three
  people and written out by others, it is one trend shown as `#tag` with everyone counted, but the
  hashtag page (`/hashtag/<tag>`) lists only the tagged posts, so it can show fewer posts than the
  count suggests.
- **Related words can trend separately.** A phrase covers the words inside it, but nothing groups
  words that merely show up in the same posts. When a story breaks, a second word that five other
  people also use ("collapse" beside "Eko bridge") can appear next to it. The admin hide is the
  control for now; the next step would be to fold in a trend whose people are almost all in a
  bigger one.
- **A rarely used word can trend on a small base.** Any word that five people write within a day,
  and that was used hardly at all in the past week, passes. Raise `TREND_TOPIC_MIN_AUTHORS` as the
  number of daily posters grows.
