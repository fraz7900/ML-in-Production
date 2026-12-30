from pathlib import Path
import shutil
s = Path("data/h9a-astra3")
b = Path("projects/yaarian/services/backend")
(s/"node_modules").symlink_to(Path("projects/yaarian/node_modules").resolve())
(s/"migrations").symlink_to((b/"migrations").resolve())
shutil.copytree(b/"src",s/"src",ignore=shutil.ignore_patterns("data","node_modules"))
for f in ["package.json","vitest.config.ts"]:
    shutil.copy(b/f,s/f)
(s/"tsconfig.json").write_text((b/"tsconfig.json").read_text().replace("../../tsconfig","../../projects/yaarian/tsconfig"))
opus = Path("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051/h9a-opus2")
source = (opus/"starts.ts").read_text().replace("t-039-202-review-opus","t-042-195-review-astra").replace("h9a-opus2","h9a-astra3")
hook = (b/"src/staff/waiting-process.test.ts").read_text().split("const NO_CHILD = ")[1].split("interface How")[0]
source = source[:source.index("// The proposed repair")] + "const NO_CHILD = "+hook+source[source.index("async function main"):]
source = source.replace('["--import", "tsx", "--import", OWN_STDERR, "src/staff/waiting.ts"]','[...NO_CHILD,"src/staff/waiting.ts"]').replace("tsx repaired","NO_CHILD").replace("[1, 2, 3, 4, 5]","[1,2].slice(0,times-results.length)").replace("20]","5]").replace("five at a time; the built command twenty times","at most two at a time; each five times")
(s/"starts.ts").write_text(source)
(s/"loader.mjs").write_text("export const NO_CHILD = "+hook)

