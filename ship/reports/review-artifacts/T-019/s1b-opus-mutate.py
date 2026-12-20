"""T-019 slice 1b Opus second review: mutation runner for calls/routes.ts.

Usage (from services/backend): python3 -I mutate.py <routes.ts path> <mutation id>
Applies one exact string replacement (must match exactly once) to routes.ts in place.
The caller restores the file with `git checkout -- src/calls/routes.ts` after each run.
"""
import sys

ACCEPT_FENCE = '        if (await roomCleanupPending(db, id)) throw new HttpError(503, "internal", true);\n'
PREPARE_FENCE = (
    "    if (await roomCleanupPending(db, id)) {\n"
    "      await db.query(\"UPDATE calls SET room_retry_at = clock_timestamp() + interval '2 seconds' WHERE id = $1\", [id]);\n"
    "      return { call: fresh };\n"
    "    }\n"
)

MUTATIONS = {
    # settle stores no nonce
    "M1-no-nonce": ("[call.id, attempt.nonce, sid ?? null]", "[call.id, null, sid ?? null]"),
    # settle stores no SID
    "M2-no-sid": ("[call.id, attempt.nonce, sid ?? null]", "[call.id, attempt.nonce, null]"),
    # CreateRoom sender passes no SID
    "M3-send-no-sid": ("created, sent.sid);", "created);"),
    # prepareRoom probe settle passes no SID
    "M4-probe-no-sid": ("fresh, pending, true, room.sid) };", "fresh, pending, true) };"),
    # accept fence removed
    "M5-no-accept-fence": (ACCEPT_FENCE, ""),
    # prepareRoom fence removed
    "M6-no-prepare-fence": (PREPARE_FENCE, ""),
    # generation written even when the create did not happen
    "M7-nonce-before-created": (
        '  if (fresh.state !== "accepted" || !created) return fresh;\n',
        '  await db.query("UPDATE calls SET room_nonce = $2 WHERE id = $1", [call.id, attempt.nonce]);\n'
        '  if (fresh.state !== "accepted" || !created) return fresh;\n',
    ),
    # settle proceeds even when the attempt's record is gone
    "M8-settle-without-record": (
        '    [call.id, attempt.nonce])) return call;\n', '    [call.id, attempt.nonce])) { /* mutant */ }\n'),
    # fence keeps the 503 but stops pushing room_retry_at (scheduling only)
    "M9-fence-no-backoff": (
        PREPARE_FENCE,
        "    if (await roomCleanupPending(db, id)) {\n      return { call: fresh };\n    }\n",
    ),
    # fence ignores a backed-off cleanup row (only due rows fence)
    "M10-fence-only-due": (
        '"SELECT 1 FROM room_cleanup WHERE call_id = $1", [callId]',
        '"SELECT 1 FROM room_cleanup WHERE call_id = $1 AND retry_at <= clock_timestamp()", [callId]',
    ),
    # prepareRoom fence moved before the pending-provisioning branch (blocks settling a pending create)
    "M11-prepare-fence-before-pending": (
        "    const pending = await pendingProvisioning(db, id);\n    if (pending) {\n",
        PREPARE_FENCE.replace("{ call: fresh }", "{ call: fresh }") +
        "    const pending = await pendingProvisioning(db, id);\n    if (pending) {\n",
    ),
}


def main() -> None:
    path, mutation = sys.argv[1], sys.argv[2]
    old, new = MUTATIONS[mutation]
    with open(path, encoding="utf-8") as handle:
        text = handle.read()
    if text.count(old) != 1:
        sys.exit(f"{mutation}: pattern matched {text.count(old)} times")
    if mutation == "M11-prepare-fence-before-pending":
        text = text.replace(PREPARE_FENCE, "", 1)
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(text.replace(old, new, 1))


if __name__ == "__main__":
    main()
