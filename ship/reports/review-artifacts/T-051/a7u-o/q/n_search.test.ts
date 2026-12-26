// Review O, A7u (F-T-052-640, 631): Browse, Show more and a refresh in every order of three, answered in every order.
import { mount, turn } from "../opus/a10/mount";
import React from "react";
import { DiscoveryScreen } from "../../../projects/yaarian/apps/mobile/src/screens/DiscoveryScreen";
import { ME } from "../../../projects/yaarian/apps/mobile/test-support/fixtures";
const CATALOG = { interests: ["music"], languages: ["en"] };
const OWN = { accountId: ME, handle: "me_here", ...CATALOG };
const click = { nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined };
const id = (n: number) => `acct_${"ABCDEFGHJKLMNPQRSTUVWXYZ"[n % 24]!.repeat(22)}`;
const orders = (n: number): number[][] => (n === 0 ? [[]] : orders(n - 1).flatMap((o) => Array.from({ length: n }, (_, i) => [...o.slice(0, i), n - 1, ...o.slice(i)])));

async function run(ops: string[], order: number[], failing: number) {
  type Out = { n: number; more: boolean; go: (ok: boolean) => void };
  const out: Out[] = []; let calls = 0; let set!: (f: (n: number) => number) => void;
  const api = { discover: (q: { cursor?: string }) => new Promise((yes, no) => { const n = (calls += 1); out.push({ n, more: q.cursor !== undefined, go: (ok) => (ok ? yes({ items: [{ accountId: id(n), handle: `read_${n}`, ...CATALOG }], nextCursor: `c${n}` }) : no(new Error("offline"))) }); }) };
  function Host() { const [r, s] = React.useState(0); set = s; return React.createElement(DiscoveryScreen, { api: api as never, catalog: CATALOG, own: OWN as never, resyncs: r }); }
  const s = mount(React.createElement(Host));
  const press = async (label: string) => {
    const hit = s.button(label);
    if (hit === undefined || hit.props.disabled === true || (hit.props.accessibilityState as { disabled?: boolean } | undefined)?.disabled === true) return;
    (hit.props.onClick as (e: object) => void)(click); await turn();
  };
  try {
    await turn(); await press("Music"); await press("Browse"); out.shift()!.go(true); await turn();
    let since = 0;
    for (const op of ops) { if (op === "R") { since = calls; set((n) => n + 1); await turn(); } else await press(op === "B" ? "Browse" : "Show more"); }
    const first = out.splice(0); const before = calls;
    for (const k of order.filter((i) => i < first.length)) { first[k]!.go(k !== failing); await turn(); }
    let extra = 0; while (out.length > 0 && extra < 6) { extra += 1; out.shift()!.go(true); await turn(); }
    const shown = [...new Set((s.text().match(/read_\d+/g) ?? []).map((w) => Number(w.slice(5))))];
    return { shown, since, extra, before, refreshed: ops.includes("R"), failed: failing >= 0 && failing < first.length };
  } finally { s.render(null); }
}
const KINDS = ["B", "M", "R"]; const all = KINDS.flatMap((a) => KINDS.flatMap((b) => KINDS.map((c) => [a, b, c])));
test.each([-1, 0, 1, 2])("every order; failing answer %s", async (failing) => {
  const stale: string[] = []; let most = 0; let count = 0;
  for (const ops of all) for (const order of orders(3)) {
    const r = await run(ops, order, failing); count += 1; most = Math.max(most, r.extra);
    if (r.refreshed && !r.failed && r.shown.length === 1 && r.shown[0]! <= r.since) stale.push(`${ops.join("")} ${order.join("")} shown ${r.shown} since ${r.since}`);
  }
  console.log("failing", failing, "orders", count, "most extra readings", most, "stale one-page lists", stale.length, stale.slice(0, 6));
  expect(most).toBeLessThanOrEqual(1); expect(stale).toEqual([]);
});
