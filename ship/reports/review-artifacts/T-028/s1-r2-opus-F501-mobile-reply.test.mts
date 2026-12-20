// F-T-028-501 reproduction (T-028 slice 1 round 2, Opus).
// Design section 7 item 3: "No window remains: until slice 3 merges, the mobile app ignores `revision`."
// Slice 1 is the expand step, so every consumer must already ACCEPT the settings reply that slice 2 will send.
// The mobile app parses settings GET and PUT replies with `CallSettings` (apps/mobile/src/api/client.ts:224, 232).
// At e53d958 `CallSettings` is revision-free and strict, so the slice-2 reply (the settingsGet entry of
// services/backend/test-fixtures/revision-replies.json on the slice-2 branch) is rejected as invalid_response.
//
// Run from projects/yaarian at e53d958 after `npm ci --ignore-scripts` and `npm run build -w @yaarian/shared`:
//   node --import tsx --test <path-to-this-file>
// Expected (the design's guarantee): pass. Observed at e53d958: both tests fail.
import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const yaarian = process.cwd();
const { ApiClient } = await import(pathToFileURL(resolve(yaarian, "apps/mobile/src/api/client.ts")).href);
// The same module instance the mobile client imports (node_modules/@yaarian/shared -> packages/shared/dist).
const { CallSettings } = await import(pathToFileURL(resolve(yaarian, "node_modules/@yaarian/shared/dist/index.js")).href);

// The slice-2 settings GET reply (revision-replies.json, settingsGet).
const slice2Reply = { receiveCalls: false, quietHours: { startUtcMinute: 1320, endUtcMinute: 360 }, revision: 2 };
const token = "yr1_" + "t".repeat(43);

function clientReturning(body: unknown) {
  const fetchImpl = async () => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  return new ApiClient({ baseUrl: "https://api.example.test", getToken: () => token, fetchImpl });
}

test("the app's settings reply parser (CallSettings) accepts a slice-2 reply with a revision", () => {
  assert.equal(CallSettings.safeParse(slice2Reply).success, true);
});

test("ApiClient.getCallSettings and setCallSettings accept the slice-2 reply (design 7.3: the app ignores revision)", async () => {
  const client = clientReturning(slice2Reply);
  await assert.doesNotReject(client.getCallSettings());
  await assert.doesNotReject(client.setCallSettings({ receiveCalls: false, quietHours: slice2Reply.quietHours }));
});
