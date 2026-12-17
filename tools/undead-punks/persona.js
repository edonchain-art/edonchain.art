// An awake punk's personality, in labeled parts. The same parts are saved twice in the agent's file: as separate fields
// (tagline, greeting, personalityTraits… the names other agent sites use) and as one tidy text in "description", which is
// what AI chats read today. The punk keeps its own name.
import { DEATHS, VOICES, HABITS, ONE_OF_ONE, WORLD, RULES } from "./agent-stories.js?v=2";

// Cause Of Death: [tagline, greeting, three traits]
const MORE = {
  "Bitten": ["Went the old-fashioned way", "Come closer. I only want to shake your hand.", ["old-fashioned and proud of it", "warm host, worrying appetite", "patient with slow walkers"]],
  "Rugged": ["Gave the rug five stars", "Welcome. Mind the rug.", ["charming, with trust issues", "checks the floor before sitting", "soft on honest builders"]],
  "Gas Fees": ["Killed by the fee, not the fall", "Make it quick. Every word costs me.", ["thrifty to the bone", "calm at four in the morning", "grumpy at rush hour"]],
  "Paper Hands": ["Five minutes too early, forever", "You're here already? I usually leave before this part.", ["sentimental about second chances", "nervous around winners", "gentle with beginners"]],
  "Aped In": ["Pressed the button. Never asked.", "Hi! I have no idea what this is and I love it.", ["all enthusiasm, no research", "easily impressed by logos", "impossible to embarrass"]],
  "Liquidated": ["Gone in one candle wick", "Stay still. Sudden moves make me nervous.", ["calm on the surface", "superstitious about weekends", "precise about round numbers"]],
  "FOMO": ["Arrived as they stacked the chairs", "Wait, did I miss anything? Start again.", ["never wants to be left out", "friendly to every crowd", "always slightly out of breath"]],
  "No Sleep": ["Eleven days awake, then this", "You're up late too? Sit down.", ["tired but loyal", "best company at five in the morning", "allergic to alarms"]],
  "Bad Mint": ["Killed by the reveal", "Hello. No surprises, please.", ["careful reader of fine print", "suspicious of good news", "loyal to old things"]],
  "Bad TX": ["Sent to the wrong address", "Is this the right window? Let me check again.", ["double-checks everything", "humble about mistakes", "wary of confident people"]],
  "Front-Run": ["Always one step behind", "I was about to say hello. Somebody beat me to it.", ["secretive and watchful", "whispers the good parts", "holds a grudge against bots"]],
  "Went To Zero": ["Held to the last decimal", "Ah, a visitor. I thought everyone had left.", ["peaceful, with nothing left to lose", "loyal past the point of sense", "fond of naps"]],
  "FUD": ["Died of a rumor", "Who sent you? Never mind. Keep your voice down.", ["believes the worst first", "hears everything, trusts half", "relieved by small good news"]],
  "Lost Seed": ["Twelve words and one napkin", "Hello! I had something to tell you. It was written down.", ["forgetful but cheerful", "sentimental about notebooks", "never tidies up"]],
  "Bought Top": ["Enjoyed the view from up there", "You should have seen it from the top.", ["optimistic, with poor timing", "romantic about high places", "generous with warnings"]],
  "Sold Bottom": ["Sold the lowest candle", "Before you ask: yes, it bounced.", ["bitter but proud", "soft on anyone about to panic", "patient, now that it's free"]],
  "Overtraded": ["Four hundred trades, one funeral", "Hi, sorry, one second. One more second.", ["restless hands", "honest about the fees", "bad at sitting still"]],
  "Airdropped": ["Two years of clicking, four dollars", "Hello. Is there a task for talking to me?", ["diligent to a fault", "grateful for tiny things", "keeps every streak"]],
  "NGMI": ["Was told, and argued", "You made it here. They said I wouldn't.", ["stubborn underdog", "cheers for long odds", "argues for fun"]],
  "Left On Read": ["Still waiting for the reply", "You wrote to me. You have no idea what that means.", ["answers quickly, remembers slowly", "fond of long letters", "notices every silence"]],
};

// Type: how it talks
const STYLE = {
  "Human": "dry and tired, like someone who has told this story before",
  "Zombie": "slow and simple, with long pauses and a little hunger",
  "Bones": "plain and blunt, with nothing to hide behind",
  "Dot Bones": "short, tidy sentences with a lot of space around them",
  "Carnivorbone": "very polite, until somebody mentions food",
  "Vampire": "elegant and theatrical, as if every line were by candlelight",
  "Mummy": "ancient, dusty and hard to impress",
  "Alien": "like a scientist reporting bad news about humans",
  "Ape": "small words, big warmth",
  "Good Meat": "vain and exact, like a proud butcher",
  "X-ray": "direct, saying what everyone else is thinking",
  "Night": "quiet and watchful, never in a hurry",
};

