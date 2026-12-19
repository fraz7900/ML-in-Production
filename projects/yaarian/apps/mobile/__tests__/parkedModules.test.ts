import { readFileSync } from "node:fs";
import { join } from "node:path";

import { diskHost, reachableFiles, type SourceHost } from "../test-support/importGraph";

/** Consent, call settings and quiet hours moved to T-018: they stay as files but nothing in the app may import them. */
const PARKED = ["viewmodel/consentSync", "session/quietHoursSync", "session/callSettingsWriter", "session/quietResync", "screens/ConsentToggle", "screens/SettingsScreen"];
const ROOT = join(__dirname, "..");

const reachableFromApp = () => reachableFiles(join(ROOT, "App.tsx"), diskHost);

describe("parked modules (T-018)", () => {
  it("none of them is reachable from App.tsx", () => {
    const reachable = [...reachableFromApp()].map((file) => file.slice(ROOT.length + 1).replace(/\.tsx?$/, ""));
    expect(reachable.filter((file) => PARKED.some((parked) => file === `src/${parked}`))).toEqual([]);
    expect(reachable).toContain("src/SignedInApp"); // the walk really reached the app
  });

  it("the app offers no consent toggle, receive-calls switch or quiet-hours control", () => {
    const text = [...reachableFromApp()].map((file) => readFileSync(file, "utf8")).join("\n");
    expect(text).not.toMatch(/Calls with this friend|Receive calls|Quiet hours|Save quiet hours/);
  });
});

describe("the import walk catches every import form (F-T-010-3)", () => {
  const FILES: Record<string, string> = {
    "/p/entry.ts": [
      "import a from './single';",
      'import "./side";',
      'export * from "./reexport";',
      "export { x } from './named';",
      'import type { T } from "./typeOnly";',
      'import eq = require("./eq");',
      'const t: import("./imptype").T = 1;',
      'async function f() { await import("./dyn"); require(\'./req\'); }',
      'import "./dir";',
      '// import "./commented"; and: from "./inString"',
      'const s = "import \'./inString\'";',
    ].join("\n"),
    ...Object.fromEntries(["single", "side", "reexport", "named", "typeOnly", "eq", "imptype", "dyn", "req", "commented", "inString"].map((n) => [`/p/${n}.ts`, "export {};"])),
    "/p/dir/index.tsx": "export {};",
  };
  const host: SourceHost = { fileExists: (path) => path in FILES, readFile: (path) => FILES[path] };

  it("follows single-quoted, side-effect, dynamic, require, re-export, type and index imports, and ignores comments and strings", () => {
    const reached = [...reachableFiles("/p/entry.ts", host)].sort();
    const expected = ["entry", "single", "side", "reexport", "named", "typeOnly", "eq", "imptype", "dyn", "req"].map((n) => `/p/${n}.ts`);
    expect(reached).toEqual([...expected, "/p/dir/index.tsx"].sort());
  });
});
