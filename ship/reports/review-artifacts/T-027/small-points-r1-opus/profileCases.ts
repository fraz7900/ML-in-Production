import { clearAskedRequests, finishSendingAsked, rememberAsked, startSendingAsked } from "../src/viewmodel/askedRequests";

const down = async (): Promise<List> => { throw new Error("no"); };
const conflict: ApiClient["sendFriendRequest"] = async () => { throw new ApiError("conflict", 409); };
const askedYou = "They've already asked you. Answer under Requests.";

/** A profile whose request met a conflict while the requests could not be read, closed again. */
async function refused(send: () => ReturnType<ApiClient["sendFriendRequest"]> = conflict as never) {
  const now: { list: () => Promise<List>; send: () => ReturnType<ApiClient["sendFriendRequest"]> } = { list: down, send };
  const api = apiFor(() => now.list(), (() => now.send()) as never);
  const first = open(api);
  await first.app.pass(50);
  await first.send();
  return { api, now, first };
}
const reopened = async (api: ApiClient) => {
  const screen = open(api);
  await screen.app.pass(50);
  return screen;
};

test("C1: a good empty read offers again; a real send after it is called sent, also when opened again", async () => {
  const { api, now } = await refused();
  now.list = async () => ({ items: [] });
  const again = await reopened(api);
  expect(again.offered()).toBe(true);
  now.send = (async () => outgoing) as never;
  now.list = down;
  await again.send();
  expect(again.app.text()).toContain("Friend request sent.");
  const third = await reopened(api);
  expect(third.offered()).toBe(false);
  expect(third.app.text()).toContain(sent);
  expect(third.app.text()).not.toContain(neutral);
});

test("C2: a sign-out forgets it", async () => {
  const { api } = await refused();
  clearAskedRequests(api);
  const again = await reopened(api);
  expect(again.offered()).toBe(true);
  expect(again.app.text()).not.toContain(neutral);
  startSendingAsked(api, FRIEND);
  finishSendingAsked(api, FRIEND, true);
  await again.app.pass(50);
  expect(again.app.text()).toContain(sent);
  expect(again.app.text()).not.toContain(neutral);
});

test("C3: their request is named by a good read; opened again without one it is the neutral line", async () => {
  const { api, now } = await refused();
  now.list = async () => ({ items: [incoming] });
  const again = await reopened(api);
  expect(again.app.text()).toContain(askedYou);
  now.list = down;
  const third = await reopened(api);
  expect(third.offered()).toBe(false);
  expect(third.app.text()).toContain(neutral);
  expect(third.app.text()).not.toContain(sent);
});

test("C4: two profiles of the same person: a send that went out elsewhere is called sent in both", async () => {
  const { api } = await refused();
  const again = await reopened(api);
  expect(again.app.text()).toContain(neutral);
  rememberAsked(api, FRIEND, 1);
  await again.app.pass(50);
  expect(again.app.text()).toContain(sent);
});

test("C5: only what was sent, and no conflict: still called sent when opened again", async () => {
  const { api } = await refused((async () => outgoing) as never);
  const again = await reopened(api);
  expect(again.app.text()).toContain(sent);
  expect(again.app.text()).not.toContain(neutral);
});

test("C6: an accepted one and its end: neutral, then the offer, as before", async () => {
  const { api, now } = await refused();
  now.list = async () => ({ items: [accepted] });
  const again = await reopened(api);
  expect(again.offered()).toBe(false);
  expect(again.app.text()).toContain(neutral);
  now.list = async () => ({ items: [] });
  await again.refresh();
  expect(again.offered()).toBe(true);
  expect(again.app.text()).not.toContain(neutral);
});

test("C7: a screen that is open beside it while the conflict comes never says sent", async () => {
  const api = apiFor(down, conflict);
  const other = await reopened(api);
  const first = await reopened(api);
  await first.send();
  await other.app.pass(50);
  expect(other.offered()).toBe(false);
  expect(other.app.text()).not.toContain(sent);
  expect(other.app.text()).toContain(neutral);
});
