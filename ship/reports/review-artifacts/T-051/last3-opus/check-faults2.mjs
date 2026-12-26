// Review only: is each text of the second list in its file exactly once?
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const list = createRequire(import.meta.url)("./app-last-q/faults2.js");
const app = new URL("../../projects/yaarian/apps/mobile/", import.meta.url).pathname;
for (const [name, value] of Object.entries(list)) {
  const text = readFileSync(value.file === "App.tsx" ? `${app}App.tsx` : `${app}src/${value.file}`, "utf8");
  const places = text.split(value.from).length - 1;
  if (places !== 1) console.log(name, places, "places in", value.file);
}
console.log(Object.keys(list).join(","));
