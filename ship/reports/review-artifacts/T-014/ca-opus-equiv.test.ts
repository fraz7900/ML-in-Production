import { describe, expect, it } from "vitest";
import { z } from "zod";

import * as head from "./calls.js";
import * as main from "./calls.main.js";

// Type-level: exact mutual equality of the inferred input and output types.
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const assertTrue = <T extends true>(): T => true as T;
export const typeChecks = [
  assertTrue<Equal<head.Call, main.Call>>(),
  assertTrue<Equal<z.input<typeof head.Call>, z.input<typeof main.Call>>>(),
  assertTrue<Equal<head.RingingCall, main.RingingCall>>(),
  assertTrue<Equal<typeof head.Call, typeof main.Call>>(),
  assertTrue<Equal<typeof head.RingingCall, typeof main.RingingCall>>(),
  assertTrue<Equal<head.CallAction, main.CallAction>>(),
  // CallView output = Call plus an optional boolean, nothing else.
  assertTrue<[head.CallView] extends [main.Call & { acceptedByThisSession?: boolean | undefined }] ? ([main.Call & { acceptedByThisSession?: boolean | undefined }] extends [head.CallView] ? true : false) : false>(),
  assertTrue<Equal<keyof head.CallView, keyof main.Call | "acceptedByThisSession">>(),
  assertTrue<Equal<head.CallView["acceptedByThisSession"], boolean | undefined>>(),
];

const id = (prefix: string, ch: string) => `${prefix}_${ch.repeat(22)}`;
const base = {
  id: id("call", "c"),
  friendshipId: id("fshp", "s"),
  caller: id("acct", "a"),
  callee: id("acct", "b"),
  state: "ringing",
  createdAt: "2026-12-17T00:00:00Z",
  ringExpiresAt: "2026-12-17T00:00:30Z",
};
const variants: unknown[] = [];
const fieldValues: Record<string, unknown[]> = {
  id: [base.id, "bad", 1, undefined, null],
  friendshipId: [base.friendshipId, "fshp_x", undefined],
  caller: [base.caller, base.callee, "x", undefined],
  callee: [base.callee, base.caller, undefined],
  state: ["ringing", "accepted", "ended", "bogus", undefined],
  createdAt: [base.createdAt, "2026-12-17T00:02:00Z", "2026-12-17T00:00:00.5Z", "nope", undefined],
  ringExpiresAt: [base.ringExpiresAt, base.createdAt, "2026-12-17T00:02:00.000Z", "2026-12-17T00:02:00.001Z", "x", undefined],
};
for (const [key, values] of Object.entries(fieldValues)) {
  for (const value of values) {
    const v: Record<string, unknown> = { ...base, [key]: value };
    if (value === undefined) delete v[key];
    variants.push(v);
    variants.push({ ...v, caller: base.callee, callee: base.caller, state: "accepted" });
    variants.push({ ...v, callee: base.caller });
    variants.push({ ...v, extra: 1 });
    variants.push({ ...v, acceptedByThisSession: true });
  }
}
variants.push(null, undefined, "x", 1, [], {});

const summarize = (r: { success: boolean; data?: unknown; error?: { issues: unknown[] } }) =>
  r.success ? { ok: r.data } : { issues: r.error?.issues };

describe("Call / RingingCall at head behave exactly like main", () => {
  it(`agrees on ${variants.length} inputs (success, data, issues incl. messages and paths)`, () => {
    for (const v of variants) {
      expect(summarize(head.Call.safeParse(v)), JSON.stringify(v)).toEqual(summarize(main.Call.safeParse(v)));
      expect(summarize(head.RingingCall.safeParse(v))).toEqual(summarize(main.RingingCall.safeParse(v)));
      expect(summarize(head.CallAction.safeParse(v))).toEqual(summarize(main.CallAction.safeParse(v)));
    }
  });
  it("same JSON schema and same shape keys", () => {
    expect(z.toJSONSchema(head.Call, { unrepresentable: "any" })).toEqual(
      z.toJSONSchema(main.Call, { unrepresentable: "any" }),
    );
    expect(Object.keys(head.Call.shape)).toEqual(Object.keys(main.Call.shape));
    expect(head.Call.def.checks?.length).toEqual(main.Call.def.checks?.length);
  });
  it("CallView error issues on a bad Call equal Call's own issues (no extra or reordered messages)", () => {
    for (const v of variants) {
      const plain = v && typeof v === "object" && !Array.isArray(v) ? { ...(v as object) } : v;
      if (plain && typeof plain === "object") delete (plain as Record<string, unknown>).acceptedByThisSession;
      expect(summarize(head.CallView.safeParse(plain)), JSON.stringify(plain)).toEqual(summarize(main.Call.safeParse(plain)));
    }
  });
});