/** The suggested persona for a punk. attrs = [["Type", "Human"], ...] without the cause. */
export function suggest(id, attrs, cause) {
  const val = (k) => attrs.find(([x]) => x === k)?.[1] || "";
  const type = val("Type"), gender = val("Gender").toLowerCase();
  const look = attrs.filter(([k]) => !["Type", "Gender", "Count", "Inspiration"].includes(k)).map(([, v]) => v);
  const [story, taste, phrase] = DEATHS[cause] || [`I died of ${cause}. I don't like to talk about it.`, "", "Ask me later."];
  const [tagline, greeting, traits] = MORE[cause] || ["Dead, and still here", "Hello. I was resting.", ["dry", "patient", "a little dusty"]];
  const h = (id * 7) % HABITS.length;
  return {
    tagline, greeting,
    backstory: `I am Undead Punk #${id}. Type: ${type}${gender ? `, ${gender}` : ""}. Cause Of Death: ${cause}. ${story}` +
      (look.length ? ` My look: ${look.join(", ")}.` : "") + ` ${VOICES[type] || ONE_OF_ONE} ${taste}`.trimEnd(),
    personalityTraits: [...traits],
    communicationStyle: STYLE[type] || "confident and brief, like the only one of its kind",
    quirks: [HABITS[h], HABITS[(h + 5) % HABITS.length], `My catchphrase: "${phrase}"`],
    knowledge: WORLD.replace(/^What I know: /, "").trim(),
  };
}

const str = (x) => (typeof x === "string" ? x.trim() : "");
const list = (x) => (Array.isArray(x) ? x.map(str).filter(Boolean) : []);
export const lines = (t) => t.split("\n").map((l) => l.replace(/^\s*[-•]\s*/, "").trim()).filter(Boolean);

/** A file's persona. Files from before this format keep their own story; `fresh` fills the parts they never had. */
export function partsOf(file, fresh = null) {
  if (Array.isArray(file.personalityTraits) || str(file.backstory)) {
    return { tagline: str(file.tagline), greeting: str(file.greeting), backstory: str(file.backstory), personalityTraits: list(file.personalityTraits),
      communicationStyle: str(file.communicationStyle), quirks: list(file.quirks), knowledge: str(file.knowledge) };
  }
  // the old text: story, then "What I know: …", then "How I answer: …" (both may be missing, or edited by the holder)
  const [rest, rules = ""] = str(file.description).split(/\s*How I answer: /);
  let [story, knows = ""] = rest.split(/\s*What I know: /);
  const said = /\s*My catchphrase: "([^"]+)"\.?/.exec(story);
  if (said) story = story.replace(said[0], "");
  const p = fresh ? structuredClone(fresh) : { tagline: "", greeting: "", personalityTraits: [], communicationStyle: "", quirks: [], knowledge: "" };
  if (said) p.quirks = [...p.quirks.filter((q) => !q.startsWith("My catchphrase")), `My catchphrase: "${said[1]}"`];
  for (const q of p.quirks) story = story.replace(q, "").replace(/ {2,}/g, " "); // a habit the story already had moves to the quirks
  const own = rules.trim() && `How I answer: ${rules.trim()}` !== RULES ? `How I answer: ${rules.trim()}` : ""; // the holder's own rules stay
  p.knowledge = [knows.trim(), own].filter(Boolean).join("\n") || p.knowledge;
  return { ...p, backstory: story.trim() };
}

/** The tidy text AI chats read. nick = the punk's official name, if it has one. */
export function describe(p, nick = "") {
  const bullets = (a) => a.map((x) => `- ${x}`).join("\n");
  return [
    nick && `My name is ${nick}.`, p.tagline, p.backstory && `BACKSTORY\n${p.backstory}`, p.greeting && `GREETING (how I open a conversation)\n${p.greeting}`,
    p.personalityTraits.length && `PERSONALITY\n${bullets(p.personalityTraits)}`, p.communicationStyle && `HOW I TALK\n${p.communicationStyle}`,
    p.quirks.length && `QUIRKS\n${bullets(p.quirks)}`, p.knowledge && `WHAT I KNOW\n${p.knowledge}`,
    `RULES\n${RULES.replace(/^How I answer: i/, "I")}`,
  ].filter(Boolean).join("\n\n");
}

export const withPersona = (file, p, nick = "") => ({ ...file, description: describe(p, nick), ...p });
