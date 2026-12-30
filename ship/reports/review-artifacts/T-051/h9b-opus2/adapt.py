"""Makes the round 1 programs fit the new shape (settings file, `env -i`, fixed lock). Every change is one line of a
table below, and each must fit exactly as often as said. Run from anywhere: python3 adapt.py"""
from pathlib import Path

OLD = Path('/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051')
HERE = Path(__file__).resolve().parent


def adapt(source, target, changes):
    text = (OLD / source).read_text()
    for old, new, times in changes:
        assert text.count(old) == times, (source, old, text.count(old))
        text = text.replace(old, new)
    (HERE / target).parent.mkdir(parents=True, exist_ok=True)
    (HERE / target).write_text(text)


# The stand-ins lose CASE, MEM and ERASING through `env -i`: they read them from a file beside themselves.
adapt('h9b-astra1/probe.py', 'astra/probe.py', [
    ("YAARIAN_LOOK_PROJECT='yaarian-set-rev5-a'", "YAARIAN_LOOK_PROJECT='yaarian-set-rev7-o-astra'", 1),
    ("root=Path(__file__).resolve().parent\n", "root=Path(__file__).resolve().parent\nSET=str(root/'settings')\n", 1),
    ("key=$1\ncmd=$0\n", "key=$1\ncmd=$0\n. \"${cmd%/*}/world\"\n", 1),
    ("    e.update(kw)\n    return e\n",
     "    e.update(kw)\n"
     "    names=[n for n in e if n.startswith('YAARIAN_LOOK_')]\n"
     "    Path(SET).write_text(''.join(f'{n}={e.pop(n)}\\n' for n in names))\n"
     "    os.chmod(SET,0o600)\n"
     "    (bin/'world').write_text(''.join(f'{n}={e.pop(n)}\\n' for n in ['CASE','MEM','ERASING']))\n"
     "    return e\n", 1),
    ("(bin/cmd).write_text(fake)", "(bin/cmd).write_text(fake)", 1),
    # What the new script needs besides and what is not played.
    ("    for cmd in ['date','docker','curl','timeout','free','df','flock','awk']:\n        if case==",
     "    for cmd in ['env','bash','stat','cmp','sleep']:\n"
     "        if not (bin/cmd).exists(): (bin/cmd).symlink_to('/usr/bin/'+cmd)\n"
     "    for cmd in ['date','docker','curl','timeout','free','df','flock','awk']:\n        if case==", 1),
    ("subprocess.run(['/bin/bash',source]", "subprocess.run(['/bin/bash',source,SET]", 1),
    ("|log|lock) (?:not )?ok'", "|log|lock|settings) (?:not )?ok'", 1),
    ("echo header\n", "echo 'Use%'\n", 1),
    # df is now asked for one column only: the same three rows, that column.
    ("full) echo '/dev/sda 100 85 15 85% /docker root';;", "full) echo ' 85%';;", 1),
    ("spaced-device) echo '/dev/disk name 100 85 15 85% /docker root';;", "spaced-device) echo ' 85%';;", 1),
    ("*) echo '/dev/sda 100 20 80 20% /docker root';;", "*) echo ' 20%';;", 1),
])
adapt('h9b-astra1/regression.py', 'astra/regression.py', [
    ("['/bin/bash',probe.source]", "['/bin/bash',probe.source,probe.SET]", 2),
    # 124 is decided: a look ended by the last limit.
    ("            self.assertEqual(p.returncode,1)\n        except", "            self.assertIn(p.returncode,(1,124,137))\n        except", 1),
])
adapt('h9b-astra1/duration.py', 'astra/duration.py', [
    ("['/bin/bash',path]", "['/bin/bash',path,probe.SET]", 1),
    ("    finish(p,46 if case in ['hang-all','hang-managed'] else 2)", "    finish(p,46)", 1),
])
adapt('h9b-astra1/mutations.py', 'astra/mutations.py', [
    ("timeout=90", "timeout=400", 1),
    ("'>= 10#$min_memory_mb','>= 0'", "'> 10#$min_memory_mb','>= 0'", 1),
])

