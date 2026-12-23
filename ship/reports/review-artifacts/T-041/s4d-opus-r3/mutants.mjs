const loop = "rooms/occupancy.ts";
const app = "app.ts";
export const MUTANTS = {
  // 861
  no_861: { file: loop, from: "if (watch && !watch.seen.has(identity)) {", to: "if (false as boolean && watch) {" },
  first_arrival_keeps_wait: { file: loop, from: "...watch, alone: undefined,\n          seen: new Set([...watch.seen, identity])", to: "...watch,\n          seen: new Set([...watch.seen, identity])" },
  return_restarts: { file: loop, from: "if (watch && !watch.seen.has(identity)) {", to: "if (watch) {" },
  too_old_off: { file: loop, from: "people.size >= 2 || tooOld ?", to: "people.size >= 2 ?" },
  newcomers_kept: { file: loop, from: "shown: new Set(), newcomers: new Set(),", to: "shown: new Set(), newcomers: kept?.newcomers ?? new Set()," },
  newcomers_unnoted: { file: loop, from: "newcomers: new Set([...watch.newcomers, identity])", to: "newcomers: watch.newcomers" },
  arrival_not_seen: { file: loop, from: "seen: new Set([...watch.seen, identity])", to: "seen: watch.seen" },
  watch_after_answer: { file: loop, from: "sid: call.room_sid, seen: kept?.seen ?? new Set(), alone: kept?.alone, shown", to: "sid: before?.sid ?? call.room_sid, seen: before?.seen ?? new Set(), alone: before?.alone, shown" },
  shown_kept: { file: loop, from: "shown: new Set(), newcomers: new Set(),", to: "shown: kept?.shown ?? new Set(), newcomers: new Set()," },
  mark_ignored: { file: loop, from: "|| arrivals.has(call.id)", to: "" },
  first_look_no_reset: { file: loop, from: "watch.alone && !firstArrival &&", to: "watch.alone &&" },
  // 881
  order_off: { file: loop, from: ".sort((a, b) => waited(a) - waited(b))", to: "" },
  order_reversed: { file: loop, from: "waited(a) - waited(b)", to: "waited(b) - waited(a)" },
  order_no_age: { file: loop, from: "alone && sorted - alone.last <= MAX_LOOK_GAP_MS ?", to: "alone ?" },
  order_flat: { file: loop, from: "? alone.last - alone.since + 1 : 0", to: "? 1 : 0" },
  // 882
  warn_10: { file: loop, from: "const WARN_PASS_MS = 9_000;", to: "const WARN_PASS_MS = 10_000;" },
  slow_keeps_wait: { file: loop, from: "if (slow) for", to: "if (false as boolean) for" },
  // 862
  no_preclose: { file: app, from: "    occupancyClosed = occupancyLoop?.close();\n", to: "" },
  start_during_close: { file: app, from: "maintenanceServices.occupancy && !closing", to: "maintenanceServices.occupancy" },
  preclose_not_closing: { file: app, from: "  app.addHook(\"preClose\", async () => {\n    closing = true;\n", to: "  app.addHook(\"preClose\", async () => {\n" },
  // The order of d6e9ed55, before this pass.
  trial_old_order: { file: loop, from: "return alone && sorted - alone.last <= MAX_LOOK_GAP_MS ? alone.last - alone.since + 1 : 0;", to: "return alone ? 1 : 0;" },
  // Trials of a repair, not mutants. trial_onclose is also what 8a3c91e3 did when the hook does not run.
  trial_onclose: { file: app, from: "    await occupancyClosed;\n", to: "    await (occupancyClosed ?? occupancyLoop?.close());\n" },
  trial_hook_first: { file: app, from: "  registerEvents(app, pools, services.delivery", to: "  app.addHook(\"preClose\", async () => { closing = true; occupancyClosed = occupancyLoop?.close(); });\n  registerEvents(app, pools, services.delivery" },
  not_awaited:{ file: app, from: "    await occupancyClosed;\n", to: "" },
};
