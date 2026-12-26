// Review only, F-T-052-286: a chat or a profile is opened, with the real React and nothing of the app changed.
import { app, fakes, unfake, press, turn, FRIEND, type Screen } from "./app";
import { FRIENDSHIP, makeMessage } from "../../projects/yaarian/apps/mobile/test-support/fixtures";

const CARD = { accountId: FRIEND, handle: "calm_fox", interests: ["music"], languages: ["en"] };
beforeEach(() => fakes());
afterEach(() => unfake());

test("a chat that is opened is on the screen, and nothing throws", async () => {
  const a = await app();
  a.good(`GET /v1/friendships/${FRIENDSHIP}/messages`, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] });
  const s = await a.start();
  try {
    expect(s.text()).toContain("calm_fox");
    await press(s, "calm_fox");
    await turn();
    expect(s.errors.map(String)).toEqual([]);
    expect(s.text()).toContain("hello abc");
  } finally {
    s.render(null);
  }
});

const tapCard = async (s: Screen) => {
  const card = s.hosts().find((host) => typeof host.props.onClick === "function" && s.words(host).startsWith("calm_fox"));
  if (card === undefined) throw new Error(`no card in ${s.text()}`);
  card.props.onClick({ nativeEvent: {}, stopPropagation: () => undefined, preventDefault: () => undefined, persist: () => undefined });
  await turn();
  await turn();
};

test("Report on an opened profile opens the form, and nothing throws", async () => {
  const a = await app();
  const discovery = (line: string) => line.startsWith("GET /v1/discovery");
  const get = a.answers.get.bind(a.answers);
  a.answers.get = ((line: string) => (discovery(line) ? () => new Response(JSON.stringify({ items: [CARD], nextCursor: null })) : get(line))) as never;
  a.good(`GET /v1/profiles/${FRIEND}`, CARD);
  const s = await a.start();
  try {
    await press(s, "Find friends");
    await press(s, "music");
    await press(s, "Browse");
    await tapCard(s);
    expect(s.button("Report")).toBeDefined();
    await press(s, "Report");
    await turn();
    expect(s.errors.map(String)).toEqual([]);
    expect(s.text()).toContain("What is the problem?");
  } finally {
    s.render(null);
  }
});