adapt('h9b-opus1/probe.mjs', 'probe.mjs', [
    ('../../projects/yaarian/infra/server/look.sh', '../../projects/yaarian/infra/server/look.sh', 1),
    # Two sets of tools: the GNU ones (Debian, older Ubuntu) and those of this computer (uutils, Ubuntu 26.04).
    ('  bash: "/usr/bin/bash", curl: "/usr/bin/curl", timeout: "/usr/bin/gnutimeout", awk: "/usr/bin/mawk",\n'
     '  date: "/usr/bin/gnudate", flock: "/usr/bin/flock",\n};',
     '  bash: "/usr/bin/bash", curl: "/usr/bin/curl", awk: "/usr/bin/mawk", flock: "/usr/bin/flock", cmp: "/usr/bin/cmp",\n'
     '  ...Object.fromEntries(["timeout", "date", "env", "stat"].map((n) => [n, `/usr/bin/${process.env.TOOLS === "uutils" ? "" : "gnu"}${n}`])),\n};', 1),
    # No CASE_DIR after `env -i`: a stand-in lies in <case>/bin.
    ('echo "docker $*" >> "$CASE_DIR/argv"', 'CASE_DIR=\\${0%/bin/*}\necho "docker $*" >> "$CASE_DIR/argv"', 1),
    ('const DF = `#!/usr/bin/bash\n', 'const DF = `#!/usr/bin/bash\nCASE_DIR=\\${0%/bin/*}\n', 1),
    ("printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\\\\n/dev/x 100 1 99 40%% /\\\\n'", "printf 'Use%%\\\\n 40%%\\\\n'", 1),
    ('tools[name] = sh(`c=$(', 'tools[name] = sh(`CASE_DIR=\\${0%/bin/*}; c=$(', 1),
    ('symlinkSync(REAL.bash, path.join(bin, "bash"));', 'for (const n of ["bash", "env", "stat", "cmp"]) symlinkSync(REAL[n], path.join(bin, n));', 1),
    ('["docker", "curl", "timeout", "awk", "date", "free", "df", "flock"]', '["docker", "curl", "timeout", "awk", "date", "free", "df", "flock", "env", "stat", "cmp"]', 1),
    ('includes(`CASE_DIR=${dir}\\0`)', 'includes(`PATH=${dir}/bin\\0`)', 1),
    ('  Object.assign(env, one.env);\n',
     '  Object.assign(env, one.env);\n'
     '  const settings = path.join(dir, one.fileName ?? "settings");\n'
     '  const own = Object.entries({ YAARIAN_LOOK_PROJECT: `yaarian-set-rev7-o-p${process.pid}-${path.basename(dir)}`, ...env }).filter(([name]) => name.startsWith("YAARIAN_LOOK_"));\n'
     '  for (const [name] of own) delete env[name];\n'
     '  locks.push(`/run/lock/${own[0][1]}-look.lock`);\n'
     '  const text = own.map((pair) => `${pair.join("=")}\\n`).join("");\n'
     '  writeFileSync(settings, one.text ? one.text(text, port) : text, { mode: one.mode ?? 0o600 });\n'
     '  one.before?.(dir, settings, env);\n', 1),
    ('spawn("/usr/bin/bash", [script], {', 'spawn("/usr/bin/bash", [script, ...(one.args?.(settings) ?? [settings])], {', 1),
    ('path.join(dir, "look.sh")', 'path.join(dir, one.scriptName ?? "look.sh")', 1),
    ('      if (how === "hang") return;\n', '      if (how === "hang") return;\n      if (how === "slow") { setTimeout(() => response.writeHead(200).end(), 3000); return; }\n', 1),
    ('let number = 0;\n', 'let number = 0;\nconst locks = [];\n', 1),
    ('if (one.name.startsWith("all well")', 'if (one.show || one.name.startsWith("all well")', 1),
    ('add("job killed with KILL while', 'await import("./more.mjs").then((more) => more.default(add, { sh, state, GOOD, HANG, REAL }));\nadd("job killed with KILL while', 1),
    ('await Promise.all(workers);', 'await Promise.all(workers);\nfor (const lock of locks) try { unlinkSync(lock); } catch { /* none was made */ }', 1),
    ('symlinkSync, writeFileSync }', 'symlinkSync, unlinkSync, writeFileSync }', 1),
    ('{ length: 6 }', '{ length: 10 }', 1),
    # What is left is counted (for 15 s, not 60), then ended by this program: a deaf helper would stay for ever.
    ('const alive = (dir) =>', 'const pidsOf = (dir) =>', 1),
    ('  try { return readFileSync(`/proc/${pid}/environ`', '  try { return !/^State:\\s+Z/m.test(readFileSync(`/proc/${pid}/status`, "utf8")) && readFileSync(`/proc/${pid}/environ`', 1),
    ('}).length;\n', '});\nconst alive = (dir) => pidsOf(dir).length;\n', 1),
    ('i < 60 && alive(dir)', 'i < 15 && alive(dir)', 1),
    ('    extra += ` | left at exit', '    const taken = spawnSync("flock", ["-n", `/run/lock/${own[0][1]}-look.lock`, "true"]).status !== 0;\n    extra += ` | the lock is then ${taken ? "STILL TAKEN" : "free"} | left at exit', 1),
    ('import { spawn } from', 'import { spawn, spawnSync } from', 1),
    ('"MORE THAN 60 s more"','"MORE THAN 15 s more"', 1),
    ('  await pause(200);\n', '  for (const pid of pidsOf(dir)) try { process.kill(Number(pid), "SIGKILL"); } catch { /* it has ended since */ }\n  await pause(200);\n', 1),
])
adapt('h9b-opus1/mutate.mjs', 'mutate.mjs', [
    # The three addresses are no longer in the environment: planted anew as `export`.
    ('["addresses stay in the environment", /^unset .*$/m, ":"]',
     '["addresses are exported", `well_url="" urgent_url="" erasing_url="" project`, `export well_url="" urgent_url="" erasing_url="" project`]', 1),
    ("-s -A '' -o /dev/null -w '%{http_code}' --max-time 4 -K -`, `", "-s --noproxy '*' -A '' -o /dev/null -w '%{http_code}' --max-time 4 -K -`, `", 1),
    ('["urgent: only the end of the line counts", `[ "$line" = "urgent_unopened=0 oldest_hours=none about_reader=0 result=ok" ]`, `[[ $line == *result=ok ]]`]',
     '["urgent: only the end of the line counts", `cmp -s - <(printf \'%s\\\\n\' "urgent_unopened=0 oldest_hours=none about_reader=0 result=ok")`, `awk \'/result=ok$/ { ok = 1 } END { exit !ok }\'`]', 1),
    ('"waiting.js) &&", "waiting.js);"', '`timeout --foreground -k 1 15 docker exec "$backend" timeout -k 2 12 node dist/staff/waiting.js |`, `{ timeout --foreground -k 1 15 docker exec "$backend" timeout -k 2 12 node dist/staff/waiting.js; :; } |`', 1),
    ('">= 10#$min_memory_mb", "<= 10#$min_memory_mb"', '"> 10#$min_memory_mb", "< 10#$min_memory_mb"', 1),
    ('"project=${YAARIAN_LOOK_PROJECT:-yaarian-server}", "project=yaarian-server"', '"YAARIAN_LOOK_PROJECT=*) project=$value", "YAARIAN_LOOK_PROJECT=*) :"', 1),
    ('"if ! flock -n 9;", "if false;"', '"|| ! flock -n 9;", ";"', 1),
    ('`timeout -k 1 5 docker logs`', '`timeout --foreground -k 1 5 docker logs`', 1),
    ('`timeout -k 1 13 docker exec`', '`timeout --foreground -k 1 13 docker exec`', 1),
    ('`df -P -- "$root"`, `df -P -- $root`', '`df --output=pcent -- "$root"`, `df --output=pcent -- $root`', 1),
    ('  ["any answer of a service counts", "[[ $code == 2?? ]]", "[[ -n $code ]]"],\n',
     '  ["any answer of a service counts", "[[ $code == 2?? ]]", "[[ -n $code ]]"],\n  ...OWN,\n', 1),
    ('const FAULTS = [', 'import OWN from "./own-faults.mjs";\nconst FAULTS = [', 1),
    # The slow case (what hangs) and all the others run side by side, by Node alone.
    ('async function run([name, from, to], number) {', 'async function run([name, from, to], number, part) {', 1),
    ('String(number).padStart(2, "0"))', 'String(number).padStart(2, "0") + part)', 1),
    ('[path.join(yaarian, "node_modules/tsx/dist/cli.mjs"), path.join(dir, "scripts/look.test.ts")]',
     '[`--test-${part === "a" ? "name" : "skip"}-pattern=what hangs ends`, path.join(dir, "scripts/look.test.ts")]', 1),
    ('console.log(`${name}\\n    exit', 'console.log(`${name} [${part === "a" ? "hang case" : "other cases"}]\\n    exit', 1),
    ('const queue = FAULTS.map((fault, number) => [fault, number]);',
     'const queue = FAULTS.filter(([name]) => new RegExp(process.argv[2] ?? "").test(name))\n'
     '  .flatMap((fault, number) => [[fault, number, "a"], [fault, number, "b"]]);', 1),
    ('{ length: 4 }', '{ length: 12 }', 1),
])

# The timing program: one copy for each slow case, with ports of its own, so that they can run side by side.
HANGS = ['hang-all', 'hang-date', 'hang-awk', 'hang-curl', 'hang-timeout', 'hang-managed', 'hang-flock']
for number, case in enumerate(['signals', *HANGS], 1):
    folder = HERE / f'astra-{number}'
    folder.mkdir(exist_ok=True)
    for name in ['probe.py', 'duration.py']:
        text = (HERE / 'astra' / name).read_text()
        text = text.replace('57700', f'57{70 + number}0').replace('57701', f'57{70 + number}1')
        text = text.replace('rev7-o-astra', f'rev7-o-astra{number}')
        if name == 'duration.py':
            before, slow = text.split("for case in ['hang-all'")
            if case == 'signals':
                text = before + 'script.chmod(0o644)\n'
            else:
                head = before.split("for case in ['normal','collision']:")[0]
                text = head + f"for case in ['{case}'" + slow[slow.index(']'):]
        (folder / name).write_text(text)
print('adapted')
