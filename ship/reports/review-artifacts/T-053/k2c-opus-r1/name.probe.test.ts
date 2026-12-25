// The form of YAARIAN_TEST_DATABASE: what passes, what does not, and which database the helper opens.
import { expect, it } from "vitest";

import { testDatabaseName, testDatabaseUrl } from "@src/test-db.js";

const tried = (name: string | undefined) => {
  try { return testDatabaseName({ YAARIAN_TEST_DATABASE: name } as NodeJS.ProcessEnv); } catch (error) { return `refused: ${(error as Error).message}`; }
};

it("takes only names of the form", async () => {
  const bad = ["", " ", "yaarian", "yaarian_", "Yaarian_x", "yaarian_X", "yaarian_x ", " yaarian_x", "yaarian_x\n", "yaarian_x\0", "yaarian_x;DROP DATABASE yaarian",
    `yaarian_x" WITH OWNER x`, "yaarian_x-y", "yaarian_é", "yaarian_ı", "postgres", "template1", "yaarian/x", "yaarian_x?options=1", "yaarian_x%00", `yaarian_${"a".repeat(56)}`];
  const passed = bad.filter((name) => !tried(name).startsWith("refused"));
  const good = ["yaarian_a", "yaarian_t009_test", "yaarian_k2c_opus", `yaarian_${"a".repeat(55)}`, "yaarian_production", "yaarian_staging", "yaarian_prod"].map((name) => `${name.length} ${tried(name)}`);
  process.stderr.write(`NAMES passed ${JSON.stringify(passed)} good ${JSON.stringify(good, null, 1)} default ${tried(undefined)}\n`);
  expect(passed).toEqual([]);
  expect(tried(undefined)).toBe("yaarian_t009_test");
  const url = await testDatabaseUrl();
  expect([url.pathname, url.searchParams.get("options")]).toEqual(["/yaarian_k2c_opus", null]);
});
