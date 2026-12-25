// T-053 K2e: which database the tests use.
import { expect, it, vi } from "vitest";

import { testDatabaseName, testDatabaseUrl } from "./test-db.js";

it("takes the test database from YAARIAN_TEST_DATABASE, else today's", () => {
  expect(testDatabaseName({})).toBe("yaarian_t009_test");
  expect(testDatabaseName({ YAARIAN_TEST_DATABASE: "yaarian_k2e_test" })).toBe("yaarian_k2e_test");
  // The name goes into CREATE DATABASE as it stands, and must not reach a database that is not a test one of ours.
  for (const name of ["", "postgres", "yaarian", "yaarian_", "yaarian_Test", "yaarian_a-b", "yaarian_a; DROP DATABASE x",
    `yaarian_${"a".repeat(56)}`,
    // F-T-053-316, F-T-051-211: a name ends in _test, and never says live, production or staging.
    "yaarian_app", "yaarian_dev", "yaarian_testing", "yaarian_production", "yaarian_staging", "yaarian_prod_test",
    "yaarian_staging_test", "yaarian_live_test", "yaarian_v2", "yaarian_main_b2", "yaarian_k2c_opus", "yaarian_t009"]) {
    expect(() => testDatabaseName({ YAARIAN_TEST_DATABASE: name }), name).toThrow("YAARIAN_TEST_DATABASE");
  }
  for (const name of ["yaarian_j1_test", "yaarian_t009_test", "yaarian_h10b_review_test", "yaarian_x_test"]) {
    expect(testDatabaseName({ YAARIAN_TEST_DATABASE: name })).toBe(name);
  }
});

it("asks that one place before it reaches any database", async () => {
  vi.stubEnv("YAARIAN_TEST_DATABASE", "postgres");
  try {
    await expect(testDatabaseUrl()).rejects.toThrow("YAARIAN_TEST_DATABASE");
  } finally {
    vi.unstubAllEnvs();
  }
});
