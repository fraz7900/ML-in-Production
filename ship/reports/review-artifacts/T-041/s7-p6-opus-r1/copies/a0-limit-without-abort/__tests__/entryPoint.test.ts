/**
 * F-T-015-605: the startup ORDER at the real entry point (`index.ts`), not only inside `createCallNativeInit`.
 * The credential egress guard goes in before the LiveKit globals are registered, and both before the root component.
 */
const order: string[] = [];

jest.mock("@livekit/react-native", () => ({ registerGlobals: () => order.push("registerGlobals") }));
jest.mock("expo", () => ({ registerRootComponent: () => order.push("registerRootComponent") }));
jest.mock("../App", () => ({ __esModule: true, default: () => null }));
jest.mock("../src/calls/fetchGuard", () => ({ installFetchGuard: () => order.push("installFetchGuard") }));

test("index.ts installs the egress guard, then registers the LiveKit globals, then the root component", () => {
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("../index");
  });
  expect(order).toEqual(["installFetchGuard", "registerGlobals", "registerRootComponent"]);
});
