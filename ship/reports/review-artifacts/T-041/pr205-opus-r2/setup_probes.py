"""Put the probes into the scratch copies and make one more copy without either busy check. Changes only data/s205b."""
import pathlib
import shutil

ROOT = pathlib.Path("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data")
COPIES = ROOT / "s205b/services"
PROBES = ROOT / "pr205-opus-r2"
MINE = '  if (facts.mineBusy) throw new HttpError(409, "conflict", true);\n'
THEIRS = '  if (facts.theirsBusy) throw new HttpError(409, "receiving_off", true);\n'

target = COPIES / "m-no-code"
if not target.exists():
    shutil.copytree(COPIES / "m-clean", target)
routes = target / "src/calls/routes.ts"
text = routes.read_text()
if MINE in text:
    if text.count(MINE) != 1 or text.count(THEIRS) != 1:
        raise SystemExit("the busy checks were not found exactly once")
    routes.write_text(text.replace(MINE, "").replace(THEIRS, ""))
for copy in ("m-clean", "m-no-constraint", "m-no-code"):
    shutil.copy(PROBES / "races.test.ts", COPIES / copy / "src/races.test.ts")
shutil.copy(PROBES / "migration.test.ts", COPIES / "m-clean/src/migration.test.ts")
print("ready")
