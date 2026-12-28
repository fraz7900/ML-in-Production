// The proof that fault h is loaded: a call that rings and that room work holds has the room word.
// @ts-nocheck
import { makeKit } from "./kit.ts";
const kit = makeKit();
it("says erase_waits_for_room for a call that rings", async () => {
  await kit.pair({ tag: "ring", removed: 100, calls: [{ state: "ringing", held: { room_cleanup: 70 } }] });
  expect(await (await kit.loopOn(kit.world.pool)).minute()).toContain("erase_waits_for_room");
});
