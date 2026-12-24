// Review only: a wrong order that S0-13 accepts really deadlocks in the database.
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

import { lockMembership, lockPairKeys, lockTalkKeys } from "./db.js";
import { s0Violations } from "./lock-sites.js";
import { isolatedDatabase } from "./test-db.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
it("a pair key taken behind the talk keys: the scan is silent, the database ends one side (40P01)", async () => {
  const sources = new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
    .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
  sources.set("talk/x.ts", `export async function askToTalk(db, a, b, c) {
  await lockPairKeys(db, [a, b], "shared");
  await lockTalkKeys(db, a, b);
  await lockMembership(db, a, c);
}
`);
  expect(s0Violations(sources)).toEqual([]);

  const s = await isolatedDatabase();
  const account = async () => {
    const id = `acct_${randomUUID()}`;
    await s.pool.query("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $2, '2026-12-16', true)", [id, id.slice(0, 24)]);
    return id;
  };
  const [a, b, c] = [await account(), await account(), await account()];
  const [wrong, create] = [await s.pool.connect(), await s.pool.connect()];
  try {
    await wrong.query("BEGIN"); await create.query("BEGIN");
    await lockPairKeys(wrong, [a, b], "shared");
    await lockTalkKeys(wrong, a, b);
    await lockPairKeys(create, [a, c], "shared"); // an ordinary create of A and C
    const both = await Promise.allSettled([lockTalkKeys(create, a, c), lockMembership(wrong, a, c)]);
    expect(both.filter((one) => one.status === "rejected").map((one) => (one as PromiseRejectedResult).reason.code)).toEqual(["40P01"]);
  } finally {
    await wrong.query("ROLLBACK"); await create.query("ROLLBACK");
    wrong.release(); create.release();
    await s.close();
  }
});
