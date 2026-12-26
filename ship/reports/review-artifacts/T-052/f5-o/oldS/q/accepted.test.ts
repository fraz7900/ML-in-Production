// Review only (de22ac49): the profile stays open after the hello went out; the other person accepts; the app comes back to the front.
import { app, fakes, unfake, press, turn, jsonResponse, FRIEND, PROFILE } from "../a10/app";
import { makeRequest } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
beforeEach(() => fakes("android"));
afterEach(() => unfake());
const CARD = { accountId: FRIEND, handle: "quiet_owl", languages: ["en"], interests: ["music"] };
const mine = (status: string) => makeRequest({ from: PROFILE.accountId as never, to: FRIEND as never, status: status as never });
const event = { nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} };
test.each(["pending", "accepted", "declined", "expired"])("A9 sent, then the server says %s at the next reading", async (status) => {
  const a = await app(); let list: unknown[] = [];
  a.good("GET /v1/friendships", { items: [] }); a.good(`GET /v1/profiles/${FRIEND}`, CARD);
  a.answers.set("GET /v1/friend-requests", () => jsonResponse({ items: list }));
  a.answers.set("POST /v1/friend-requests", () => { list = [mine("pending")]; return jsonResponse(mine("pending"), 201); });
  const get = a.answers.get.bind(a.answers);
  a.answers.get = (line) => (line.startsWith("GET /v1/discovery") ? () => jsonResponse({ items: [CARD], nextCursor: null }) : get(line));
  const s = await a.start();
  try {
    await press(s, "Find friends"); await press(s, "Music"); await press(s, "Browse");
    (s.hosts().find((h) => typeof h.props.onClick === "function" && s.words(h).includes("quiet_owlYou"))!.props as any).onClick(event); await turn(); await turn();
    await press(s, "Send friend request"); expect(s.text()).toContain("Friend request sent.");
    list = [mine(status)]; await a.online(); await turn();
    const offered = s.button("Send friend request") !== undefined;
    console.log(`A9 ${status}: offered ${offered}`);
    expect(offered).toBe(status === "declined" || status === "expired"); // a friend is not to be asked again
  } finally { s.render(null); }
});
