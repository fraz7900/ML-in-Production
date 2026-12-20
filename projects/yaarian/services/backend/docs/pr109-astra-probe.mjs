/* global console, process */
// From projects/yaarian, set CONFIG to the absolute path of this file.
// PROBE=closed npm test -w @yaarian/backend -- src/join-schedule.test.ts --config "$CONFIG" --no-cache
// Repeat with PROBE=due, PROBE=dropped and PROBE=denial (Opus F-T-019-1461).
// Verify "Applied" and at least one failed schedule. At 13e0f20 all four pass 68/68.
const [file, before, after] = {
  closed: ["webhook", 'logging.warnWebhook("livekit_check_failed");\n        await failClosed();', 'logging.warnWebhook("livekit_check_failed");'],
  due: ["join-check", 'if (live.state !== "accepted") await cleanupDueNow(db, deliver, services, call.id);', ''],
  dropped: ["join-check", 'then(dispatch).catch(() => services.delivery.warnDropped())', 'then(dispatch).catch(() => undefined)'],
  denial: ["join-check", 'if (result.outcome === "allowed" || result.outcome === "denied") phase.gate();',
    'if (result.outcome === "allowed") phase.gate();'],
}[process.env.PROBE];
export default {plugins: [{
  name: "review-probe-" + process.env.PROBE, enforce: "pre",
  transform(code, id) {
    if (!id.endsWith("/rooms/" + file + ".ts")) return;
    if (!code.includes(before)) throw Error("probe target missing");
    console.log("Applied " + process.env.PROBE);
    return code.replace(before, after);
  }
}]};
