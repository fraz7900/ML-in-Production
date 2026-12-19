import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** Consent, call settings and quiet hours moved to T-018: they stay as files but nothing in the app may import them. */
const PARKED = ["viewmodel/consentSync", "session/quietHoursSync", "session/callSettingsWriter", "session/quietResync", "screens/ConsentToggle", "screens/SettingsScreen"];
const ROOT = join(__dirname, "..");

function resolveImport(from: string, spec: string): string | null {
  const base = resolve(from, "..", spec);
  for (const candidate of [`${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/** Every source file reachable from App.tsx through relative imports. */
function reachableFromApp(): Set<string> {
  const seen = new Set<string>();
  const queue = [join(ROOT, "App.tsx")];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const match of readFileSync(file, "utf8").matchAll(/from\s+"(\.[^"]+)"/g)) {
      const target = resolveImport(file, match[1]!);
      if (target !== null) queue.push(target);
    }
  }
  return seen;
}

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
