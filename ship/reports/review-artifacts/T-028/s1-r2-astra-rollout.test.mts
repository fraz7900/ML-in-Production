// Copy alongside compare.sh with its original prefix and run the shell script from the repository root.
// Revision-design section 7 requires pre-slice-3 mobile to tolerate slice 2 replies.
import assert from "node:assert/strict";
import test from "node:test";
import * as shared from "@yaarian/shared";
import { ApiClient } from "./apps/mobile/src/api/client.ts";

import { readFileSync } from "node:fs";
const { settingsGet, callSettingsUpdatedEvent } = JSON.parse(readFileSync("replies.json", "utf8"));
const { revision, ...body } = settingsGet;
test("wire event preserves the versioned settings", () => {
  assert.deepEqual(shared.ServerEvent.parse(callSettingsUpdatedEvent), callSettingsUpdatedEvent);
});
for (const method of ["GET", "PUT"]) {
  for (const versioned of [false, true]) {
    test(method + (versioned ? " versioned reply" : " legacy reply"), async () => {
      const reply = versioned ? settingsGet : body;
      const schema = shared.CallSettingsState ?? shared.CallSettings;
      assert.deepEqual(schema.parse(reply), reply);
      const client = new ApiClient({
        baseUrl: "", getToken: () => "fixture",
        fetchImpl: async (_, init) => {
          assert.equal(init.method, method);
          if (method === "PUT") assert.deepEqual(JSON.parse(init.body), body);
          return { ok: true, status: 200, json: async () => reply };
        },
      });
      const result = method === "GET" ? await client.getCallSettings() : await client.setCallSettings(body);
      assert.equal(result.receiveCalls, body.receiveCalls);
      assert.deepEqual(result.quietHours, body.quietHours);
    });
  }
}
