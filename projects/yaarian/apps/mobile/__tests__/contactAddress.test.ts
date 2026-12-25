/** T-053 S2b: the contact address, shown where a person may want to write to us, and nothing without one. */
import * as React from "react";
import { BackHandler } from "react-native";

import { DeleteScreen } from "../src/screens/DeleteScreen";
import { RegisterScreen } from "../src/screens/RegisterScreen";
import { SuspendedScreen } from "../src/screens/SuspendedScreen";
import { Notice } from "../src/ui/kit";
import { HANDLE_TAKEN_TEXT } from "../src/viewmodel/accountTexts";
import { registerErrorText } from "../src/viewmodel/register";
import { mountShimmed } from "../test-support/reactShim";

const mockContact: { address: string | null } = { address: null };
// The real words, with an address of the test's choosing, read when a screen is drawn.
jest.mock("../src/viewmodel/contact", () =>
  Object.defineProperty({ ...(jest.requireActual("../src/viewmodel/contact") as object) }, "CONTACT_ADDRESS", { get: () => mockContact.address }),
);
jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("../src/ui/useSpoken", () => ({ useSpoken: () => undefined }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

type Element = React.ReactElement<{ children?: unknown; text?: string | null; selectable?: boolean }>;
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children)];
}
/** The lines of a screen that say something, as they are once it has been drawn. */
function lines<P>(screen: (props: P) => unknown, props: P) {
  const mount = mountShimmed(screen, props);
  mount.render();
  return elements(mount.render()).filter(({ type, props: line }) => type === Notice && line.text !== null);
}

beforeEach(() => {
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((() => ({ remove: () => undefined })) as never);
});
afterEach(() => jest.restoreAllMocks());

const nothing = () => undefined;
const screens = {
  suspended: () => lines(SuspendedScreen, { barred: { status: null, unanswered: true }, onCheck: async () => undefined, onSignOut: nothing }),
  deletion: () => lines(DeleteScreen, { calls: null, deletion: null, onKeep: nothing, onDelete: nothing }),
};

describe.each(Object.entries(screens))("the %s screen", (_, shown) => {
  it("with an address: one line, which can be selected", () => {
    mockContact.address = "help@example.test";
    const contact = shown().filter(({ props }) => props.text?.includes("help@example.test"));
    expect(contact.map(({ props }) => [props.text, props.selectable])).toEqual([["Questions? Write to help@example.test.", true]]);
  });

  it("without one: nothing of it", () => {
    mockContact.address = null;
    expect(shown().filter(({ props }) => /write to|Questions/i.test(props.text!))).toEqual([]);
  });
});

it("a line that may be selected is selectable text on the phone", () => {
  expect(Notice({ text: "help@example.test", selectable: true })!.props).toHaveProperty("selectable", true);
});

describe("a refused registration", () => {
  it("names the address when there is one, and ends its sentence without one", () => {
    mockContact.address = "help@example.test";
    expect(registerErrorText("suspended")).toContain("write to help@example.test.");
    mockContact.address = null;
    expect(registerErrorText("suspended")).toBe("You can't make a new account on this phone.");
  });

  it("can be selected", () => {
    const shown = lines(RegisterScreen, { busy: false, error: HANDLE_TAKEN_TEXT, onSubmit: async () => null });
    expect(shown.find(({ props }) => props.text === HANDLE_TAKEN_TEXT)!.props.selectable).toBe(true);
  });
});
