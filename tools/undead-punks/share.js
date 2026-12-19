// "Post on X": opens X with a post about one punk, ready for the person to edit and post from their own account.
// The link's page has a wide share picture (share/<id>.png), so X shows the punk under the post.
const SITE = "https://edonchain.art/tools/undead-punks";

/** p: { id, claimed, nick, cause, awake } */
export function xPostUrl(p) {
  const lines = [p.nick ? `${p.nick}, Undead Punk #${p.id}` : `Undead Punk #${p.id}`];
  if (p.claimed) {
    lines.push(p.cause ? `Fully onchain on Base. Cause Of Death: ${p.cause}.` : "Fully onchain on Base.");
    if (p.awake) lines.push("Awake as an AI agent.");
  } else {
    lines.push("Still waiting to go fully onchain.");
  }
  const text = lines.join("\n") + "\n\n";
  return `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(`${SITE}/punk/${p.id}/?x=2`)}`;
}
