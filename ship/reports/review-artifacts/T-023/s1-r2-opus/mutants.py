"""Mutation check of src/sync/resource.ts and src/viewmodel/consentSync.ts against the committed mobile suites.

Run from the scratch apps/mobile directory: python3 -I <this file> <apps/mobile dir>
Each mutant is one exact string replacement; the original file is written back after every run.
"""
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(sys.argv[1])
ONLY = sys.argv[2].split(",") if len(sys.argv) > 2 else None  # mutant ids, e.g. M11,M12
EXTRA = sys.argv[3:]  # extra suites (the reviewer's opusR2.test.ts kill tests)
SUITES = [
    "__tests__/resource.test.ts",
    "__tests__/consentSync.test.ts",
    "__tests__/consentSyncRound1.test.ts",
    "__tests__/consentSyncD040Stronger.test.ts",
    "__tests__/clientSync.acceptance.test.ts",
    "__tests__/consent.test.ts",
]
R = "src/sync/resource.ts"
C = "src/viewmodel/consentSync.ts"
V = "src/viewmodel/consent.ts"
MUTANTS = [
    ("M01 idle ignores outstanding reads (F-T-023-3 revert)", R,
     "const idle = this.inFlight === null && this.reading === 0 &&", "const idle = this.inFlight === null &&"),
    ("M02 no VERIFY_WAIT_MS bound on holding writes", R,
     "seq > this.appliedSeq && seq > this.releasedSeq", "seq > this.appliedSeq"),
    ("M03 retire equal values while hints are held (F-T-023-4 revert)", R,
     "if (this.uncertain || this.hints.length > 0 || this.confirmed === null) return false;",
     "if (this.uncertain || this.confirmed === null) return false;"),
    ("M04 accept a read that crossed a write", R,
     "if (ticket.busy || ticket.epoch !== this.epoch) {", "if (false) {"),
    ("M05 accept a read that predates a disagreeing hint", R,
     "if (predatesHint && !this.hints.every((hint) => this.spec.same(hint, fresh))) return;", "void predatesHint;"),
    ("M06 a reply matching ANY hint clears them (F-T-018-303 revert)", R,
     "if (this.hints.every((hint) => this.spec.same(hint, reply))) this.hints = [];",
     "if (this.hints.some((hint) => this.spec.same(hint, reply))) this.hints = [];"),
    ("M07 no coalescing: currentVerify always false", R,
     "return [...this.verifies].some(([seq, read]) => seq > this.appliedSeq && read.epoch === this.epoch);",
     "return false;"),
    ("M08 accepted read keeps the obsolete backoff timer (F-T-023-8 revert)", R,
     "    this.retryDelay = 0;\n    this.cancelRetry?.(); // the doubt the timer was waiting out is gone\n    this.cancelRetry = null;",
     "    this.retryDelay = 0;"),
    ("M09 attach does not republish (F-T-023-9 revert)", R,
     "    this.detached = false;\n    this.emit();", "    this.detached = false;"),
    ("M10 retirement at dispatch not published (F-T-023-2 revert)", R,
     "      if (retired) this.emit();", "      void retired;"),
    ("M11 drop every event while detached (consult item 4 revert)", R,
     "if (this.detached && this.inFlight === null) return;", "if (this.detached) return;"),
    ("M12 a settled write does not cancel the backoff timer", R,
     "    this.cancelRetry?.(); // a write just settled", "    this.cancelRetry?.call; // a write just settled"),
    ("M13 detached idle resource still sends reads", R,
     "    if (this.detached && this.desired.size === 0) return;\n", ""),
    ("M14 no backoff while detached (F-T-023-1 revert)", R,
     "    if (this.cancelRetry !== null) return;\n    this.retryDelay", "    if (this.cancelRetry !== null || this.detached) return;\n    this.retryDelay"),
    ("M15 checking ignores hints", R,
     "checking: this.uncertain || this.hints.length > 0,", "checking: this.uncertain,"),
    ("M16 ambiguous failure not uncertain", R,
     "if (this.spec.isAmbiguous(failure)) this.uncertain = true;", "void this.spec.isAmbiguous;"),
    ("M17 accepted read does not reset backoff delay", R,
     "    this.retryDelay = 0;\n", "\n"),
    ("M18 an event equal to the cache is dropped even with hints held", R,
     "&& !this.uncertain && this.hints.length === 0;", "&& !this.uncertain;"),
    ("M19 settle does not retire sent entries (consult choice 3 hazard)", R,
     "    this.retire(sent);\n    this.cancelRetry", "    if (!failed) this.retire(sent);\n    this.cancelRetry"),
    ("M20 hintCut not advanced by a duplicate hint", R,
     "    this.hintCut = this.seq;\n    this.emit();\n    this.drain();\n  }\n\n  private build",
     "    if (this.hints.length === 1) this.hintCut = this.seq;\n    this.emit();\n    this.drain();\n  }\n\n  private build"),
    ("M21 a reply not matching hints does not re-cut", R,
     "    else this.hintCut = this.seq;", "    else void 0;"),
    ("M22 optimistic view keeps friend's mutual on enable", V,
     "mutual: enabled && state.mutual", "mutual: state.mutual"),
    ("M23 events for other friendships accepted", C,
     "if (state.friendshipId === this.friendshipId) this.resource.receive(state);", "this.resource.receive(state);"),
    ("M24 intend accepted while detached", R,
     "if (this.detached || this.confirmed === null) return;", "if (this.confirmed === null) return;"),
    # Round-1 Astra mutants (s1-astra/mutants.py), re-applied to the head code.
    ("M25 round-1 transient", R, "this.hintCut = this.seq;\n    this.emit();",
     "this.hintCut = this.seq;\n    const old = this.confirmed;\n    if (this.uncertain) this.confirmed = event;\n    this.emit();\n    this.confirmed = old;"),
    ("M26 round-1 ignore-contrary", R, "this.confirmed = fresh;",
     "if (!this.hints.length || this.hints.some(hint => this.spec.same(hint, fresh))) this.confirmed = fresh;"),
    ("M27 round-1 last-only", R, "this.hints.every((hint) => this.spec.same(hint, reply))",
     "this.spec.same(this.hints.at(-1)!, reply)"),
    ("M28 round-1 ignore-disagreement", R, "this.hintCut = this.seq;\n    this.emit();", "this.hints = [];\n    this.emit();"),
]


def run() -> bool:
    # With extra suites, run only the reviewer's kill tests R2-7 and R2-9 (the others fail at head by design).
    args = [*EXTRA, "-t", "R2-7|R2-9"] if EXTRA else SUITES
    proc = subprocess.run(["npx", "jest", "--runInBand", *args], cwd=ROOT, capture_output=True, text=True)
    return proc.returncode == 0


def main() -> None:
    print("baseline", "PASS" if run() else "FAIL", flush=True)
    for name, rel, old, new in MUTANTS:
        if ONLY and name.split()[0] not in ONLY:
            continue
        path = ROOT / rel
        original = path.read_text()
        if original.count(old) != 1:
            print(f"{name}: NOT APPLIED (pattern count {original.count(old)})", flush=True)
            continue
        path.write_text(original.replace(old, new))
        try:
            survived = run()
        finally:
            path.write_text(original)
        print(f"{name}: {'SURVIVED' if survived else 'killed'}", flush=True)


main()
