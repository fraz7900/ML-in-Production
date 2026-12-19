// Copy into services/backend/src/ and run vitest run src/transport.review.test.ts
import { afterEach, expect, it, vi } from "vitest";
import { readConfig } from "./config.js";
import { liveKitMedia, RoomCreateNotSent } from "./rooms/media.js";

const media = liveKitMedia(readConfig({ NODE_ENV: "test", DEPLOY_ENV: "test" }));
function reply(body: unknown) {
  vi.stubGlobal("fetch", async () => Response.json(body));
}
afterEach(() => { vi.unstubAllGlobals(); });

it("F-T-019-401 ListParticipants error envelope cannot confirm absence", async () => {
  reply({ code: "unavailable", msg: "upstream unavailable" });
  await expect(media.participants("call_a")).rejects.toThrow();
});
it("F-T-019-401 ListRooms envelope cannot prove no participants", async () => {
  reply({ rooms: [{ name: "call_a", sid: "RM_one" }] });
  await expect(media.participants("call_a")).rejects.toThrow();
});
it("F-T-019-401 ListParticipants envelope cannot prove no rooms", async () => {
  reply({ participants: [{ identity: "cp_1", sid: "PA_1" }] });
  await expect(media.rooms(["call_a"])).rejects.toThrow();
});
it("F-T-019-401 ListRooms error envelope cannot confirm absence", async () => {
  reply({ code: "unavailable", msg: "upstream unavailable" });
  await expect(media.rooms(["call_a"])).rejects.toThrow();
});
it("F-T-019-401 occupied fails closed on ambiguous success", async () => {
  reply({ code: "internal", msg: "not a participant list" });
  await expect(media.occupied("call_a")).rejects.toMatchObject({ status: 503 });
});
it("F-T-019-402 no empty participant identity", async () => {
  reply({ participants: [{ identity: "", sid: "PA_1" }] });
  await expect(media.participants("call_a")).rejects.toThrow();
});
it("F-T-019-402 occupied must reject unusable entries", async () => {
  reply({ participants: [{ identity: "", sid: "PA_1" }] });
  await expect(media.occupied("call_a")).rejects.toMatchObject({ status: 503 });
});
it("F-T-019-402 no empty room name", async () => {
  reply({ rooms: [{ name: "", sid: "RM_one" }] });
  await expect(media.rooms(["call_a"])).rejects.toThrow();
});
it("F-T-019-403 a probe cannot decide between two SIDs for the same name", async () => {
  reply({ rooms: [{ name: "call_a", sid: "RM_old", metadata: "old" }, { name: "call_a", sid: "RM_new", metadata: "new" }] });
  await expect(media.probe("call_a")).rejects.toThrow();
});
it.each(["", undefined, null, 1])("reject SID %j for every generation", async (sid) => {
  const room = { name: "call_a", sid, metadata: "nonce" };
  reply(room);
  await expect(media.open("call_a", "nonce")).rejects.not.toBeInstanceOf(RoomCreateNotSent);
  reply({ rooms: [room] });
  await expect(media.probe("call_a")).rejects.toThrow();
  reply({ participants: [{ identity: "cp_a", sid }] });
  await expect(media.participants("call_a")).rejects.toThrow();
  await expect(media.occupied("call_a")).rejects.toMatchObject({ status: 503 });
});
