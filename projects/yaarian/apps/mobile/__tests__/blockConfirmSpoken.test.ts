/** T-051: the Block confirmation question says nothing to iOS VoiceOver under a cover and speaks once when free. */
jest.mock("react", () => jest.requireActual("../../../node_modules/react"));
import { mount } from "../test-support/realApp/mount";
import * as React from "react";
import { AccessibilityInfo, Platform } from "react-native";

import type { ApiClient } from "../src/api/client";
import { BLOCK_CONFIRM_TEXT, SafetyPanel } from "../src/ui/ReportPanel";
import { CoveredContext } from "../src/ui/Underneath";
import { FRIEND } from "../test-support/fixtures";

const originalOs = Platform.OS;

beforeEach(() => {
  jest.useFakeTimers();
  (Platform as { OS: string }).OS = "ios";
});
afterEach(() => {
  (Platform as { OS: string }).OS = originalOs;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const press = async (app: ReturnType<typeof mount>, label: string) => {
  const found = app.drawn().find(({ props, words }) => typeof props.onPress === "function" && (props.label ?? words) === label);
  expect(found).toBeDefined();
  (found!.props.onPress as () => void)();
  await app.pass(50);
};

it("Block confirmation says nothing while covered and is spoken once when standing free", async () => {
  const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);

  const coveredApp = mount(
    React.createElement(
      CoveredContext.Provider,
      { value: () => true },
      React.createElement(SafetyPanel, {
        api: {} as ApiClient,
        target: { accountId: FRIEND, context: "profile" },
        name: "quiet_owl",
        onBlocked: jest.fn(),
      }),
    ),
  );
  await coveredApp.pass(50);
  await press(coveredApp, "Block");
  expect(coveredApp.text()).toContain(BLOCK_CONFIRM_TEXT);
  expect(announce).not.toHaveBeenCalled();
  coveredApp.unmount();

  const freeApp = mount(
    React.createElement(
      CoveredContext.Provider,
      { value: () => false },
      React.createElement(SafetyPanel, {
        api: {} as ApiClient,
        target: { accountId: FRIEND, context: "profile" },
        name: "quiet_owl",
        onBlocked: jest.fn(),
      }),
    ),
  );
  await freeApp.pass(50);
  await press(freeApp, "Block");
  expect(freeApp.text()).toContain(BLOCK_CONFIRM_TEXT);
  expect(announce).toHaveBeenCalledTimes(1);
  expect(announce).toHaveBeenCalledWith(BLOCK_CONFIRM_TEXT, { queue: true });
  freeApp.unmount();
});
