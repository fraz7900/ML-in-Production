// Scratch only: makes three "from" texts unique in faults5.js.
import fs from "node:fs";
const file = "data/last5-O/app-last-q/faults5.js";
let text = fs.readFileSync(file, "utf8");
const swap = (from, to) => {
  if (text.split(from).length !== 2) throw new Error(`not once: ${from.slice(0, 60)}`);
  text = text.replace(from, () => to);
};
swap(String.raw`from: "    if (words === \"\") this.forgetDraft(accountId);\n    else this.drafts.set(accountId, words);\n    this.publish(this.people);\n  }\n\n", to: "    if (words !== \"\") this.drafts.set(accountId, words);\n    this.publish(this.people);\n  }\n\n"`,
  String.raw`from: "    this.scopedDrafts.set(key, words);\n    if (words === \"\") this.forgetDraft(accountId);\n    else this", to: "    this.scopedDrafts.set(key, words);\n    if (words !== \"\") this"`);
swap(String.raw`from: "      if (isNewest) browsing.current = false;", to: "      browsing.current = false;"`,
  String.raw`from: "      if (isNewest) browsing.current = false;\n      if (!latest", to: "      browsing.current = false;\n      if (!latest"`);
swap(String.raw`from: "refreshDue.current && !browsing.current && pages.current === 1", to: "refreshDue.current && pages.current === 1"`,
  String.raw`from: "      setError(null);\n      if (refreshDue.current && !browsing.current && pages", to: "      setError(null);\n      if (refreshDue.current && pages"`);
fs.writeFileSync(file, text);
