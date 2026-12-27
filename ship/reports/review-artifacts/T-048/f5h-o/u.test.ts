// Review only (F5h, O): the outbox alone. Nested receipts, a listener that throws, claims, closing. No React.
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
import { SafetyOutbox, type SafetyRequest } from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";

const A = ("acct_" + "A".repeat(22)) as never;
const B = ("acct_" + "B".repeat(22)) as never;
const report = (who: never, text?: string): SafetyRequest =>
  ({ kind: "report", report: { targetAccountId: who, context: "profile", category: "spam", ...(text === undefined ? {} : { text }) } }) as never;
const block = (who: never): SafetyRequest => ({ kind: "block", accountId: who });

function make() {
  const late = new Set<(request: SafetyRequest) => void>();
  const bus = new EventBus();
  const box = new SafetyOutbox({ report: () => Promise.resolve(), block: () => Promise.resolve(), lateSuccess: late } as never, bus);
  let queued = 0;
  const real = box.queueThanks.bind(box);
  box.queueThanks = () => { queued += 1; real(); };
  return { box, bus, late, queued: () => queued };
}

test("U1 an unseen report nobody claimed is kept once; a claimed, a seen one and a Block are not", () => {
  const { box, queued } = make();
  box.sent(report(A), true);
  expect([queued(), box.getWaitingThanks()]).toEqual([1, { id: 1, said: false }]);
  box.sent(report(A), false);
  box.sent(block(A), true);
  const stop = box.onSent(() => void box.claimThanks());
  box.sent(report(A), true);
  stop();
  expect(queued()).toBe(1);
});

// outer/inner claimed by whom: every combination, the nested receipt before or after the outer claim, two listeners.
for (const outerClaim of [false, true]) for (const innerClaim of [false, true]) for (const innerUnseen of [false, true])
  for (const when of ["before the claim", "after the claim"] as const) for (const via of ["first", "second", "fallback"] as const)
    test(`U2 nested: outer ${outerClaim}, inner ${innerClaim}, inner unseen ${innerUnseen}, ${when}, by the ${via} listener`, () => {
      const { box, queued } = make();
      const claimed: string[] = [];
      let nested = false;
      const claimer = (request: SafetyRequest) => {
        const outer = request.kind === "report" && request.report.targetAccountId === A;
        if (!(outer ? outerClaim : innerClaim)) return;
        if (box.claimThanks()) claimed.push(outer ? "outer" : "inner");
      };
      const nester = (request: SafetyRequest) => {
        if (nested || request.kind !== "report" || request.report.targetAccountId !== A) return;
        nested = true;
        box.sent(report(B), innerUnseen);
      };
      const both = (request: SafetyRequest) => { if (when === "before the claim") { nester(request); claimer(request); } else { claimer(request); nester(request); } };
      const nothing = () => undefined;
      if (via === "first") { box.onSent(both); box.onSent(claimer); }
      if (via === "second") { box.onSent(nothing); box.onSent(both); }
      if (via === "fallback") { box.onSent(claimer); box.onSent(nester, { fallback: true }); }
      box.sent(report(A), true);
      const wantQueued = (outerClaim ? 0 : 1) + (innerUnseen && !innerClaim ? 1 : 0);
      expect([claimed.filter((one) => one === "outer").length, claimed.filter((one) => one === "inner").length, queued()])
        .toEqual([outerClaim ? 1 : 0, innerClaim ? 1 : 0, wantQueued]);
      box.sent(report(A, "next"), true); // the state after it is clean
      expect(queued()).toBe(wantQueued + (outerClaim ? 0 : 1));
    });

test("U3 a listener that throws: the next receipts are thanked rightly, the box is not stuck", () => {
  const { box, queued } = make();
  const stop = box.onSent(() => { box.claimThanks(); throw new Error("listener"); });
  expect(() => box.sent(report(A), true)).toThrow("listener");
  stop();
  const after = queued();
  box.sent(report(B), true);
  expect([after, queued()]).toEqual([0, 1]);
  expect(box.claimThanks()).toBe(true);
});

test("U4 a nested receipt that throws leaves the outer claim as it was", () => {
  const { box, queued } = make();
  let thrown = 0;
  box.onSent((request) => {
    if (request.kind !== "report") return;
    if (request.report.targetAccountId === B) throw new Error("inner");
    expect(box.claimThanks()).toBe(true);
    try { box.sent(report(B), true); } catch { thrown += 1; }
    expect(box.claimThanks()).toBe(false);
  });
  box.sent(report(A), true);
  expect([thrown, queued()]).toEqual([1, 0]);
});

test("U5 closed: nothing is kept, also when a listener closes it in the middle of a receipt", () => {
  const { box, late, queued } = make();
  box.onSent(() => box.close());
  box.sent(report(A), true);
  expect([box.getWaitingThanks(), late.size]).toEqual([null, 0]);
  box.sent(report(B), true);
  expect(box.getWaitingThanks()).toBeNull();
  void queued;
});
