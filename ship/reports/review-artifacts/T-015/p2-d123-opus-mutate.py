"""T-015 D-123 Opus delta: one-line mutations of the round-2 fixes, each run against the targeted Jest selection.

Usage: python3 -I mutate.py <scratch-root>. Each copy hNN is a git-archive of that PR head with the locked node_modules
linked in. Every mutation is applied, tested and reverted by rewriting the original text.
"""
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(sys.argv[1])
CC = "src/calls/CallController.ts"
AQ = "src/calls/audioQueue.ts"
LK = "src/calls/liveKitMedia.ts"
CL = "src/ui/CallLayer.tsx"

M721_GUARD = "    if (this.gen !== before) return null; // F-T-015-721: an abort listener re-entered (Block, hang-up) and already moved on: this transition is void\n"
M725_OLD = 'if (slot.verifyPending && !(call.state === "ringing" && slot.acceptedObserved)) this.slot'
M724_OLD = (
    '      this.failLocally(joining, "connection_error"); // F-T-015-724: retire the failed call FIRST: releasing the handle can re-enter\n'
    "      this.releaseMedia(join); // F-T-015-709: never publish active for a room that is not connected\n"
    "      return;\n"
)
M724_NEW = (
    "      this.releaseMedia(join);\n"
    '      return this.failLocally(joining, "connection_error");\n'
)
M705_OLD = """    try {
      const ack = await attempt(() => bridge.stop());
      const confirmed = settledOk(ack, false);
      if (confirmed && nativeOwner === owner) {
        nativeOwner = null;
        uncertain = false;
      } else if (!confirmed) {
        uncertain = true;
      }
      return confirmed;
    } finally {
      stopping.delete(owner); // F-T-015-705: cleared only after ownership and uncertainty were updated, in the same turn
    }
"""
M705_NEW = """    const ack = await attempt(() => bridge.stop()).finally(() => stopping.delete(owner));
    const confirmed = settledOk(ack, false);
    if (confirmed && nativeOwner === owner) {
      nativeOwner = null;
      uncertain = false;
    } else if (!confirmed) {
      uncertain = true;
    }
    return confirmed;
"""
M723_OLD = """    const stillShown = controller.snapshot().gen === endedGen;
    setBlockFailure((current) => {
      if (result === "failed") return stillShown ? { runtime, gen: endedGen } : current;
      return current !== null && current.runtime === runtime && current.gen === endedGen ? null : current;
    });
"""
T88 = ["p2-r2-astra-88", "p2-r2-astra-725", "callControllerP2Fix88b", "p2-astra-88", "callControllerP2Fix88"]
T92 = ["p2-r2-astra-92", "callControllerP2Fix92b"]
T97 = ["p2-r2-astra-97", "audioQueueP2Fix97b", "audioQueue"]
T99 = ["liveKitMedia", "p2-r2-astra-99"]
T102 = ["p2-r2-astra-102", "callLayerP2Fix102b", "callLayer"]

MUTATIONS = [
    ("721 drop reentry guard in move", "h88", CC, M721_GUARD, "", T88),
    ("721 drop reentry guard in move (#102 head)", "h102", CC, M721_GUARD, "", T88),
    ("725 drop stale-ringing exception", "h88", CC, M725_OLD, "if (slot.verifyPending) this.slot", T88),
    ("725 drop stale-ringing exception (#102 head)", "h102", CC, M725_OLD, "if (slot.verifyPending) this.slot", T88),
    ("724 release before retire (old order)", "h92", CC, M724_OLD, M724_NEW, T92),
    ("724 release before retire (#102 head)", "h102", CC, M724_OLD, M724_NEW, T92),
    ("705 clear stopping before ownership update (old)", "h97", AQ, M705_OLD, M705_NEW, T97),
    ("705 ignore stopping in transfer", "h97", AQ, " || stopping.has(lease.id)) return null;", ") return null;", T97),
    ("705 clear stopping before ownership update (#102 head)", "h102", AQ, M705_OLD, M705_NEW, T97),
    ("722 acquire with leaseId -1 (astra patch)", "h99", LK, "leaseId: this.lease.id, signal", "leaseId: -1, signal", T99),
    ("722 acquire with lease id + 1000", "h99", LK, "leaseId: this.lease.id, signal", "leaseId: this.lease.id + 1000, signal", T99),
    ("722 acquire with leaseId -1 (#102 head)", "h102", LK, "leaseId: this.lease.id, signal", "leaseId: -1, signal", T99),
    ("723 old unconditional write", "h102", CL, M723_OLD, '    setBlockFailure(result === "failed" ? { runtime, gen: endedGen } : null);\n', T102),
    ("723 failure ignores stillShown", "h102", CL, 'return stillShown ? { runtime, gen: endedGen } : current;', "return { runtime, gen: endedGen };", T102),
    ("723 success clears unconditionally", "h102", CL, "return current !== null && current.runtime === runtime && current.gen === endedGen ? null : current;", "return null;", T102),
    ("723 success ignores runtime", "h102", CL, "current !== null && current.runtime === runtime && current.gen", "current !== null && current.gen", T102),
    ("723 success ignores gen", "h102", CL, "current.runtime === runtime && current.gen === endedGen ? null", "current.runtime === runtime ? null", T102),
    ("723 stillShown always true", "h102", CL, "const stillShown = controller.snapshot().gen === endedGen;", "const stillShown = true;", T102),
]


def run_jest(mobile: pathlib.Path, tests: list[str]) -> tuple[int, str]:
    proc = subprocess.run(["npx", "jest", "--runInBand", *tests], cwd=mobile, capture_output=True, text=True, timeout=600)
    summary = [line for line in (proc.stdout + proc.stderr).splitlines() if line.startswith("Tests:")]
    return proc.returncode, summary[-1] if summary else "no summary"


def main() -> None:
    for name, copy, rel, old, new, tests in MUTATIONS:
        mobile = ROOT / copy / "projects/yaarian/apps/mobile"
        path = mobile / rel
        original = path.read_text()
        if original.count(old) != 1:
            print(f"SKIP  {name}: anchor found {original.count(old)} times")
            continue
        path.write_text(original.replace(old, new))
        try:
            code, summary = run_jest(mobile, tests)
        finally:
            path.write_text(original)
        print(f"{'KILLED' if code != 0 else 'SURVIVED'}  {name} [{copy}]  {summary}", flush=True)


if __name__ == "__main__":
    main()
