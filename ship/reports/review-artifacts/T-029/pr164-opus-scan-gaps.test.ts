// PR #164 (T-029 S5b) Opus round-1: which account FOR UPDATE takers under consent/** does rule S5b-1 see? Copy to services/backend/src/.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
type Edit = [file: string, from: string, to: string];
function rules(edits: Edit[]): string[] {
  const sources = production();
  for (const [file, from, to] of edits) {
    const text = sources.get(file)!;
    expect(text.split(from).length, `${file}: ${from}`).toBe(2);
    sources.set(file, text.replace(from, () => to));
  }
  return [...new Set(s0Violations(sources).map(({ rule }) => rule.split(" ")[0]!))];
}
const SWEEP = 'await lockPairKeys(db, [row.account_a, row.account_b], "shared");';
const HELPER_IMPORT: Edit = ["consent/routes.ts", "import { dbNow, lockCallKey", "import { dbNow, lockAccounts as la, lockCallKey"];
const CASES: Record<string, Edit[]> = {
  "default event authorizer (queueConsent parameter)": [["consent/routes.ts", "await keyedActiveFriendship(db, friendship.id, account);", "await activeFriendship(db, friendship.id, account);"]],
  "mutual authorizer": [["consent/routes.ts", "await keyedActiveFriendship(fresh, id, friend);", "await activeFriendship(fresh, id, friend);"]],
  "import alias": [HELPER_IMPORT, ["consent/routes.ts", SWEEP, "await la(db, row.account_a, row.account_b);"]],
  "inline authorizer inside a deliver() callback": [["consent/routes.ts", "delivery.event([recipient], { type: \"consent.updated\", state }, authorize, offer)",
    "delivery.event([recipient], { type: \"consent.updated\", state }, async (db) => { await activeFriendship(db, friendship.id, account); return true; }, offer)"]],
  "LOCK TABLE accounts": [["consent/routes.ts", SWEEP, 'await db.query("LOCK TABLE accounts IN EXCLUSIVE MODE");']],
  "FOR UPDATE split over two concatenated literals": [["consent/routes.ts", SWEEP,
    'await db.query("SELECT 1 FROM accounts WHERE id = ANY($1) " + "FOR UPDATE", [[row.account_a, row.account_b]]);']],
  "callee whose name exists again in a later file": [
    ["consent/routes.ts", SWEEP, "await takeRows(db, row.account_a, row.account_b);"],
    ["friends.ts", "export function otherFriend(", "export async function takeRows(db: PoolClient, a: string, b: string) {\n  await lockAccounts(db, a, b);\n}\n\nexport function otherFriend("],
    ["safety/routes.ts", "export function registerSafety(", "function takeRows() { return 1; }\n\nexport function registerSafety("]],
};

describe("S5b-1 coverage", () => {
  it.each(Object.entries(CASES))("sees: %s", (name, edits) => {
    const seen = rules(edits);
    console.log(`PROBE scan ${name}: ${seen.join(",") || "nothing"}`);
    expect(seen).toContain("S5b-1");
  });
});
