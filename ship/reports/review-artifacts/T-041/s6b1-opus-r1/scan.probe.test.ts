// Reviewer's probe: does the lock-site scan notice an action without the pair keys, or with one person's key only?
import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

import { s0Violations } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/src/lock-sites.js";

const SRC = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/src/";
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
it("scan of end.ts with a fault", () => {
  const end = production().get("talk/end.ts")!;
  const keys = 'await lockPairKeys(db, [two.requester, two.recipient], "shared");';
  expect(end).toContain(keys);
  const rules = (text: string) => s0Violations(new Map(production()).set("talk/end.ts", text)).map(({ rule }) => rule);
  console.log("scan unchanged:", rules(end));
  console.log("scan no keys:", rules(end.replace(keys, "")));
  console.log("scan own key only:", rules(end.replace(keys, 'await lockPairKeys(db, [me], "shared");')));
  const row = 'const row = await one<TalkRow>(db, "SELECT * FROM talk_requests WHERE id = $1 FOR UPDATE", [id]);';
  expect(end).toContain(row);
  console.log("scan keys after the row:", rules(end.replace(keys, "").replace(row, `${row}\n  ${keys}`)));
});
