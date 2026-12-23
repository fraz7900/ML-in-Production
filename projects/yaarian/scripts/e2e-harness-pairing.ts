/**
 * T-039 S4.1: the harness's pairing steps, run by two Node clients against a real backend with the settings of the phone
 * command. Run: `npx tsx scripts/e2e-harness-pairing.ts` (needs the local Postgres and Redis).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { ApiClient } from "../apps/mobile/src/api/client.js";
import { pairPhones } from "../apps/mobile/dev/pairing.js";
import { withBackend } from "./e2e-backend.js";
import { DEFAULT_PHONE_CALL_TEST_BACKEND_OPTIONS } from "./phone-call-test.js";

async function phone(base: URL, handle: string) {
  const root = new ApiClient({ baseUrl: base.origin, getToken: () => null });
  const account = await root.register({
    installId: randomUUID(),
    // Not from the app's `config.ts`, which needs `__DEV__`: any well-formed values will do here.
    clientVersion: "1.0.0",
    handle,
    declaredAdult: true,
    acceptedTermsVersion: "2026-12-01",
  });
  const api = root.forSession(account.sessionToken);
  const pair = () =>
    pairPhones({ api, me: account.accountId, requestMicrophone: async () => "granted", pollMs: 500, stepLimitMs: 30_000 });
  return { api, pair };
}

await withBackend(async (base) => {
  const phones = await Promise.all([phone(base, "TesterAlpha"), phone(base, "TesterBravo")]);
  const results = await Promise.all(phones.map(({ pair }) => pair()));
  for (const [index, result] of results.entries()) {
    assert.ok(result.ok, `phone ${index + 1} stopped: ${JSON.stringify(result)}`);
    const consent = await phones[index]!.api.getCallConsent(result.friendship.id);
    assert.equal(consent.mutual, true);
  }
  console.log("PASS two phones: friends, warmed up, call consent mutual");
}, DEFAULT_PHONE_CALL_TEST_BACKEND_OPTIONS);
