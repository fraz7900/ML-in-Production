// Review only (F5h, O): the practice card's form over the same person's profile form, one outbox, real React. The practice
// switch is off for users, so the two real components are put together here as `SignedInApp` does: the card covers what lies beneath.
import { action, begin, end, field, FRIEND, mount, press, React } from "./saved/remount"; // first: one React for all
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
import { PracticeReport } from "../../projects/yaarian/apps/mobile/src/ui/PracticeReport";
import { SafetyPanel } from "../../projects/yaarian/apps/mobile/src/ui/ReportPanel";
import { CoveredContext } from "../../projects/yaarian/apps/mobile/src/ui/Underneath";
import { SafetyOutbox } from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import { watchThanks } from "./hand";

afterEach(() => end());
for (const os of ["ios", "android"] as const) for (const words of ["", "he wrote this"]) for (const beneath of [false, true])
  for (const at of ["card open", "card covered by a call", "card closed"] as const)
    test(`P1 ${os} words '${words}', profile form beneath ${beneath}, late 204 with ${at}: shown or kept, exactly one of the two`, async () => {
      begin(os);
      const ears = watchThanks(os);
      const late = new Set<(request: never) => void>();
      const sent: unknown[] = [];
      const api = { lateSuccess: late, block: () => Promise.resolve(), report: (report: unknown) => { sent.push(report); return Promise.reject(new Error("no answer")); } };
      const outbox = new SafetyOutbox(api as never, new EventBus());
      const queued = jest.spyOn(outbox, "queueThanks");
      const state = { card: true, call: false };
      let redraw: () => void = () => undefined;
      const Both = () => {
        const [, again] = React.useState(0);
        redraw = () => again((n: number) => n + 1);
        const reporting = { api, outbox, blockPeer: () => Promise.resolve("ok"), open: null, set: () => { state.card = false; redraw(); } };
        const panel = React.createElement(SafetyPanel, { api, target: { accountId: FRIEND, context: "profile" }, onBlocked: () => undefined, outbox, openOnly: true } as never);
        return React.createElement(React.Fragment, null,
          state.card ? React.createElement(PracticeReport, { key: "card", reporting, reported: { requestId: "r1", accountId: FRIEND, name: "quiet_owl" }, covered: () => state.call } as never) : null,
          beneath ? React.createElement(CoveredContext.Provider, { key: "under", value: () => state.card || state.call }, panel) : null);
      };
      const app = mount(React.createElement(Both));
      await app.pass(1000);
      await press(app, "Report");
      await press(app, "Harassment");
      if (words !== "") { field(app).onChangeText!(words); await app.pass(); }
      await press(app, "Send report");
      expect(sent).toHaveLength(1);
      if (at === "card covered by a call") { state.call = true; redraw(); await app.pass(); }
      if (at === "card closed") await press(app, "Close");
      expect(action(app, "Close") === undefined).toBe(at === "card closed");
      for (const listener of late) listener({ kind: "report", report: sent[0] } as never);
      await app.pass(1000);
      const out = [ears.said(), queued.mock.calls.length];
      console.log("P1", os, JSON.stringify(words), beneath, at, JSON.stringify(out));
      expect(out[0]! + out[1]!).toBe(1);
      if (at === "card open") expect(out).toEqual([1, 0]);
      if (at === "card covered by a call") expect(out).toEqual([0, 1]);
      app.unmount();
    });
