// Every relative link in the two changed documents leads to a file and a heading that exist (GitHub's anchors).
// Prints each different link once with the heading it reaches, so that a person can read whether it fits the words.
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
const anchor = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/ /g, "-");
const headings = (file) => new Map([...readFileSync(file, "utf8").matchAll(/^#{1,6} (.+)$/gm)].map((m) => [anchor(m[1]), m[1]]));
let bad = 0;
for (const name of ["infra/server/RUNBOOK.md", "services/backend/README.md"]) {
  const file = resolve(root, name);
  const links = [...readFileSync(file, "utf8").matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)].filter((m) => !/^https?:/.test(m[2]));
  console.log(`${name}: ${links.length} links`);
  for (const line of new Set(links.map(([, words, link]) => {
    const [path, part] = link.split("#");
    const target = path ? resolve(dirname(file), path) : file;
    const reached = !existsSync(target) ? undefined : part ? headings(target).get(part) : "(the file)";
    if (reached === undefined) bad += 1;
    return `  ${reached === undefined ? "BROKEN " : ""}[${words}] -> ${link} = ${reached}`;
  }))) console.log(line);
}
console.log("broken", bad);
