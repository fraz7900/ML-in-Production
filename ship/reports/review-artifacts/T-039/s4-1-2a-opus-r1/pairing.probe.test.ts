/** Review probes, T-039 S4.1 (F-T-039-1061 and following). A test that is RED shows the fault on head 1a6da150 / ca5c53a4. */
import * as React from "react";

import { HarnessStart, NEW_RUN_TEXT } from "../../projects/yaarian/apps/mobile/dev/CallHarness";
import { ApiError } from "../../projects/yaarian/apps/mobile/src/api/errors";
import { AuthController } from "../../projects/yaarian/apps/mobile/src/session/authController";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

function texts(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(texts);
  if (!React.isValidElement(node)) return [];
  const props = (node as React.ReactElement<Record<string, unknown>>).props;
  return [...(typeof props.text === "string" ? [props.text] : []), ...Object.values(props).flatMap(texts)];
}

test("1061: the second run (a new database, the old sign-in still on the phone) does not send the person back to the computer", async () => {
  const session = { accountId: "acct_AAAAAAAAAAAAAAAAAAAAAA", handle: "Testerabc", sessionToken: "old", expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString() };
  const store = { load: async () => session, clear: async () => undefined, updateExpiry: async () => true };
  const refused = async () => {
    throw new ApiError("unauthorized", 401);
  };
  const auth = new AuthController(store as never, refused as never, undefined, undefined, { api: { renewSession: refused, deleteSession: refused } as never });
  await auth.load();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const view = auth.getView();
  expect(view.state.kind).toBe("signedOut");
  const shown = texts(HarnessStart({ busy: view.busy, error: view.error, onSubmit: jest.fn() }));
  expect(shown.join(" ")).not.toContain(NEW_RUN_TEXT);
});
