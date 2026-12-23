const loop = "rooms/occupancy.ts";
const app = "app.ts";
const preClose = `  app.addHook("preClose", async () => {
    closing = true;
    occupancyClosed = occupancyLoop?.close();
  });
`;
const events = "  registerEvents(app, pools, services.delivery, services.rate, admit, config.CONSENT_V3_ENABLED ? orderedDelivery(services) : undefined);\n";
export const MUTANTS = {
  // 1081
  no_carry: { file: loop, from: "kept?.seen ?? unwatched.get(call.id) ?? new Set()", to: "kept?.seen ?? new Set()" },
  never_forgotten: { file: loop, from: "for (const id of waiting) if (!live.has(id)) unwatched.delete(id);", to: "" },
  forget_during_read: { file: loop, from: "forgetAllBut(rows, waiting);", to: "forgetAllBut(rows, [...unwatched.keys()]);" },
  only_last_visitor: { file: loop, from: "new Set([...(unwatched.get(callId) ?? []), identity])", to: "new Set([identity])" },
  // 862, 1082
  hook_after_events: { file: app, from: preClose + events, to: events + preClose },
  look_at_start: { file: loop, from: "  const timer = setInterval(run, OCCUPANCY_INTERVAL_MS);", to: "  run();\n  const timer = setInterval(run, OCCUPANCY_INTERVAL_MS);" },
  not_awaited: { file: app, from: "    await occupancyClosed;\n", to: "" },
  // Trial of a repair for the room that comes after the first look: who arrived while no room was known is kept.
  trial_null_room: { file: loop, from: "const kept = before?.sid === call.room_sid ? before : undefined;",
    to: "const kept = before?.sid === call.room_sid ? before : before?.sid === null ? { ...before, alone: undefined } : undefined;" },
};
