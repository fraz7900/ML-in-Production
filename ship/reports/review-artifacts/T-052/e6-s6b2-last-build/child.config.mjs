// Scratch: hands the start test's server process the fault loader, and shows what that process writes to stderr.
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

const name = process.env.FAULT;
const hook = resolve("data/t052-s6bn/child-fault.mjs");
const PAIRS = [
  ['"src/index.ts"], {', `"--import", ${JSON.stringify(hook)}, "src/index.ts"], {`],
  ["ERASING: mode },", `ERASING: mode, CHILD_FAULT: ${JSON.stringify(name)} },`],
  ['child.stderr.on("data", (chunk) => { out += String(chunk); });',
    'child.stderr.on("data", (chunk) => { out += String(chunk); process.stdout.write(String(chunk)); });'],
];

export default defineConfig({
  plugins: [{
    name: "child-fault",
    enforce: "pre",
    transform(code, id) {
      if (!id.endsWith("/src/safety/erase/app-wiring.test.ts")) return null;
      return PAIRS.reduce((text, [find, replace]) => {
        if (text.split(find).length !== 2) throw new Error(`test text not there exactly once: ${find}`);
        return text.replace(find, () => replace);
      }, code);
    },
  }],
  test: { testTimeout: 60_000, hookTimeout: 30_000 },
});
