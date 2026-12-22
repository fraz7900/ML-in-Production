"""Run in a disposable backend copy with node_modules available. Exit 1 if H-104 lets the changed grant through."""
from pathlib import Path
import subprocess

route = Path("src/rooms/routes.ts")
original = route.read_text()
needle = "canSubscribe: true,"
assert original.count(needle) == 1
mutant = original.replace(needle, '''canSubscribe: !(await db.query(`
          SELECT 1 FROM pg_locks WHERE relation = 'reports'::regclass
            AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
            AND mode = 'RowExclusiveLock' AND granted
        `)).rowCount,''')
mutant = mutant.replace("const expiresAt = exp * 1000;", """console.log("H104 canSubscribe", JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString()).video.canSubscribe);
      const expiresAt = exp * 1000;""")
try:
    route.write_text(mutant)
    result = subprocess.run(["node_modules/.bin/vitest", "run", "--disableConsoleIntercept", "--silent=false", "src/call-refs-reports.test.ts", "-t", "V's GET call and V's token"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    print(result.stdout)
    assert "H104 canSubscribe true" in result.stdout and "H104 canSubscribe false" in result.stdout, "Mutation did not execute as intended"
    assert result.returncode != 0, "H-104 accepted different signed canSubscribe grants"
finally:
    route.write_text(original)
