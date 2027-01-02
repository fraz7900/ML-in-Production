const HISTORY = `GET /v1/friendships/${FRIENDSHIP}/messages`;
const listen = () => {
  jest.replaceProperty(Platform, "OS", "ios");
  const said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  return () => said.mock.calls.map(([line]) => String(line));
};

it("S1 an ordinary removal", async () => {
  const said = listen();
  const a = await app();
  await a.open();
  await a.remove();
  await a.shown.pass(200);
  console.log("SEEN S1", JSON.stringify(said()));
  a.shown.unmount();
});

it("S2 an unclear one, answered by the list after the time limit", async () => {
  const said = listen();
  const a = await app();
  await a.open();
  a.held(REMOVE, () => new Response(null, { status: 204 }));
  await a.remove();
  await a.press("Back");
  a.good(LIST, { items: [OWL] });
  await a.shown.pass(SAFETY_ANSWER_LIMIT_MS);
  console.log("SEEN S2", JSON.stringify(said()));
  a.good(LIST, { items: [FOX, OWL] });
  await a.catchUp();
  console.log("SEEN S2 back", JSON.stringify(said()));
  a.shown.unmount();
});

it("S3 a chat closed by its history, and an older list after it", async () => {
  const said = listen();
  const a = await app();
  a.no(REMOVE, 503);
  await a.open();
  await a.remove();
  a.no(LIST, 503);
  const before = a.held(LIST, () => jsonResponse({ items: [FOX, OWL] }));
  a.no(HISTORY, 404);
  mockSockets.at(-1)!.onStatus("open");
  await a.shown.pass(200);
  before();
  await a.shown.pass(200);
  console.log("SEEN S3", JSON.stringify(said()));
  a.shown.unmount();
});
