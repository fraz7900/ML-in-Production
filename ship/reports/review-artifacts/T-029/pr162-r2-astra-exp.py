"""In a disposable backend copy with node_modules linked, run python3 pr162-r2-astra-exp.py."""
from pathlib import Path
import re
import subprocess

route = Path("src/rooms/routes.ts")
orig = route.read_text()
assert "/data/" in str(route.resolve())
needle = "start + config.LIVEKIT_TOKEN_TTL_SECONDS"
assert orig.count(needle) == 1
mutant = orig.replace(needle, """start + ((await db.query(`
        SELECT 1 FROM pg_locks WHERE relation = 'reports'::regclass
          AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
          AND mode = 'RowExclusiveLock' AND granted
      `)).rowCount ? 10 : config.LIVEKIT_TOKEN_TTL_SECONDS)""")
mutant = mutant.replace("const expiresAt = exp * 1000;", """
      const signed = JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString());
      console.log("H104 signed lifetime", signed.exp - signed.nbf);
      const expiresAt = exp * 1000;""")
try:
    route.write_text(mutant)
    result = subprocess.run(["node_modules/.bin/vitest", "run", "--disableConsoleIntercept", "--silent=false",
        "src/call-refs-reports.test.ts", "-t", "V's GET call and V's token"],
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    print(result.stdout)
    spans = list(map(int, re.findall(r"H104 signed lifetime (\d+)", result.stdout)))
    assert len(spans) == 2 and spans[0] - spans[1] >= 45, spans
    assert result.returncode != 0, "H-104 accepted different signed lifetimes"
finally:
    route.write_text(orig)
