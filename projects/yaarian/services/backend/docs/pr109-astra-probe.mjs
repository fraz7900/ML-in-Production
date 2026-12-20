// From projects/yaarian, set CONFIG to the absolute path of this file.
// PROBE=closed npm test -w @yaarian/backend -- src/join-schedule.test.ts --config "$CONFIG" --no-cache
// Repeat with PROBE=due and PROBE=dropped. Verify "Applied" for each run.
// Each mutation should fail at least one schedule. At 13e0f20 all three runs pass 68/68.
const [file, before, after] = {
  closed: ["webhook", 'logging.warnWebhook("livekit_check_failed");\n        await failClosed();', 'logging.warnWebhook("livekit_check_failed");'],
  due: ["join-check", 'if (live.state !== "accepted") await cleanupDueNow(db, deliver, services, call.id);', ''],
  dropped: ["join-check", 'then(dispatch).catch(() => services.delivery.warnDropped())', 'then(dispatch).catch(() => undefined)'],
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
