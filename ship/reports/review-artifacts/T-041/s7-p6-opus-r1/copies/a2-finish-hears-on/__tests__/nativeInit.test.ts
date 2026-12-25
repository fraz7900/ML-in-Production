import { createCallNativeInit } from "../src/calls/nativeInit";

describe("native call initialisation (index.ts)", () => {
  test("installs the egress guard BEFORE registering the LiveKit globals, once each", () => {
    const log: string[] = [];
    const deps = { installGuard: () => log.push("guard"), registerGlobals: () => log.push("globals") };
    const init = createCallNativeInit(deps);
    init();
    init();
    expect(log).toEqual(["guard", "globals"]);
  });

  test("does not register globals when the guard cannot be installed, and reports a fixed error", () => {
    const log: string[] = [];
    const deps = {
      installGuard: () => {
        throw new Error("boom");
      },
      registerGlobals: () => log.push("globals"),
    };
    expect(() => createCallNativeInit(deps)()).toThrow("call_native_init_failed");
    expect(log).toEqual([]);
  });

  test("a failed init may be retried and then completes once", () => {
    const log: string[] = [];
    let fail = true;
    const deps = {
      installGuard: () => {
        if (fail) throw new Error("boom");
        log.push("guard");
      },
      registerGlobals: () => log.push("globals"),
    };
    const init = createCallNativeInit(deps);
    expect(() => init()).toThrow();
    fail = false;
    init();
    init();
    expect(log).toEqual(["guard", "globals"]);
  });
});
