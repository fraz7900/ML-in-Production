const loop = "rooms/occupancy.ts";
const tooOld = "const tooOld = !watch.alone && [...watch.newcomers].some((identity) => !people.has(identity));";
const roomSeen = "new Set(before ? [] : arrived.get(call.id))";
export const MUTANTS = {
  guard_off: { file: loop, from: tooOld, to: "const tooOld = false;" },
  guard_stops_running_wait: { file: loop, from: tooOld, to: tooOld.replace("!watch.alone && ", "") },
  seen_of_call: { file: loop, from: roomSeen, to: "new Set(arrived.get(call.id))" },
  seen_of_room_only: { file: loop, from: roomSeen, to: "new Set<string>()" },
  never_forgotten: { file: loop, from: "for (const id of waiting) if (!live.has(id)) arrived.delete(id);", to: "" },
  forget_during_read: { file: loop, from: "forgetAllBut(rows, waiting);", to: "forgetAllBut(rows, [...arrived.keys()]);" },
  return_begins_anew: { file: loop, from: "alone: first ? undefined : watch.alone,", to: "alone: undefined," },
  first_moves_nothing: { file: loop, from: "alone: first ? undefined : watch.alone,", to: "alone: watch.alone," },
  answer_not_noted: { file: loop, from: "    note(call.id, people);\n", to: "" },
  only_last_noted: { file: loop, from: "new Set([...(arrived.get(callId) ?? []), ...people])", to: "new Set(people)" },
  count_over_rooms: { file: loop, from: "alone: kept?.alone,", to: "alone: before?.alone," },
  // Trial of a repair for the gap order (not a breakage): the guard asks whether a wait really still runs.
  trial_gap: { file: loop, from: `    ${tooOld}
    const running = watch.alone && !firstArrival && answered - watch.alone.last <= MAX_LOOK_GAP_MS
      ? watch.alone : undefined;
`, to: `    const running = watch.alone && !firstArrival && answered - watch.alone.last <= MAX_LOOK_GAP_MS
      ? watch.alone : undefined;
    ${tooOld.replace("!watch.alone", "!running")}
` },
  always_made: { file: "app.ts", from: "config.CALL_OCCUPANCY_ENABLED && options.maintenance ?", to: "config.CALL_OCCUPANCY_ENABLED ?" },
};
