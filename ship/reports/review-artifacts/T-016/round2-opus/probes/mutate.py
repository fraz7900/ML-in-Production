#!/usr/bin/env python3
"""Mutation checks for T-016 round 2 (run against a /tmp copy of 0be9a1b, never the worktree)."""
import json
import subprocess
import sys

ROOT = "/tmp/t016r2opus-base.pTDP/0be9a1b/projects/yaarian/services/backend"
REPO = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-016-r2-review-opus"
REL = "projects/yaarian/services/backend/"
VITEST = ["node", "../../node_modules/vitest/vitest.mjs", "run"]

PROV = "F-T-016-1|F-T-016-8|intermediary 503|fences a held mint-time|repeated"
MUTATIONS = [
    ("M1 settle on confirmed absence (no timer)", "src/rooms/media.ts",
     'if (room?.nonce === pending.nonce || pending.state === "released") {',
     'if (room === null || room?.nonce === pending.nonce || pending.state === "released") {',
     ["src/backend.test.ts", "-t", PROV]),
    ("M2 follow redirects", "src/rooms/media.ts", 'redirect: "manual"', 'redirect: "follow"',
     ["src/media.test.ts", "src/backend.test.ts", "-t", "F-T-016-8|redirect"]),
    ("M3 every transport error counts as not sent", "src/rooms/media.ts",
     "throw failedBeforeSend(error) ? new FirstHopFailure() : error;", "throw new FirstHopFailure();",
     ["src/media.test.ts", "src/backend.test.ts", "-t", PROV + "|redirect|not sent|uncertain"]),
    ("M4 ignore operator release in cleanup", "src/rooms/media.ts",
     'if (room?.nonce === pending.nonce || pending.state === "released") {', "if (room?.nonce === pending.nonce) {",
     ["src/backend.test.ts", "-t", "intermediary 503|operator"]),
    ("M5 ignore operator release for an accepted call", "src/calls/routes.ts",
     'if (pending.state !== "released") return { call: fresh };', "return { call: fresh };",
     ["src/backend.test.ts"]),
    ("M6 delete cleanup row while provisioning remains", "src/rooms/media.ts",
     "if (await pendingProvisioning(db, callId)) return postponeCleanup(db, services, callId);", "",
     ["src/backend.test.ts", "-t", PROV]),
    ("M7a gate unbounded (sequential loop kept)", "src/delivery.ts", "new Gate(WORKERS)", "new Gate(1000)",
     ["src/backend.test.ts", "src/delivery.test.ts", "-t", "F-T-016-9|gate"]),
    ("M7b parallel sockets (gate kept)", "src/delivery.ts",
     "for (const send of [...(this.listeners.get(account) ?? [])]) await send(frame, authorize, ring);",
     "await Promise.all([...(this.listeners.get(account) ?? [])].map((send) => send(frame, authorize, ring)));",
     ["src/backend.test.ts", "-t", "F-T-016-9"]),
    ("M8 budget not shared", "src/delivery.ts", "this.outstanding.size >= WORKERS", "this.outstanding.size >= 1000",
     ["src/delivery.test.ts"]),
    ("M9 no abort grace", "src/delivery.ts", "const PUSH_ABORT_GRACE_MS = 50;", "const PUSH_ABORT_GRACE_MS = 0;",
     ["src/delivery.test.ts"]),
    ("M10 slot never released", "src/delivery.ts", ".finally(() => { this.outstanding.delete(account); });",
     ";", ["src/delivery.test.ts"]),
    ("M11 no DEPLOY_ENV guard in the executable", "src/index.ts",
     "if (process.env.DEPLOY_ENV === undefined) throw new DeployEnvRequired();", "", ["src/app.test.ts"]),
    ("M12 no ambiguous label", "src/calls/routes.ts",
     "await markProvisioningAmbiguous(services, call.id, attempt.nonce);", "",
     ["src/backend.test.ts", "-t", PROV]),
]


def original(path: str) -> str:
    return subprocess.run(["git", "-C", REPO, "show", f"0be9a1b:{REL}{path}"], check=True,
                          capture_output=True, text=True).stdout


def write(path: str, text: str) -> None:
    with open(f"{ROOT}/{path}", "w", encoding="utf8") as handle:
        handle.write(text)


def main() -> int:
    only = sys.argv[1:]
    results = []
    for name, path, before, after, args in MUTATIONS:
        if only and not any(name.startswith(prefix) for prefix in only):
            continue
        source = original(path)
        if source.count(before) != 1:
            results.append({"mutation": name, "error": f"pattern count {source.count(before)}"})
            continue
        write(path, source.replace(before, after))
        try:
            run = subprocess.run(VITEST + args, cwd=ROOT, capture_output=True, text=True, timeout=900)
        finally:
            write(path, source)
        summary = [line.strip() for line in run.stdout.splitlines() if line.strip().startswith(("Tests", "Test Files"))]
        failed = [line.strip() for line in run.stdout.splitlines() if line.strip().startswith("×")]
        results.append({"mutation": name, "exit": run.returncode, "killed": run.returncode != 0,
                        "summary": summary, "failed": failed[:8]})
        print(json.dumps(results[-1]), flush=True)
    with open("/tmp/t016r2opus/logs/mutations.json", "w", encoding="utf8") as handle:
        json.dump(results, handle, indent=1)
    return 0


if __name__ == "__main__":
    sys.exit(main())
