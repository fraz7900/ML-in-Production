import { FriendRequest, FriendRequestAnswer } from "../../projects/yaarian/packages/shared/dist/index.js";
import { readFileSync } from "node:fs";
const made = readFileSync(new URL("../../projects/yaarian/packages/shared/src/contracts.test.ts", import.meta.url), "utf8")
  .split("\n").find((line) => line.startsWith("const id = "));
const id = new Function(`${made.replace(/: string/gu, "")}; return id;`)();
const [alice, bob, friendshipId, requestId] = [id("acct", "a"), id("acct", "b"), id("fshp", "s"), id("freq", "r")];
const ts = "2026-12-17T00:00:00Z";
const request = { id: requestId, from: alice, to: bob, introPromptId: "ask_tea", status: "accepted", createdAt: ts, expiresAt: ts };
const friendship = { id: friendshipId, friend: alice, friendHandle: "chai_lover", since: ts };
const opener = { askedBy: alice, introPromptId: "ask_tea" };
const says = (name, schema, value) => {
  try { const out = schema.safeParse(value); console.log(out.success ? "takes  " : "refuses", name, out.success ? "" : out.error.issues.map((one) => one.message).join("; ")); }
  catch (error) { console.log("THROWS ", name, error.message); }
};
says("control: a full answer", FriendRequestAnswer, { ...request, friendship: { ...friendship, opener } });
says("app of tomorrow, server of today: accepted without friendship", FriendRequestAnswer, request);
says("app of today after it dropped the new key", FriendRequest, request);
says("app of today if it did not drop it", FriendRequest, { ...request, friendship });
says("a question, but no opener", FriendRequestAnswer, { ...request, friendship });
says("an opener with another question", FriendRequestAnswer, { ...request, friendship: { ...friendship, opener: { ...opener, introPromptId: "ask_song" } } });
says("an opener asked by the one who accepts", FriendRequestAnswer, { ...request, friendship: { ...friendship, opener: { ...opener, askedBy: bob } } });
says("an opener though the request said hello", FriendRequestAnswer, { ...request, introPromptId: "new_here", friendship: { ...friendship, opener } });
says("a later question in the request", FriendRequestAnswer, { ...request, introPromptId: "ask_moon", friendship });
says("a later question in both", FriendRequestAnswer, { ...request, introPromptId: "ask_moon", friendship: { ...friendship, opener: { ...opener, introPromptId: "ask_moon" } } });
says("an unknown key in the friendship", FriendRequestAnswer, { ...request, friendship: { ...friendship, opener, note: 1 } });
says("friendship null", FriendRequestAnswer, { ...request, status: "declined", friendship: null });
