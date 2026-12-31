// Place in services/backend/src/safety beside test-unfriend.ts.
import { expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import { unfriendWorld } from "./test-unfriend.js";

it.skipIf(skipDbTests)("F-T-027-321 a body with an unknown key cannot remove a friendship", async () => {
  const w = await unfriendWorld();
  try {
    const call = await w.call("accepted");
    const reply = await w.app.inject({
      method: "DELETE", url: `/v1/friendships/${call.friendshipId}`,
      headers: { authorization: `Bearer ${call.caller.sessionToken}` },
      payload: { extra: true },
    });
    expect({
      status: reply.statusCode, body: reply.body, friendship: await w.stored(call.friendshipId),
      call: await w.callState(call.id),
    }).toEqual({
      status: 400, body: '{"error":"invalid_request"}', friendship: { removed: false, consents: 2 },
      call: "accepted",
    });
  } finally {
    await w.close();
  }
}, 60_000);
