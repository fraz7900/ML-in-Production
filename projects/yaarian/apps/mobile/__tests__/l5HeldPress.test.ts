/** T-054 L5: red-first tests for F-T-054-91, 92, 93, 94, and F-T-055-157. */
jest.mock("react", () => jest.requireActual("../../../node_modules/react"));
import { mount } from "../test-support/realApp/mount";
import * as React from "react";
import { TextInput } from "react-native";

import type { ApiClient } from "../src/api/client";
import { DiscoveryScreen } from "../src/screens/DiscoveryScreen";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { BLOCK_CONFIRM_TEXT } from "../src/ui/ReportPanel";
import { colours } from "../src/ui/theme";
import { faults } from "../test-support/lookWalk";
import { makeRequest } from "../test-support/fixtures";

const ME = "acct_AAAAAAAAAAAAAAAAAAAAAA";
const OTHER = "acct_FFFFFFFFFFFFFFFFFFFFFF";
const CATALOG = { interests: ["music"], languages: ["en", "ur"] };
const OWL = { accountId: OTHER, handle: "quiet_owl", interests: ["music"], languages: ["en", "ur"], bio: "Tea lover" };

beforeAll(() => jest.useFakeTimers());
afterAll(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const buttonOf = (app: ReturnType<typeof mount>, label: string) =>
  app.drawn().find(({ type, props, words }) => type === "View" && props.accessibilityRole === "button" && words === label);

const rawButtonOf = (app: ReturnType<typeof mount>, label: string) =>
  app.drawn().find(({ props, words }) => typeof props.onPress === "function" && (props.label ?? words) === label);

const pressOf = (app: ReturnType<typeof mount>) => async (label: string) => {
  const found = rawButtonOf(app, label);
  expect(found).toBeDefined();
  (found!.props.onPress as () => void)();
  await app.pass(50);
};

function makeHost<P extends object>(Comp: React.ComponentType<P>, initial: P) {
  let setProps: ((next: Partial<P>) => void) | undefined;
  const Host = () => {
    const [props, set] = React.useState<P>(initial);
    setProps = (next) => set((now) => ({ ...now, ...next }));
    return React.createElement(Comp, props);
  };
  const app = mount(React.createElement(Host));
  const update = async (next: Partial<P>) => {
    setProps?.(next);
    await app.pass(50);
  };
  return { app, update };
}

it("F-T-054-91: a held Send press whose effective hello changes before release sends nothing", async () => {
  const sent: unknown[] = [];
  const api = {
    getProfile: async () => OWL,
    sendFriendRequest: async (body: unknown) => {
      sent.push(body);
      return makeRequest({ from: OTHER });
    },
  } as unknown as ApiClient;

  const { app, update } = makeHost(ProfileScreen, {
    api,
    profile: OWL,
    own: { languages: ["en", "ur"], interests: ["music"] },
    onBack: jest.fn(),
  });
  await app.pass(50);
  await pressOf(app)("Choose other words");
  await pressOf(app)("We both speak English!");
  await pressOf(app)("Choose other words");

  // Finger goes down on "Send friend request" while "We both speak English!" is offered.
  const sendBefore = rawButtonOf(app, "Send friend request")!;
  expect(sendBefore).toBeDefined();
  (sendBefore.props.onPressIn as (() => void) | undefined)?.();

  // Before release, own profile drops English so the preview falls back to "Hi! I'd like to connect".
  await update({ own: { languages: ["ur"], interests: ["music"] } });
  expect(app.text()).toContain("Hi! I'd like to connect");

  // Releasing the stale touch must NOT send the fallback hello.
  const sendAfter = rawButtonOf(app, "Send friend request")!;
  (sendAfter.props.onPress as () => void)();
  await app.pass(50);
  expect(sent).toEqual([]);
  app.unmount();
});

it("F-T-054-92: a second tap 100ms after closing Ask a question does not send a friend request", async () => {
  let clock = 1_000;
  const sent: unknown[] = [];
  const api = {
    getProfile: async () => OWL,
    sendFriendRequest: async (body: unknown) => {
      sent.push(body);
      return makeRequest({ from: OTHER });
    },
  } as unknown as ApiClient;

  const app = mount(React.createElement(ProfileScreen, { api, profile: OWL, own: CATALOG, onBack: jest.fn(), now: () => clock }));
  await app.pass(50);
  await pressOf(app)("Ask a question");
  await pressOf(app)("Ask a question");
  clock += 100;
  await app.pass(50);
  await pressOf(app)("Send friend request");
  expect(sent).toEqual([]);
  // After the guard expires, an intentional tap sends.
  clock += 600;
  await app.pass(50);
  await pressOf(app)("Send friend request");
  expect(sent).toHaveLength(1);
  app.unmount();
});

it("F-T-054-93: Ask a question stays in the same mounted Row when the list opens and closes", async () => {
  const api = { getProfile: async () => OWL } as unknown as ApiClient;
  const app = mount(React.createElement(ProfileScreen, { api, profile: OWL, own: CATALOG, onBack: jest.fn() }));
  await app.pass(50);
  const before = buttonOf(app, "Ask a question")!;
  await pressOf(app)("Ask a question");
  const opened = buttonOf(app, "Ask a question")!;
  expect(opened.depth).toBe(before.depth);
  expect((opened.props.accessibilityState as { expanded?: boolean } | undefined)?.expanded).toBe(true);
  await pressOf(app)("Ask a question");
  const closed = buttonOf(app, "Ask a question")!;
  expect(closed.depth).toBe(before.depth);
  expect((closed.props.accessibilityState as { expanded?: boolean } | undefined)?.expanded).toBe(false);
  app.unmount();
});

it("F-T-054-94: lookWalk faults detects invisible TextInput value and placeholder", () => {
  const bg = colours.light.field;
  const valueFaults = faults(
    [
      {
        type: TextInput,
        props: { value: "secret draft", style: { color: bg, backgroundColor: bg } },
        words: "",
        depth: 0,
        touchable: true,
        owner: "Field",
      },
    ],
    "light",
  );
  expect(valueFaults.some((line) => line.includes("low contrast"))).toBe(true);

  const placeholderFaults = faults(
    [
      {
        type: TextInput,
        props: { value: "", placeholder: "Type here", placeholderTextColor: bg, style: { color: colours.light.text, backgroundColor: bg } },
        words: "",
        depth: 0,
        touchable: true,
        owner: "Field",
      },
    ],
    "light",
  );
  expect(placeholderFaults.some((line) => line.includes("low contrast"))).toBe(true);
});

it("F-T-055-157: blocking a person removes their Discovery card and an older page does not bring it back", async () => {
  const held: Array<(page: { items: typeof OWL[]; nextCursor: null }) => void> = [];
  let call = 0;
  const api = {
    discover: () => {
      call += 1;
      if (call === 1) return Promise.resolve({ items: [OWL], nextCursor: null });
      return new Promise<{ items: typeof OWL[]; nextCursor: null }>((res) => held.push(res));
    },
    getProfile: async () => OWL,
    block: async () => undefined,
  } as unknown as ApiClient;

  const { app, update } = makeHost(DiscoveryScreen, {
    api,
    catalog: CATALOG,
    own: { accountId: ME, handle: "me_here", ...CATALOG },
    resyncs: 0,
  });
  await app.pass(50);
  await pressOf(app)("Music");
  await pressOf(app)("Browse");
  await app.pass(50);
  expect(app.text()).toContain("quiet_owl");

  // Start a resync read that is still in flight when the person is blocked.
  await update({ resyncs: 1 });

  const owlCard = app.drawn().find(({ props, words }) => typeof props.onPress === "function" && words.includes("quiet_owl"));
  expect(owlCard).toBeDefined();
  (owlCard!.props.onPress as () => void)();
  await app.pass(50);
  await pressOf(app)("Block");
  expect(app.text()).toContain(BLOCK_CONFIRM_TEXT);
  await app.pass(600);
  await pressOf(app)("Block");
  expect(app.text()).not.toContain("Tea lover");
  expect(app.text()).not.toContain("quiet_owl");

  // Late page answer still containing the blocked person must NOT bring their card back.
  held[0]?.({ items: [OWL], nextCursor: null });
  await app.pass(50);
  expect(app.text()).not.toContain("quiet_owl");
  app.unmount();
});
