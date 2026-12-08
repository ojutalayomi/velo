/**
 * Words that cannot be a topic on their own: function words ("the", "and"), chat filler ("lol",
 * "pls"), the Nigerian Pidgin particles people mix into English ("dey", "wetin", "abeg"), and
 * calendar words that would otherwise "trend" every week ("monday", "tonight").
 *
 * This list is deliberately small. Words that are merely very common ("love", "god", "good") are
 * NOT listed: they are filtered by comparing each term with its own normal level over the last
 * week (see trendRanking.ts), which needs no list and works for any language people mix in.
 * Add a word here only if it can never be what a post is about.
 *
 * Entries are lowercase and have no apostrophes ("dont" covers "don't" and "don’t"). Words
 * shorter than three letters are dropped before this list is consulted, so none are listed.
 */
const words = (text: string) => text.split(/\s+/).filter(Boolean);

const ENGLISH = words(`
  about above after again against all also and any are because been before being below between
  both but can could did does doing down during each few for from further had has have having her
  here hers herself him himself his how into its itself just may might more most must myself nor
  not now off once only other our ours ourselves out over own same she should some such than that
  the their theirs them themselves then there these they this those through too under until upon
  very was were what when where which while who whom why will with would you your yours yourself
  yourselves able actually almost already always another anyone anything around away back become
  becomes besides cannot certainly definitely either else enough even ever every everyone
  everything get gets getting got going gonna gotta however kind know let lets like maybe much
  need never often okay one onto perhaps put quite rather really say says said see seem seems
  since still sure take tell thing things think though thus together try use used using want
  wants well whatever whenever whether whoever within without yet
  dont cant wont isnt arent wasnt werent hasnt havent hadnt doesnt didnt wouldnt shouldnt
  couldnt mustnt youre youve youll youd theyre theyve theyll weve thats theres heres whats whos
  hes shes ive
`);

const CHAT = words(`
  lol lmao lmfao rofl omg wtf smh tbh imo idk btw fyi pls plz please thanks thank thx yes yeah
  yep yup nope hello hey hmm hmmm ugh oops wow yay aww awww okk ooh ohh nah haha hehe hihi
  http https www com
`);

/** Words for "when": every week or day they would trend on their own. */
const CALENDAR = words(`
  today tonight tomorrow yesterday morning afternoon evening night week weekend month year day
  days hour hours minute minutes time times soon later early late sometimes
  monday tuesday wednesday thursday friday saturday sunday
  january february april june july september october november december
`);

/** Pidgin and similar function words that appear inside otherwise English posts. */
const PIDGIN = words(`
  dey don wey wetin abeg una dem sef sha abi oya nau jare biko ehn shey shebi sabi wan dis dat
  wen
`);

export const TREND_STOPWORDS: ReadonlySet<string> = new Set([
  ...ENGLISH,
  ...CHAT,
  ...CALENDAR,
  ...PIDGIN,
]);
