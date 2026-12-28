// Inputs that a test of FileId could name. Each is refused today, and at least one is taken under each green fault.
import { FileId } from "./build-head/index.js";

const body = "aB3_-dEfGhIjKlMnOpQrSg";
const wrong = [`fil_${body.slice(1)}`, `fil_${"A".repeat(65)}`, `fil_${body}\n`, `fil_${body}/x`, "fil_", `Fil_${body}`];
const faults = { "10": /^fil_/, "11": /^fil_[A-Za-z0-9_-]+$/, "12 and 14": /^fil_[A-Za-z0-9_-]{22,64}/ };
console.log("taken today:", wrong.filter((id) => FileId.safeParse(id).success).length, "of", wrong.length);
for (const [name, pattern] of Object.entries(faults)) console.log(`fault ${name} takes:`, wrong.filter((id) => pattern.test(id)).length);
