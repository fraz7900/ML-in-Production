"""Add exact response controls and record the first real attempt, separately from the model counter."""
from pathlib import Path
from shutil import copyfile

root = Path(__file__).resolve().parent
app = Path("projects/yaarian")
copyfile(app/"tsconfig.base.json", root/app/"tsconfig.base.json")
safety = root/app/"services/backend/src/safety"
erase = safety/"erase"
model = (erase/"s7-model.test.ts").read_text()
world = (erase/"test-s7-world.ts").read_text()
privacy = (safety/"unfriend-privacy.test.ts").read_text()

for label, condition, answer in [
    ("read", 'method === "GET" && url === "/v1" + path + "/call-consent"',
     'projectConsentState(id,false,false,false)'),
    ("confirm", 'method === "POST" && url === "/v2" + path + "/call-consent/confirm"',
     'CallConsentConfirmed.parse({revision:1})'),
]:
    source = 'import {projectConsentState, CallConsentConfirmed} from "@yaarian/shared";\n' + privacy
    start = "      async () => w.app.inject({ method, url,"
    assert source.count(start) == 1
    source = source.replace(start, f"""      async () => {condition}
        ? {{statusCode: 200, body: JSON.stringify({answer})}}
        : w.app.inject({{ method, url,""")
    (safety/f"schema-{label}.test.ts").write_text(source)

for name in ["normal", "always-delete"]:
    helper = 'import { appendFileSync } from "node:fs";\n' + world
    if name == "always-delete":
        helper = helper.replace("if (removalFirst) acts.reverse();", "acts.reverse();")
    where = "      await what();"
    assert helper.count(where) == 1
    helper = helper.replace(where, """
      if (table !== "reports") {
        const rows = await eyes.query("SELECT removed_at FROM friendships WHERE id=$1", [f]);
        if (rows.rows[0]?.removed_at === null) {
          appendFileSync("../../../../trace-NAME.txt", name(me)+name(other)+" "+table+"\\n");
        }
      }
      await what();""".replace("NAME",name))
    (erase/f"trace-{name}.ts").write_text(helper)
    (erase/f"observe-{name}.test.ts").write_text(model.replace("./test-s7-world.js", f"./trace-{name}.js"))
