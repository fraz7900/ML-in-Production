// Builds story.probe.ts: the unchanged fixtures of f7-story.test.ts (all above its first test) and my probes under them.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const source = readFileSync(here("../../projects/yaarian/services/backend/src/safety/erase/f7-story.test.ts"), "utf8");
const src = "../../projects/yaarian/services/backend/src/";
const fixtures = source.slice(0, source.indexOf("it.skipIf(skipDbTests)"))
  .replaceAll('from "../../', `from "${src}`).replaceAll('from "./', `from "${src}safety/erase/`);
writeFileSync(here("./story.probe.ts"), fixtures + readFileSync(here("./probes.part.ts"), "utf8"));

// clock.probe.ts: f7-clock.test.ts with ONE change, a test process that stands still for 300 ms (a busy machine) between
// "the job still waits" and the release. The product is untouched, so every red here is a false one.
const clock = readFileSync(here("../../projects/yaarian/services/backend/src/safety/erase/f7-clock.test.ts"), "utf8");
const anchor = "        expect(retained).toEqual(intact);\n";
if (clock.split(anchor).length !== 2) throw new Error("anchor");
writeFileSync(here("./clock.probe.ts"), clock.replace(anchor, `        await delay(300);\n${anchor}`)
  .replaceAll('from "../../', `from "${src}`).replaceAll('from "./', `from "${src}safety/erase/`));
