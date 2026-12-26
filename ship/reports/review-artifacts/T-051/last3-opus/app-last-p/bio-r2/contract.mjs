// Review only: the contract as a promise. node data/t055-opus-r1/contract.mjs
import { Bio, DiscoveryPage, FriendRequest, Friendship, ProfileCard, ProfileUpdate, bioProblem } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/packages/shared/dist/index.js";
const A = "acct_AAAAAAAAAAAAAAAAAAAAAA", B = "acct_BBBBBBBBBBBBBBBBBBBBBB", C = "acct_CCCCCCCCCCCCCCCCCCCCCC";
const card = (accountId, more = {}) => ({ accountId, handle: "calm_fox", interests: [], languages: ["en"], ...more });
const ok = (name, schema, value) => console.log(`${schema.safeParse(value).success ? "takes  " : "refuses"} ${name}`);
const friend = (opener) => ({ id: "fshp_CCCCCCCCCCCCCCCCCCCCCC", friend: B, friendHandle: "calm_fox", since: "2026-12-25T10:00:00.000Z", ...(opener === undefined ? {} : { opener }) });

ok("a page where every bio is good", DiscoveryPage, { items: [card(A), card(B, { bio: "tea" })], nextCursor: null });
ok("a page where ONE stored bio is no longer allowed by the rules (the server parses its own reply with this)", DiscoveryPage, { items: [card(A), card(B, { bio: "2010-2015" })], nextCursor: null });
ok("own card with such a bio", ProfileCard, card(A, { bio: "2010-2015" }));
ok("card, bio null", ProfileCard, card(A, { bio: null }));
ok("card, bio empty", ProfileCard, card(A, { bio: "" }));
const update = { interests: [], languages: ["en"] };
ok("update, no bio", ProfileUpdate, update);
ok("update, bio undefined", ProfileUpdate, { ...update, bio: undefined });
console.log("  parsed keys:", Object.keys(ProfileUpdate.parse({ ...update, bio: undefined })), Object.keys(ProfileUpdate.parse(update)));
ok("update, bio null", ProfileUpdate, { ...update, bio: null });
ok("update, bio empty", ProfileUpdate, { ...update, bio: "" });
ok("friendship, no opener", Friendship, friend());
ok("friendship, opener null", Friendship, friend(null));
ok("friendship, opener of a hello", Friendship, friend({ askedBy: B, introPromptId: "hi_connect" }));
ok("friendship, opener with an unknown id", Friendship, friend({ askedBy: B, introPromptId: "ask_dream" }));
ok("friendship, opener asked by a third person", Friendship, friend({ askedBy: C, introPromptId: "ask_tea" }));
ok("request with an unknown id", FriendRequest, { id: "freq_EEEEEEEEEEEEEEEEEEEEEE", from: A, to: B, introPromptId: "ask_dream", status: "pending", createdAt: "2026-12-16T10:00:00.000Z", expiresAt: "2026-12-30T10:00:00.000Z" });
for (const id of ["constructor", "toString", "__proto__"]) {
  let said; try { said = Friendship.safeParse(friend({ askedBy: B, introPromptId: id })).success; } catch (error) { said = `throws ${error.message}`; }
  console.log(`opener id ${id}: ${said}`);
}
const long = "\ufdfa".repeat(1_000_000);
let at = performance.now(); Bio.safeParse(long); console.log(`schema on 1 million letters: ${(performance.now() - at).toFixed(1)} ms`);
for (const size of [1_000, 10_000, 100_000]) { at = performance.now(); bioProblem("\ufdfa".repeat(size)); console.log(`bioProblem (the app asks it without a bound) on ${size}: ${(performance.now() - at).toFixed(1)} ms`); }
