const loop = "rooms/occupancy.ts";
export const MUTANTS = {
  // Not mutants: possible fixes, to show that the reproductions turn green for the named reason.
  fix_841: { file: loop, from: "    arrivals.delete(call.id);\n    const rooms", to: "    arrivals.delete(call.id);\n    const earlier = watches.get(call.id);\n    if (earlier) watches.set(call.id, { ...earlier, shown: new Set() });\n    const rooms" },
  // The time
  asked_to_answered: { file: loop, from: "asked - alone.since >= ALONE", to: "answered - alone.since >= ALONE" },
  since_from_asked: { file: loop, from: "running?.since ?? answered", to: "running?.since ?? asked" },
  tolerance_500: { file: loop, from: "ALONE_TOLERANCE_MS = 250", to: "ALONE_TOLERANCE_MS = 500" },
  gap_off: { file: loop, from: "&& answered - watch.alone.last <= MAX_LOOK_GAP_MS", to: "" },
  // Who counts
  no_first_arrival: { file: loop, from: "watch?.alone && !firstArrival", to: "watch?.alone" },
  shown_as_seen: { file: loop, from: "new Set([...seen, ...people])", to: "people" },
  sid_ignored: { file: loop, from: "before?.sid === call.room_sid ? before : undefined", to: "before" },
  unlisted_people_ok: { file: loop, from: "|| (rooms === 0 && participants.length > 0)", to: "" },
  // Under the lock
  deadline_ignored: { file: loop, from: "if (locked.now.getTime() >= callDeadline(locked.call, services.config)) return;", to: "" },
  mark_ignored: { file: loop, from: "|| arrivals.has(call.id)", to: "" },
  age_ignored: { file: loop, from: "|| clock() - alone.last > MAX_LOOK_AGE_MS", to: "" },
  state_ignored: { file: loop, from: 'current?.state !== "accepted" || current.room_sid', to: "current?.room_sid" },
  alone_ignored: { file: loop, from: "|| !alone ||", to: "|| alone &&" },
  no_lock_timeout: { file: loop, from: "await db.query(`SET LOCAL lock_timeout = ${END_LOCK_TIMEOUT_MS}`);", to: "" },
  // Marks and the pass
  delete_after_ask: { file: loop, from: "    return record(call,", to: "    arrivals.delete(call.id);\n    return record(call," },
  mark_never_cleared: { file: loop, from: "    arrivals.delete(call.id);\n    const rooms", to: "    const rooms" },
  no_overran_break: { file: loop, from: "if (overran()) break;", to: "" },
  slow_keeps_counts: { file: loop, from: "if (slow) for (const", to: "if (false) for (const" },
  memory_never_forgotten: { file: loop, from: "    forgetAllBut(rows);\n", to: "" },
  close_does_not_wait: { file: loop, from: "clearInterval(timer); await running;", to: "clearInterval(timer);" },
  // The hook and the wiring
  hook_removed: { file: "rooms/join-check.ts", from: "services.occupancy?.arrived(call.id, row.identity);", to: "" },
  wired_always: { file: "app.ts", from: "config.CALL_OCCUPANCY_ENABLED ? { occupancy", to: "true ? { occupancy" },
  loop_not_started: { file: "app.ts", from: "if (maintenanceServices.occupancy) {", to: "if (false) {" },
  loop_not_closed: { file: "app.ts", from: "await occupancyLoop?.close();", to: "" },
  proven_true: { file: "config.ts", from: "OCCUPANCY_PROVEN: boolean = false", to: "OCCUPANCY_PROVEN: boolean = true" },
  not_required_later: { file: "config.ts", from: "config.CALL_OCCUPANCY_ENABLED !== occupancyProven", to: "config.CALL_OCCUPANCY_ENABLED && !occupancyProven" },
};
