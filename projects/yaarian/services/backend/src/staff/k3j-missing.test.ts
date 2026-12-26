// T-053 K3j (T-055 b2): missing tests for 183 (narrow), 184 (raw bio in confirmation), and 173 (4 faults).
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import { decisionsOn } from "./decisions.js";
import { runMenu } from "./menu.js";
import { readFixtures } from "./test-read-fixtures.js";

describe.skipIf(skipDbTests)("T-053 K3j: 183, 184, and 173 missing coverage", { timeout: 60_000 }, () => {
  const t = readFixtures();
  const staff = { staff: "s1" };
  const write = (id: string, bio: string) => t.sql("UPDATE accounts SET bio = $2 WHERE id = $1", [id, bio]);

  async function play(
    keys: Array<string | ((p: string, setW: (v: number) => void) => string | Promise<string>)>,
    initialWidth = 80,
  ) {
    let w = initialWidth;
    const out: string[] = [];
    await runMenu({
      pool: t.pool, reader: staff, act: decisionsOn(t.pool, "s1"), retentionDays: 30, adultsOnly: false,
      terminal: {
        width: () => w,
        print: (lines) => out.push(...lines),
        clear: () => out.push("---"),
        ask: async (p) => {
          out.push(p);
          const k = keys.shift();
          if (k === undefined) throw new Error(`unexpected prompt: ${p}`);
          return typeof k === "string" ? k : await k(p, (v) => { w = v; });
        },
      },
    });
    return out.join("\n");
  }

  it("183: narrow window hides e and prints no bio or handle; shrinking before word refuses", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await write(b.id, "SecretBioText");
    await t.report(a, b, { context: "profile", bio: "CopyOnlyBio" });
    const narrow = await play(["1", "1", "b", "b", "q"], 18);
    expect(narrow).not.toContain("e empty bio");
    expect(narrow).not.toContain("SecretBioText");
    expect(narrow).not.toContain("CopyOnlyBio");
    expect(narrow).not.toContain(b.handle);
    await play([
      "1", "1", "e",
      (p, setW) => { expect(p).toContain("Type empty"); setW(18); return "empty"; },
      "b", "b", "q",
    ]);
    expect((await t.sql("SELECT bio FROM accounts WHERE id = $1", [b.id]))[0].bio).toBe("SecretBioText");
  });

  it("184: confirmation screen between e and Type empty frames the bio", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await write(b.id, "hello\nDone.\n\u001b[2J");
    await t.report(a, b, { context: "profile", bio: "kept" });
    const out = await play(["1", "1", "e", "no", "b", "b", "q"]);
    const confirm = out.slice(out.lastIndexOf("Empty the bio"));
    expect(confirm).toContain("│ hello");
    expect(confirm).toContain("│ Done.");
    expect(confirm).not.toMatch(/^Done\.$/m);
    expect(confirm).not.toContain("\u001b[2J");
  });

  it("173: newer account bio is shown, named in confirmation, shown as text, and logged by newer id", async () => {
    const phone = randomUUID();
    const [a, old, newer] = [await t.account(), await t.account(phone, "closed"), await t.account(phone)];
    await write(old.id, "OldAccountBio");
    await write(newer.id, "NewerAccountBio");
    await t.report(a, old, { context: "profile", bio: "KeptAtReport" });
    const out = await play(["1", "1", "e", "empty", "b", "b", "q"]);
    // b2-bio-of-the-old-account: report shows newer account's bio, not old account's.
    expect(out).toContain("NewerAccountBio");
    expect(out).not.toContain("OldAccountBio");
    // b2-newer-unsaid & b2-text-not-in-question: confirmation names newer account and shows bio text.
    const confirm = out.slice(out.lastIndexOf("Empty the bio"));
    expect(confirm).toContain("This is a newer account of the same phone.");
    expect(confirm).toContain("The bio that is emptied:");
    expect(confirm).toContain("│ NewerAccountBio");
    expect(confirm).toContain(newer.handle);
    // b2-logged-old-account: staff_log row records the newer account id.
    const log = await t.sql("SELECT account_id FROM staff_log WHERE action = 'empty_bio'");
    expect(log).toEqual([{ account_id: newer.id }]);
  });
});
