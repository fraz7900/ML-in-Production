/**
 * T-033 S3c (481, 482): every action in every state. A screen can be out of date, so the controller decides itself; an
 * action that is not allowed does nothing: no request, nothing on the phone read or changed, and the same view.
 */
import { AuthController, type SessionApi } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { INSTALL_ID } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { BASE, DAY, iso, KEY } from "../test-support/pr200";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

type State = "loading" | "storageError" | "signedOut" | "registering" | "signingOut" | "eraseFailed" | "signedIn";
type Action = "register" | "signOut" | "startOver" | "retryLoad" | "retrySignOut" | "onForeground";

const STATES: State[] = ["loading", "storageError", "signedOut", "registering", "signingOut", "eraseFailed", "signedIn"];
const ALLOWED: Record<Action, State[]> = {
  register: ["signedOut"],
  signOut: ["loading", "storageError", "signedIn"],
  // S3d, turned (501): not while a read is under way, because that read may give the sign-in back.
  startOver: ["storageError"],
  retryLoad: ["storageError"],
  retrySignOut: ["eraseFailed"],
  // S3d, turned (502): a return to the app reads again a sign-in that could not be read.
  onForeground: ["storageError", "signedIn"],
};
const ACTIONS = Object.keys(ALLOWED) as Action[];

const never = () => new Promise<never>(() => undefined);

/** A controller brought into `state`, with a count of everything it asks of the server or the phone from then on. */
async function inState(state: State) {
  const seeded = state !== "signedOut" && state !== "registering";
  const storage = memoryStorage({
    "yaarian.installId": INSTALL_ID,
    ...(seeded ? { [KEY]: JSON.stringify({ ...sessionOf("A"), expiresAt: iso(BASE + 30 * DAY) }) } : {}),
  });
  const calls: string[] = [];
  const api: SessionApi = {
    renewSession: () => (calls.push("renew"), never()),
    // The server answers the sign-out only where the case needs the erase to be over.
    deleteSession: () => (calls.push("delete"), state === "eraseFailed" ? Promise.resolve() : never()),
  };
  const time = { ms: BASE };
  const auth = new AuthController(
    new SessionStore(storage, () => INSTALL_ID),
    () => (calls.push("register"), never()),
    () => new Date(time.ms),
    undefined,
    { api, schedule: () => () => undefined },
  );
  if (state === "loading") {
    storage.gates.set(`get ${KEY}`, never());
    void auth.load();
  } else if (state === "storageError") {
    const gate = deferred<void>();
    storage.gates.set(`get ${KEY}`, gate.promise);
    void auth.load();
    gate.reject(new Error("read"));
  } else {
    await auth.load();
  }
  if (state === "registering") void auth.register(REGISTER_FORM);
  if (state === "signingOut") storage.gates.set(`delete ${KEY}`, never());
  if (state === "eraseFailed") {
    const gate = deferred<void>();
    storage.gates.set(`delete ${KEY}`, gate.promise);
    void auth.signOut();
    await flush();
    gate.reject(new Error("erase"));
  }
  if (state === "signingOut") void auth.signOut();
  await flush();
  // What the start itself asked for is out of the way: what follows is what the action does. Two days on, a renewal
  // is due, so a return to the app has something to do where it is allowed.
  calls.length = 0;
  storage.log.length = 0;
  time.ms = BASE + 2 * DAY;
  return { auth, calls, storage };
}

test.each(STATES)("the setup reaches the state %s", async (state) => {
  const { auth } = await inState(state);
  const view = auth.getView();
  const reached =
    view.state.kind === "signingOut"
      ? view.state.failed
        ? "eraseFailed"
        : "signingOut"
      : view.state.kind === "signedOut" && view.busy
        ? "registering"
        : view.state.kind;
  expect(reached).toBe(state);
});

const refused = ACTIONS.flatMap((action) => STATES.filter((state) => !ALLOWED[action].includes(state)).map((state) => [action, state] as const));

test.each(refused)("%s in %s does nothing", async (action, state) => {
  const { auth, calls, storage } = await inState(state);
  const before = auth.getView();
  void (action === "register" ? auth.register(REGISTER_FORM) : auth[action]());
  await flush();
  expect({ calls, log: storage.log }).toEqual({ calls: [], log: [] });
  expect(auth.getView()).toBe(before);
});

// Not `onForeground` when signed in: every restored sign-in starts with a renewal that is still unanswered here, and a
// return waits for it. The renewal tests (sessionRenew*.test.ts) hold what it does.
const allowed = ACTIONS.flatMap((action) => ALLOWED[action].map((state) => [action, state] as const)).filter(
  ([action, state]) => !(action === "onForeground" && state === "signedIn"),
);

// An allowed action shows at once: the view has changed by the time it returns.
test.each(allowed)("%s in %s does something", async (action, state) => {
  const { auth } = await inState(state);
  const before = auth.getView();
  void (action === "register" ? auth.register(REGISTER_FORM) : auth[action]());
  expect(auth.getView()).not.toBe(before);
});
