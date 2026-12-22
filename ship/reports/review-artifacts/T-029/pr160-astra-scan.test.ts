import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { s0Violations } from "./lock-sites.js";

it("1823 S0-10 detects a second probe inside the locked mint", () => {
  const name = "rooms/routes.ts";
  const source = readFileSync(new URL(name, import.meta.url), "utf8");
  const scan = (text: string) => s0Violations(new Map([[name, text]])).filter(v => v.rule.startsWith("S0-10"));
  const lock = "await lockCall(db, id, me);";
  expect(source).toContain(lock);
  expect(scan(source)).toEqual([]);
  expect(scan(source.replace("services.media.probe(id)", "Promise.resolve(null)"))).not.toEqual([]);
  expect(scan(source.replace(lock, lock + "\n      await services.media.probe(id);"))).not.toEqual([]);
});
