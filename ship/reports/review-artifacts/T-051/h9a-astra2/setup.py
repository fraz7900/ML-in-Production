from pathlib import Path
from shutil import copytree, copy2
from subprocess import check_output
root = Path.cwd()
backend = Path("projects/yaarian/services/backend")
here = Path("data/h9a-astra2")
original = Path("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051/h9a-astra")
opus = Path("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051/h9a-opus")
old = check_output(["git", "show", "e024fd074995191d11d28ede23cf8bb7515c8a8f:projects/yaarian/services/backend/src/staff/waiting.ts"]).decode()
new = (backend/"src/staff/urgent.ts").read_text()
assert old[old.index("const LOOK_BUDGET_MS"):old.index("const couldNotLook")].strip() == new[new.index("const LOOK_BUDGET_MS"):].strip()
print("Identical function, constants and query")
copytree(backend/"src", here/"src")
copytree(backend/"migrations",here/"migrations")
for f in ["package.json","vitest.config.ts","tsconfig.json"]:
    copy2(backend/f,here/f)
(here/"node_modules").symlink_to(root/"projects/yaarian/node_modules")
copy2(original/"waiting-output.test.ts",here/"src/staff")
copy2(opus/"waiting-review.test.ts",here/"src/staff")
for f in ["probe.ts","compare.ts"]:
    code = (opus/f).read_text().replace("t-039-202-review-opus","t-042-195-review-astra").replace("length: 4","length: 2")
    code = code.replace("dist/staff/waiting.js`);","dist/staff/urgent.js`);")
    code = code.replace('const bare = execFileSync', 'try { const bare = execFileSync').replace('    console.log("own connections', '    } catch (err) { console.log("bare",err.status,err.stdout.toString()) }\n    console.log("own connections')
    code = "\n".join(line for line in code.splitlines() if not any(x in line for x in ['["unknown host"', '["wrong database"']))
    (here/f).write_text(code)
