// F-T-019-2461 proposed failing test (Opus round 2, PR #144). Add to services/backend/src/webhook-stack-env.test.ts.
// It fails at 88041b5 because webhook-stack.test.ts:159 asserts expect(nonLoopbackSockets(sockets)).toEqual([]),
// whose failure diff prints every leaking socket's local and remote address (live: 24 host interface addresses in
// one red run). Proposed fix: export a fixed-code projection from webhook-stack-env.ts and assert on it instead:
//
//   export const leakCodes = (sockets: OwnedSocket[]): string[] =>
//     nonLoopbackSockets(sockets).map(({ proto, state, local }) => `${proto}:${state}:${local.port}`);
//   ...
//   expect(leakCodes(sockets)).toEqual([]);   // webhook-stack.test.ts:159
//
// The fixture addresses below are synthetic (the same values already in webhook-stack-env.test.ts:98-99).

import { describe, expect, it } from "vitest";

import { leakCodes, parseOwnedSockets } from "./webhook-stack-env.js";

describe("leak report (F-T-019-2461)", () => {
  const row = (local: string, remote: string, state: string, inode: string) =>
    `   1: ${local} ${remote} ${state} 00000000:00000000 00:00000000 00000000  1000        0 ${inode} 1 0000000000000000 100 0 0 10 0`;
  const header = "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode";
  const dump = ["socket:[11]", "socket:[12]", "== tcp", header, row("0100007F:6CE8", "AC1301A0:AAAA", "01", "11"),
    "== tcp6", header, "== udp", header, row("0400A8C0:6CEA", "00000000:0000", "07", "12"), "== udp6", header, ""].join("\n");

  it("reports leaking sockets as fixed codes, with no address in the failure message", () => {
    const codes = leakCodes(parseOwnedSockets(dump));
    expect(codes).toEqual(["tcp:01:27880", "udp:07:27882"]);
    let message = "";
    try {
      expect(codes).toEqual([]);
    } catch (error) {
      message = String(error);
    }
    expect(message).not.toMatch(/AC1301A0|0400A8C0/);
  });
});
