// Place beside config.ts in services/backend/src.
import { expect, it } from "vitest";

import { readConfig } from "./config.js";

it.each(["FILES_MAX_TOTAL_MB", "FILES_MAX_EVIDENCE_MB"])("F-T-056-260 refuses %s below 1 even when off", (name) => {
  expect(() => readConfig({ DEPLOY_ENV: "test", FILES: "off", [name]: "0.99999999999999999" })).toThrow();
});
