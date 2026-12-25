// T-053 K2e: which database the tests use.
import { expect, it } from "vitest";

import { testDatabaseName } from "./test-db.js";

it("takes the test database from YAARIAN_TEST_DATABASE, else today's", () => {
  expect(testDatabaseName({})).toBe("yaarian_t009_test");
  expect(testDatabaseName({ YAARIAN_TEST_DATABASE: "yaarian_k2e_test" })).toBe("yaarian_k2e_test");
  // The name goes into CREATE DATABASE as it stands, and must not reach a database that is not a test one of ours.
  for (const name of ["", "postgres", "yaarian", "yaarian_", "yaarian_Test", "yaarian_a-b", "yaarian_a; DROP DATABASE x",
    `yaarian_${"a".repeat(56)}`]) {
    expect(() => testDatabaseName({ YAARIAN_TEST_DATABASE: name }), name).toThrow("YAARIAN_TEST_DATABASE");
  }
});
