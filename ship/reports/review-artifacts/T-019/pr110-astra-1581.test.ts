// Copy into backend/src and run vitest run src/pr110-astra-1581.test.ts on 2e80e75 and ddea96a.
import { createHash } from "node:crypto";
import { AccessToken } from "livekit-server-sdk";
import { expect, it } from "vitest";
import { readConfig } from "./config.js";
import { joinChecker } from "./rooms/join-check.js";
import { buildWebhookApp } from "./rooms/webhook.js";
import type { Services } from "./services.js";

it("a failed first replacement write cannot leave only the sweep without the R12 alert", async () => {
  const config = readConfig({ DEPLOY_ENV: "test" });
  const logs: string[] = [];
  let writes = 0;
  let lists = 0;
  const query = async (sql: string, args?: string[]) => {
    if (sql.includes("INSERT INTO livekit_inbox") && args?.includes("PA_new")) {
      writes++;
      throw new Error("storage unavailable");
    }
    return { rows: [] };
  };
  const svc = { config, pool: { query, connect: async () => ({ query, release() {} }) },
    media: { rooms: async () => [{ name: "R", sid: "RM_1" }],
      participants: async () => { lists++; return [{ identity: "u", sid: "PA_new" }]; } },
    warnRoomCleanup() {}, warnUnpersistedRemoval() { logs.push("livekit_removal_unpersisted"); }
  } as unknown as Services;
  const app = buildWebhookApp({ config, pool: { connect: async () => { throw new Error("intake down"); } } as unknown as Services["pool"],
    log: (line) => logs.push(line), ...joinChecker(svc) });
  const payload = JSON.stringify({ id: "EV_old", event: "participant_joined", createdAt: String(Math.floor(Date.now()/1000)),
    room: { name: "R", sid: "RM_1" }, participant: { identity: "u", sid: "PA_old" } });
  const jwt = new AccessToken(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET, { ttl: 60 });
  jwt.sha256 = createHash("sha256").update(payload).digest("base64");
  try {
    const reply = await app.inject({ method: "POST", url: "/internal/livekit", payload,
      headers: { "content-type": "application/webhook+json", authorization: await jwt.toJwt() } });
    expect(reply.statusCode).toBe(503);
    expect([lists, writes]).toEqual([1, 1]);
  } finally { await app.close(); }
  expect(logs.join("")).toContain("livekit_inbox_unavailable");
  expect(logs.join("")).toContain("livekit_removal_unpersisted");
});
