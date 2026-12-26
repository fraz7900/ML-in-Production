// Review only (F5, O): random orders on the real box, against a model that knows which draft was typed where.
import { SafetyOutbox, callPlace, cardPlace } from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
const P = ("acct_" + "P".repeat(22)) as never;
type Draft = { words: string; from: string };
const FORMS = [
  { name: "m1", scope: "chat\0m1", place: undefined }, { name: "m2", scope: "chat\0m2", place: undefined },
  { name: "profile", scope: "profile\0", place: undefined }, { name: "card", scope: "profile\0", place: cardPlace("r1") },
  { name: "call", scope: "call\0", place: callPlace("c1") },
] as const;
const report = (scope: string, text: string) => {
  const [context, messageId] = scope.split("\0");
  return { kind: "report", report: { targetAccountId: P, context, category: "hate", text, ...(messageId ? { messageId } : {}) } } as never;
};

test("random orders: the box does what the model of single drafts says", () => {
  const wrong = new Map<string, string>(); let closes = 0, sames = 0;
  for (let run = 1; run <= 6000; run += 1) {
    let seed = run * 104729; const dice = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
    const box = new SafetyOutbox({ block: jest.fn(), report: jest.fn() } as never, new EventBus());
    const own = new Map<string, Draft>(); let last: Draft | undefined; const tie = new Map<string, Draft>(); const open = new Set<string>(); const log: string[] = [];
    const shown = (scope: string) => own.get(scope) ?? last;
    // Every open form is drawn again after each change, as useSyncExternalStore does.
    const draw = () => { for (const f of FORMS) if (f.place !== undefined && open.has(f.name)) { box.draftShownAt(P, f.place, f.scope); const d = shown(f.scope); if (d === undefined || d.words === "") tie.delete(f.place); else tie.set(f.place, d); } };
    for (let k = 0; k < 14; k += 1) {
      const f = FORMS[dice(FORMS.length)]!; const act = dice(8);
      if (act === 0) { if (open.has(f.name)) open.delete(f.name); else open.add(f.name); log.push(`toggle ${f.name}`); }
      else if (act <= 4) { open.add(f.name); draw(); const words = ["same", "same", "other", ""][dice(4)]!; log.push(`${f.name}="${words}"`); box.setDraftFor(P, f.scope, words); const d = { words, from: f.name }; own.set(f.scope, d); last = words === "" ? undefined : d; }
      else if (act === 5 && f.place !== undefined) {
        log.push(`close ${f.name}`); closes += 1; box.giveUpDraft(P, f.place); const held = tie.get(f.place); tie.delete(f.place); open.delete(f.name);
        if (held !== undefined) { if (own.get(f.scope) === held) own.set(f.scope, { words: "", from: "close" }); if (last === held) last = undefined; }
      } else if (act === 6) {
        const d = shown(f.scope); if (d === undefined || d.words === "") continue;
        log.push(`sent ${f.name}`); box.sent(report(f.scope, d.words)); if (own.get(f.scope)?.words === d.words) own.set(f.scope, { words: "", from: "sent" });
        if (last !== undefined && last.words === d.words) { if (last !== d) { sames += 1; wrong.set("fallback of another form dropped by equal words", wrong.get("fallback of another form dropped by equal words") ?? log.join("; ")); } last = undefined; }
      }
      draw();
      for (const scope of new Set(FORMS.map((one) => one.scope))) if (box.draftFor(P, scope) !== (shown(scope)?.words ?? "")) wrong.set(`form ${JSON.stringify(scope)}`, wrong.get(`form ${JSON.stringify(scope)}`) ?? `${log.join("; ")} -> "${box.draftFor(P, scope)}" not "${shown(scope)?.words ?? ""}"`);
      if (box.draft(P) !== (last?.words ?? "")) wrong.set("fallback", wrong.get("fallback") ?? log.join("; "));
    }
    box.close(); if (box.draft(P) !== "" || box.draftFor(P, "chat\0m1") !== "") wrong.set("kept after sign-out", log.join("; "));
  }
  console.log("closes", closes, "equal words of another form", sames, JSON.stringify([...wrong], null, 1));
  expect([...wrong.keys()].filter((k) => !k.startsWith("fallback of another"))).toEqual([]);
});
