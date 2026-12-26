// Scratch only: corrects two sentences of write-results.mjs.
import fs from "node:fs";
const file = "data/last5-O/write-results.mjs";
const swap = (text, from, to) => {
  if (text.split(from).length !== 2) throw new Error(`not once: ${from}`);
  return text.replace(from, () => to);
};
let text = fs.readFileSync(file, "utf8");
text = swap(text, "[ordinary mistake] Better: f1, l3 (not_found), m14 to m19", "[ordinary mistake] Better: f1, m14 to m19");
text = swap(text, "f2, l1, l2, r1, r2, g2", "f2, l2, l3, r1, r2, g2");
text = swap(text, "p8 and p13 are not, but have no effect any more: after a conflict a new list is asked for at once, which outdates the old one, and `sent` hides the question list.", "p8 and p13 are not, but hold little any more: after a conflict a new list is asked for at once, which outdates the old one (p8), and `sent` hides the question list (p13: it would only stand open if the hello comes back).");
fs.writeFileSync(file, text);
