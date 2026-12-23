// Time of the Metro filter for one long line without spaces: before (cf805727) and now.
import { join } from "node:path";
for (const [who, file] of [["before", "./old-filter.ts"], ["now", "../../projects/yaarian/scripts/phone-test-filter.ts"]] as const) {
  const { filterLogLine } = await import(join(import.meta.dirname, file));
  for (const [name, unit] of [["letters", "abcdefgh"], ["base64", "aB3xY9kL"]] as const) for (const size of [20_000, 40_000]) {
    const began = performance.now(); filterLogLine(unit.repeat(size / 8), ["R5CT10ABCDE"]);
    console.log(`${who} ${name} ${size}: ${Math.round(performance.now() - began)} ms`);
  }
}
