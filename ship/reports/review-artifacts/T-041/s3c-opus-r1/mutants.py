"""Make broken copies of the backend in the scratch folder. Never touches the worktree's own source.

Usage: python3 -I mutants.py <scratch folder that holds head/>
"""
import pathlib
import shutil
import sys

ROOT = pathlib.Path(sys.argv[1]).resolve()
if ROOT.name != "s3c-scratch" or not (ROOT / "head").is_dir():
    raise SystemExit("not the scratch folder")

APP, ROUTES, MEDIA = "app.ts", "calls/routes.ts", "rooms/media.ts"
SWEEP = "        ringSweep = expireRingingCalls(maintenanceServices)\n"
RECORD = "      await recordRoomCleanup(db, call.id); // no close here: the sweep must not wait for LiveKit (F-T-041-401)\n"
MUTANTS = {
    "m01_back_in_pass": [(APP, "        if (ringSweep) return;\n", "        if (Date.now() > 0) return;\n"),
                         (APP, "          await removals.retryInbox();\n",
                          "          await removals.retryInbox();\n          await expireRingingCalls(maintenanceServices);\n")],
    "m02_no_overlap_guard": [(APP, "        if (ringSweep) return;\n", "")],
    "m03_close_does_not_wait": [(APP, "    await ringSweep;\n", "")],
    "m04_timer_not_cleared": [(APP, "    clearInterval(ringTimer);\n", "")],
    "m05_sweep_closes_room": [(ROUTES, RECORD, "      await queueRoomCleanup(db, deliver, services, call.id);\n")],
    "m06_failure_not_logged": [(APP, '.catch(() => logging.logger.error("ring_sweep"))', ".catch(() => undefined)")],
    "m07_no_cleanup_row": [(ROUTES, RECORD, "")],
    "m08_foreground_pool": [(APP, SWEEP, "        ringSweep = expireRingingCalls(services)\n")],
    "m09_event_twice": [(ROUTES, RECORD, RECORD + "      deliver([call.caller], (account) => services.delivery.event([account], "
                         "{ type: \"call.expired\", callId: call.id }));\n")],
    "m10_no_skip_locked": [(ROUTES, "LIMIT 25 FOR UPDATE SKIP LOCKED", "LIMIT 25 FOR UPDATE")],
    "m11_missed_twice": [(ROUTES, RECORD, RECORD + "      deliver([call.callee], (account) => services.delivery.standard(account, "
                          "{ kind: \"call.missed\", friendshipId: call.friendship_id }));\n")],
    "m12_stale_sid_lost": [(MEDIA, "  await recordRoomCleanup(db, callId, staleSid);\n", "  await recordRoomCleanup(db, callId);\n")],
    "m13_queue_does_not_close": [(MEDIA, "  deliver.required(() => cleanRoom(services, callId));\n", "")],
}

for name, edits in MUTANTS.items():
    target = ROOT / name
    if target.exists():
        raise SystemExit(f"{target} exists already")
    shutil.copytree(ROOT / "head", target, symlinks=True)
    for file, old, new in edits:
        path = target / "services/backend/src" / file
        text = path.read_text()
        if text.count(old) != 1:
            raise SystemExit(f"{name}: expected one match in {file}, found {text.count(old)}")
        path.write_text(text.replace(old, new))
    print("made", name)
