const loop = "rooms/occupancy.ts";
export const MUTANTS = {
  // The state before fix pass 1 for finding 841.
  no_shown_reset: { file: loop, from: "    if (before) watches.set(call.id, { ...before, shown: new Set() });\n", to: "" },
  // Marks
  mark_ignored: { file: loop, from: "|| arrivals.has(call.id)", to: "" },
  delete_after_answer: { file: loop, from: "    return record(call, new Set(", to: "    arrivals.delete(call.id);\n    return record(call, new Set(" },
  mark_never_cleared: { file: loop, from: "    arrivals.delete(call.id);\n    const rooms", to: "    const rooms" },
  // Age and time
  age_ignored: { file: loop, from: "|| clock() - alone.asked > MAX_LOOK_AGE_MS", to: "" },
  age_from_answer: { file: loop, from: "clock() - alone.asked > MAX_LOOK_AGE_MS", to: "clock() - alone.last > MAX_LOOK_AGE_MS" },
  asked_to_answered: { file: loop, from: "asked - alone.since >= ALONE", to: "answered - alone.since >= ALONE" },
  since_from_asked: { file: loop, from: "running?.since ?? answered", to: "running?.since ?? asked" },
  gap_off: { file: loop, from: "&& answered - watch.alone.last <= MAX_LOOK_GAP_MS", to: "" },
  sid_ignored: { file: loop, from: "current.room_sid !== call.room_sid ||", to: "" },
  // Order, closing, logging
  no_sort: { file: loop, from: "[...rows].sort((a, b) => counting(a) - counting(b)).map(", to: "rows.map(" },
  no_stop_before_question: { file: loop, from: "if (!stopped() && await look(", to: "if (await look(" },
  no_stop_before_end: { file: loop, from: "if (overran() || stopped()) break;", to: "if (overran()) break;" },
  no_stop_under_lock: { file: loop, from: "if (stopped() || current?.state", to: "if (current?.state" },
  empty_pass_recovers: { file: loop, from: "if (rows.length === 0 || stopped()) return false;", to: "if (rows.length === 0 || stopped()) return true;" },
  lock_is_failure: { file: loop, from: "failed = !rowLocked(error);", to: "failed = true;" },
  memory_never_forgotten: { file: loop, from: "    forgetAllBut(rows);\n", to: "" },
  unlisted_people_ok: { file: loop, from: " || (rooms === 0 && participants.length > 0)", to: "" },
  close_does_not_wait: { file: loop, from: "clearInterval(timer); await running;", to: "clearInterval(timer);" },
  hook_removed: { file: "rooms/join-check.ts", from: "services.occupancy?.arrived(call.id, row.identity);", to: "" },
  // Config branch
  wired_always: { file: "app.ts", from: "config.CALL_OCCUPANCY_ENABLED ? { occupancy", to: "true ? { occupancy" },
  loop_not_closed: { file: "app.ts", from: "const occupancyClosed = occupancyLoop?.close();", to: "const occupancyClosed = undefined;" },
  loop_closed_late: { file: "app.ts", from: "    await occupancyClosed;\n", to: "    await occupancyLoop?.close();\n" },
  proven_true: { file: "config.ts", from: "OCCUPANCY_PROVEN: boolean = false", to: "OCCUPANCY_PROVEN: boolean = true" },
  not_required_later: { file: "config.ts", from: "config.CALL_OCCUPANCY_ENABLED !== occupancyProven", to: "config.CALL_OCCUPANCY_ENABLED && !occupancyProven" },
  // Trial repair for F-T-041-881, not a mutant: a wait that is over by the 10 s rule does not make a call "counting".
  trial_881: { file: loop, from: "Number(watches.get(call.id)?.alone !== undefined);", to: "{ const run = watches.get(call.id)?.alone; return run && clock() - run.last <= MAX_LOOK_GAP_MS ? run.last - run.since + 1 : 0; };" },
};
