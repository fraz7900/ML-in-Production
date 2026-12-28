import { defineConfig } from "vitest/config";

// Private repos get 2-core runners, so Vitest defaults to 1 worker; backend tests mostly wait (D-317).
// A run from projects/yaarian without --root services/backend does not read this file.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts","review.test.ts"],
    ...(process.env.CI ? { maxWorkers: 4 } : {}),
    testTimeout: 15_000,
    hookTimeout: 15_000,
  },
});
