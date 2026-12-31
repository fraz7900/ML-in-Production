// Every relative link in the three changed documents leads to a file and a heading that exist (GitHub's anchors).
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
const anchor = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/ /g, "-");
const anchors = (file) => new Set([...readFileSync(file, "utf8").matchAll(/^#{1,6} (.+)$/gm)].map((m) => anchor(m[1])));
let bad = 0;
for (const name of ["infra/server/RUNBOOK.md", "infra/server/README.md", "services/backend/README.md"]) {
  const file = resolve(root, name);
  const links = [...readFileSync(file, "utf8").matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]).filter((one) => !/^https?:/.test(one));
  for (const link of links) {
    const [path, part] = link.split("#");
    const target = path ? resolve(dirname(file), path) : file;
    if (!existsSync(target) || (part && !anchors(target).has(part))) { bad += 1; console.log("BROKEN", name, link); }
  }
  console.log(name, "links", links.length);
}
console.log("broken", bad);
process.exitCode=Number(bad>0);
