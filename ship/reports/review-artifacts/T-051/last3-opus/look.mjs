// Review only: copies of two older probes that read the screen by the new look (a card begins with the letter in the circle and goes on with "You both").
import { readFileSync, writeFileSync } from "node:fs";
const dir = new URL("./app-last-q/hij/", import.meta.url);
for (const name of ["timed", "more", "joined", "way-out"]) {
  const text = readFileSync(new URL(`${name}.test.ts`, dir), "utf8")
    .replaceAll("/person_\\d+?(?=en)/g", "/person_\\d+(?=You both)/g")
    .replaceAll("s.words(h).startsWith(name)", "s.words(h).slice(1).startsWith(name)")
    .replace("if (shown(p).includes(1) !== there)", "if (gap.length + old.length + left.length < 6) console.log('round', round, String(all), story.join(' > '));\n    if (shown(p).includes(1) !== there)");
  writeFileSync(new URL(`${name}-look.test.ts`, dir), text);
}
