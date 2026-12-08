/**
 * What the trend simulations make their simulated people write, and the seeded random numbers that
 * pick it. Shared by `sim-trends.ts` (a throwaway mongod) and `sim-trends-live.ts` (the database in
 * .env.local), so both tell the same story. Data only: no database, no app code.
 */

// A repeatable random number generator: the same seed gives the same day.
export function makeRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Everyday chatter: "God", "love" and "Lagos traffic" are said every day by lots of people. */
export const CHATTER = [
  "God is good all the time",
  "Thank God for another day, we move",
  "Good morning everyone, make we thank God",
  "God abeg, today na today",
  "love this weather today",
  "Sending love to everyone reading this",
  "love you all, have a blessed day",
  "I love how quiet the street is this morning",
  "Lagos traffic is something else, two hours on the road",
  "Lagos traffic again, I should have left earlier",
  "this life no easy abeg, but we dey try",
  "Happy weekend my people, enjoy it",
  "football tonight, who are you supporting?",
  "my dog is so cute, look at him",
  "just finished a long day at work, I need rest",
  "coffee first, then the world",
  "watching a new movie with the family tonight",
  "my sister finally learned to cook, miracles happen",
  "who else is tired of waking up so early?",
  "new playlist is on repeat, what are you listening to?",
  "the market was packed today, I nearly gave up",
  "learning to code is harder than it looks",
  "reading a good book, no distractions",
  "sunset from my balcony, no filter",
  "small chops for the office party, who is coming?",
  "gym again tomorrow, wish me luck",
  "this song takes me back to school days",
  "weekend plans: sleep, eat, repeat",
];

export const FUEL_PRICE = [
  "Fuel price don go up again o, see wetin dey happen",
  "My filling station just changed the fuel price to 950 naira",
  "How una dey cope with this fuel price",
  "Fuel price is making my commute impossible",
  "Fuel price at Ikeja this morning, chai",
  "Cannot believe the fuel price now, transport fare will double",
  "Fuel price talk again, government please",
  "I stopped driving because of fuel price, taking the bus",
  "Is the fuel price different in Abuja?",
  "Fuel price hike: what are you all doing about it",
  "Generator no go survive this fuel price o",
  "Fuel price and the cost of food, same story",
  "Another week, another fuel price surprise",
  "Fuel price update from my side of town: 920",
  "Anybody else checking the fuel price before leaving home?",
  "Fuel price chat in the office today, everyone is angry",
];

export const JOLLOF = [
  "Nothing beats smoky jollof rice at a wedding",
  "Jollof rice or fried rice? choose wisely",
  "My aunt makes the best jollof rice in Ibadan",
  "Cooking jollof rice for fifty people tomorrow",
  "Ghana versus Nigeria jollof rice, settle it",
  "Jollof rice with plantain, the only correct answer",
  "Leftover jollof rice for breakfast hits different",
  "Who taught you to make jollof rice?",
];

export const EKO_BRIDGE = [
  "Eko bridge don collapse o, God abeg",
  "Heard the Eko bridge is closed, avoid the Island",
  "Eko bridge photos are everywhere, stay safe",
  "Anybody stuck on Eko bridge right now?",
  "Eko bridge cracks, how did we get here",
  "Sad news about the Eko bridge this evening",
  "Eko bridge closure means longer trips for all of us",
  "Eko bridge update: rescue teams on site",
  "They said Eko bridge was inspected last month",
];

export const NEW_YEAR_YORUBA = [
  "Ẹ ku ọdún tuntun gbogbo ẹ̀yin ará mi",
  "Ọdún tuntun á dára fún wa, amin",
  "Ọdún tuntun ń bọ̀, ẹ jẹ́ ká múra",
  "Mo fẹ́ràn ọdún tuntun gan-an",
  "Ọdún tuntun, ìrètí tuntun",
  "Báwo ni ẹ ṣe ń ṣe ọdún tuntun yín?",
  "Ọdún tuntun mi bẹ̀rẹ̀ pẹ̀lú àdúrà",
  "Àdúrà fún ọdún tuntun",
];

export const PRIVATE_NAME = [
  "Anyone know Dayo Adeniran from the tech meetup?",
  "Dayo Adeniran gave the best talk yesterday",
  "Dayo Adeniran just won the quiz at our event",
  "Looking for Dayo Adeniran, we were in school together",
  "Dayo Adeniran, call me please",
  "Shout out to Dayo Adeniran for the lift",
  "Is Dayo Adeniran on this app?",
];
