"""Apply one named mutation to join-check.ts / webhook.ts, run the join tests, restore with git checkout.

Usage: python3 -I mutate.py <backend_dir> <name>...
"""
import subprocess
import sys

JC = "src/rooms/join-check.ts"
WH = "src/rooms/webhook.ts"

MUTATIONS = {
    # F-T-019-1203: first identity match, no ambiguity guard
    "m1203": (JC, [("if (sameIdentity.length > 1) return { done: false };\n", "")]),
    # F-T-019-1204: check then set (two statements) instead of one conditional claim
    "m1204": (JC, [(
        "const claimed = await one(pool, `UPDATE livekit_inbox SET alerted = true WHERE event_id = $1 AND state = 'pending' AND NOT alerted\n"
        "    AND (attempts >= $2 OR received_at <= clock_timestamp() - $3 * interval '1 second') RETURNING event_id`,\n"
        "  [eventId, config.ROOM_CLEANUP_ALERT_ATTEMPTS, config.ROOM_CLEANUP_ALERT_AGE_SECONDS]);",
        "const claimed = await one(pool, `SELECT event_id FROM livekit_inbox WHERE event_id = $1 AND state = 'pending' AND NOT alerted\n"
        "    AND (attempts >= $2 OR received_at <= clock_timestamp() - $3 * interval '1 second')`,\n"
        "  [eventId, config.ROOM_CLEANUP_ALERT_ATTEMPTS, config.ROOM_CLEANUP_ALERT_AGE_SECONDS]);\n"
        "  await new Promise((r) => setTimeout(r, 50));\n"
        "  if (claimed) await pool.query('UPDATE livekit_inbox SET alerted = true WHERE event_id = $1', [eventId]);")]),
    # F-T-019-1205: only update an existing row
    "m1205": (JC, [(
        "await services.pool.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, work, room_name, room_sid, identity, participant_sid)\n"
        "        VALUES ($1, 'participant_joined', floor(extract(epoch FROM clock_timestamp())), 'remove', $2, $3, $4, $5)\n"
        "        ON CONFLICT (event_id) DO UPDATE SET work = 'remove' WHERE livekit_inbox.state = 'pending'`,\n"
        "      [item.id, item.roomName, item.roomSid, item.identity, item.participantSid]);",
        "await services.pool.query(`UPDATE livekit_inbox SET work = 'remove' WHERE event_id = $1 AND state = 'pending'`, [item.id]);")]),
    # F-T-019-1206: webhook no longer refuses controls outside test
    "m1206": (WH, [("  requireTestControls(config, options.controls);\n", "")]),
    # F-T-019-1207: retry re-reads the row before failing closed
    "m1207": (JC, [(
        ".catch(() => failClosed(services, { id: row.event_id, ...targetOf(row) }, controls));",
        ".catch(async () => { const again = (await pool.query<InboxRow>(`SELECT event_id, kind, work, room_name, room_sid, identity, participant_sid FROM livekit_inbox WHERE event_id = $1`, [row.event_id])).rows[0]!; await failClosed(services, { id: again.event_id, ...targetOf(again) }, controls); });")]),
    # F-T-019-1208: a post-commit read of the target that is swallowed (different SQL text than the reproduction)
    "m1208": (JC, [(
        "  await carryOutRemoval(services, eventId, step.target, controls).catch(() => undefined);",
        "  try {\n"
        "    const again = (await services.pool.query<InboxRow>(`SELECT room_name, room_sid, identity, participant_sid, event_id FROM livekit_inbox WHERE event_id = $1 AND state = 'pending'`, [eventId])).rows[0];\n"
        "    if (!again || again.event_id.length < 0) throw new Error('gone');\n"
        "    await carryOutRemoval(services, eventId, targetOf(again), controls).catch(() => undefined);\n"
        "  } catch { /* swallowed */ }")]),
    # F-T-019-1201: no per-lock budget reset (within() still bounds the caller)
    "m1201": (JC, [("    await limitWaits(db, deadline);\n    await lockAccounts", "    await lockAccounts"),
                   ("    await limitWaits(db, deadline);\n    await db.query(\"SELECT 1 FROM calls WHERE id = $1 FOR UPDATE\"", "    await db.query(\"SELECT 1 FROM calls WHERE id = $1 FOR UPDATE\"")]),
    # F-T-019-1201 stronger: no lock timeouts at all and no within() race
    "m1201b": (JC, [("  await db.query(`SET LOCAL lock_timeout = ${left}`);\n", ""),
                    ("step = await within(deadline, attempt(services, eventId, deadline));", "step = await attempt(services, eventId, deadline);")]),
    # F-T-019-1202: first transaction unbounded
    "m1202": (JC, [("    await limitWaits(db, deadline);\n    const row = await one<InboxRow>", "    const row = await one<InboxRow>")]),
    "m1202b": (JC, [("    await limitWaits(db, deadline);\n    const row = await one<InboxRow>", "    const row = await one<InboxRow>"),
                    ("step = await within(deadline, attempt(services, eventId, deadline));", "step = await attempt(services, eventId, deadline);")]),
    # Decision: joined room SID not compared
    "mRs": (JC, [("&& row.room_sid === retained.sid;", ";")]),
    # Decision: cleanup even for an accepted call
    "mCleanupLive": (JC, [("if (live.state !== \"accepted\") await cleanupDueNow", "await cleanupDueNow")]),
    # Decision: no cleanup for non-accepted call
    "mNoCleanup": (JC, [("if (live.state !== \"accepted\") await cleanupDueNow(db, deliver, services, call.id);", "")]),
    # Decision: generation snapshot ignored
    "mSnapshot": (JC, [("if (!sameGeneration(snapshot, retained)) return \"outdated\";", "")]),
    # Decision: final deadline check removed
    "mDeadline": (JC, [("if (checked.getTime() >= callDeadline(live, services.config)) {", "if (false && checked.getTime() >= callDeadline(live, services.config)) {")]),
    # Prune pending too
    "mPrune": (JC, [("DELETE FROM livekit_inbox WHERE state = 'done' AND completed_at <", "DELETE FROM livekit_inbox WHERE completed_at IS NULL OR completed_at <")]),
    # Alert more than once
    "mAlert": (JC, [("AND state = 'pending' AND NOT alerted\n", "AND state = 'pending'\n")]),
    # Removal completes on a failed listing
    "mListFail": (JC, [("  } catch {\n    return { done: false };\n  }\n}", "  } catch {\n    return { done: true };\n  }\n}")]),
    # Ambiguous room listing completes
    "mRoomsDup": (JC, [("if (named.length > 1) return { done: false };", "if (named.length > 1) return { done: true };")]),
    # Remove by identity ignoring participant SID
    "mPsid": (JC, [("if (!present || present.sid !== target.participantSid) return { done: true, replacement: present?.sid };",
                    "if (!present) return { done: true };")]),
    # No replacement check
    "mReplacement": (JC, [("if (result.replacement) await queueFreshCheck(services.pool, target, result.replacement);\n", "")]),
    # processInboxEvent ignores test-control guard
    "mGuardJC": (JC, [("  if (controls !== undefined && config.DEPLOY_ENV !== \"test\") throw", "  if (false && controls !== undefined && config.DEPLOY_ENV !== \"test\") throw")]),
    # Webhook: no fail-closed on intake DB error
    "mIntakeFC": (WH, [("      logging.warnWebhook(\"livekit_inbox_unavailable\");\n      await failClosed();", "      logging.warnWebhook(\"livekit_inbox_unavailable\");")]),
    # Webhook: no fail-closed on check error
    "mCheckFC": (WH, [("        logging.warnWebhook(\"livekit_check_failed\");\n        await failClosed();", "        logging.warnWebhook(\"livekit_check_failed\");")]),
    # Removal loop: unlimited removals -> 1 removal only
    "mMaxRem": (JC, [("const MAX_REMOVALS_PER_PASS = 2;", "const MAX_REMOVALS_PER_PASS = 0;")]),
}


def run(backend: str, name: str) -> str:
    path, edits = MUTATIONS[name]
    full = f"{backend}/{path}"
    text = open(full, encoding="utf-8").read()
    for old, new in edits:
        if text.count(old) != 1:
            return f"{name}: PATTERN NOT FOUND ({text.count(old)})"
        text = text.replace(old, new)
    open(full, "w", encoding="utf-8").write(text)
    try:
        proc = subprocess.run(["npx", "vitest", "run", "src/join-check.test.ts", "src/join-removal.test.ts", "src/webhook-intake.test.ts"],
                              cwd=backend, capture_output=True, text=True, timeout=400)
        out = proc.stdout + proc.stderr
        failed = [line.strip() for line in out.splitlines() if (" × " in line or "FAIL " in line) and "test.ts" in line]
        summary = [line.strip() for line in out.splitlines() if line.strip().startswith("Tests ")]
        return f"{name}: rc={proc.returncode} {summary} failing={failed[:6]}"
    finally:
        subprocess.run(["git", "checkout", "--", path], cwd=backend, check=True)


if __name__ == "__main__":
    backend = sys.argv[1]
    for mutation in sys.argv[2:]:
        print(run(backend, mutation), flush=True)
