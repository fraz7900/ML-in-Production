"""Apply one named mutation to the head calls.ts and run calls.view.test.ts; print survived/killed."""
import os
import subprocess
import sys

HEAD_SRC, TARGET, VITEST, ROOT = sys.argv[1:5]

MUTANTS = {
    "M1-marker-any-state": (
        '(call) => call.acceptedByThisSession === undefined || call.state === "accepted"',
        "(call) => true",
    ),
    "M2-marker-true-only-check": (
        '(call) => call.acceptedByThisSession === undefined || call.state === "accepted"',
        '(call) => call.acceptedByThisSession !== true || call.state === "accepted"',
    ),
    "M3-coerce-boolean": (
        "acceptedByThisSession: z.boolean().optional()",
        "acceptedByThisSession: z.coerce.boolean().optional()",
    ),
    "M4-string-marker": (
        "acceptedByThisSession: z.boolean().optional()",
        "acceptedByThisSession: z.union([z.boolean(), z.string()]).optional()",
    ),
    "M5-nullable": (
        "acceptedByThisSession: z.boolean().optional()",
        "acceptedByThisSession: z.boolean().nullable().optional()",
    ),
    "M6-loose-view": (
        ".strictObject({ ...callFields, acceptedByThisSession",
        ".looseObject({ ...callFields, acceptedByThisSession",
    ),
    "M7-drop-view-participants": (
        "  .strictObject({ ...callFields, acceptedByThisSession: z.boolean().optional() })\n  .refine(participantsDiffer, CALLER_CALLEE_MESSAGE)\n",
        "  .strictObject({ ...callFields, acceptedByThisSession: z.boolean().optional() })\n",
    ),
    "M8-drop-view-ringwindow": (
        "  .strictObject({ ...callFields, acceptedByThisSession: z.boolean().optional() })\n  .refine(participantsDiffer, CALLER_CALLEE_MESSAGE)\n  .refine(ringWindowIsValid, RING_WINDOW_MESSAGE)\n",
        "  .strictObject({ ...callFields, acceptedByThisSession: z.boolean().optional() })\n  .refine(participantsDiffer, CALLER_CALLEE_MESSAGE)\n",
    ),
    "M9-marker-on-Call": (
        "  .strictObject(callFields)\n",
        "  .strictObject({ ...callFields, acceptedByThisSession: z.boolean().optional() })\n",
    ),
    "M10-required-marker": (
        "acceptedByThisSession: z.boolean().optional()",
        "acceptedByThisSession: z.boolean()",
    ),
    "M11-header-value": ('CALL_VIEW_HEADER_VALUE = "2"', 'CALL_VIEW_HEADER_VALUE = "1"'),
    "M12-header-name": ('CALL_VIEW_HEADER = "Call-View"', 'CALL_VIEW_HEADER = "call-view"'),
    "M13-ring-max-off-by-one": (
        "windowMs <= MAX_CALL_RING_TIMEOUT_SECONDS * MS_PER_SECOND",
        "windowMs < MAX_CALL_RING_TIMEOUT_SECONDS * MS_PER_SECOND",
    ),
    "M14-ring-window-zero-ok": ("windowMs > 0 &&", "windowMs >= 0 &&"),
    "M15-caller-msg": (
        'CALLER_CALLEE_MESSAGE = "caller and callee must differ"',
        'CALLER_CALLEE_MESSAGE = "caller and callee differ"',
    ),
    "M16-view-wrong-state": ('call.state === "accepted",', 'call.state !== "ringing",'),
    "M17-view-optional-field": (
        ".strictObject({ ...callFields, acceptedByThisSession",
        ".strictObject({ ...callFields, ringExpiresAt: UtcTimestamp.optional(), acceptedByThisSession",
    ),
    "M18-view-extra-sessionId": (
        "acceptedByThisSession: z.boolean().optional() })",
        "acceptedByThisSession: z.boolean().optional(), sessionId: z.string().optional() })",
    ),
    "M19-view-literal-true": (
        "acceptedByThisSession: z.boolean().optional()",
        "acceptedByThisSession: z.literal(true).optional()",
    ),
    "M20-view-optional-friendship": (
        ".strictObject({ ...callFields, acceptedByThisSession",
        ".strictObject({ ...callFields, friendshipId: FriendshipId.optional(), acceptedByThisSession",
    ),
    "M21-view-optional-id": (
        ".strictObject({ ...callFields, acceptedByThisSession",
        ".strictObject({ ...callFields, id: CallId.optional(), acceptedByThisSession",
    ),
    "M22-view-state-string": (
        ".strictObject({ ...callFields, acceptedByThisSession",
        ".strictObject({ ...callFields, state: z.string(), acceptedByThisSession",
    ),
}


def main() -> int:
    with open(HEAD_SRC, encoding="utf-8") as handle:
        head = handle.read()
    names = sys.argv[5:] or list(MUTANTS)
    survived = []
    for name in names:
        before, after = MUTANTS[name]
        if head.count(before) != 1:
            print(f"{name}: PATTERN-NOT-UNIQUE ({head.count(before)})")
            continue
        with open(TARGET, "w", encoding="utf-8") as handle:
            handle.write(head.replace(before, after))
        run = subprocess.run(
            [VITEST, "run", "--root", ROOT, "src/calls.view.test.ts"],
            capture_output=True, text=True, env=os.environ.copy(),
        )
        verdict = "survived" if run.returncode == 0 else "killed"
        failed = [line.strip() for line in run.stdout.splitlines() if line.strip().startswith("×")][:3]
        print(f"{name}: {verdict} {failed}")
        if verdict == "survived":
            survived.append(name)
    with open(TARGET, "w", encoding="utf-8") as handle:
        handle.write(head)
    print("SURVIVED:", survived)
    return 0


if __name__ == "__main__":
    sys.exit(main())
