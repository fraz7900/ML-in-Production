// setupFile of the throw-away comparison: every call of the scan runs the old and the new code and compares them.
import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
// afterAll, expect and vi are globals in this run.

const calls = vi.hoisted(() => []);

vi.mock("../../projects/yaarian/services/backend/src/lock-sites.ts", async () => {
  const before = await import("./old-lock-sites.ts");
  const after = await import("./counted-lock-sites.ts");
  const both = (name) => (...args) => {
    const input = createHash("sha256").update(JSON.stringify(args.map((a) => (a instanceof Map ? [...a] : a)))).digest("hex");
    const old = JSON.stringify(before[name](...args));
    const result = after[name](...args);
    const same = old === JSON.stringify(result);
    calls.push({ name, input, same, found: result.length });
    if (!same) throw new Error(`srv5: ${name} differs`);
    return result;
  };
  return { scanSource: both("scanSource"), keyCastViolations: both("keyCastViolations"), s0Violations: both("s0Violations") };
});

afterAll(() => {
  const memories = (globalThis.srv5Memories ?? []).map((map) => ({
    entries: map.size,
    keyChars: [...map.keys()].reduce((sum, key) => sum + key.length, 0),
  }));
  appendFileSync(new URL("./logs/compare.jsonl", import.meta.url),
    `${JSON.stringify({ file: expect.getState().testPath?.split("/").at(-1), calls, memories })}\n`);
});
