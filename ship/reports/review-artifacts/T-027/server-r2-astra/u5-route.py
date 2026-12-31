"""Run the unchanged assertions with one common wrong reply to a valid request."""
from pathlib import Path
from subprocess import check_output
folder=Path("projects/yaarian/services/backend/src")
scratch=Path(__file__).resolve().parent/folder
routes=(scratch/"consent/routes.ts").read_text()
old="  app.get(path, async request => {\n    const me = await viewer(pool, request);\n    const id = param(request, \"id\", FriendshipId);"
assert routes.count(old)==1
new=old+"""
    if (!v2 && (await pool.query("SELECT 1 FROM friendships WHERE id=$1 AND removed_at IS NOT NULL",[id])).rowCount){
      process.stdout.write("forced v1 GET of removed friendship to return 200 instead of 404\\n");
      return projectConsentState(id,false,false,false);
    }"""
(scratch/"consent/false-state.ts").write_text(routes.replace(old,new))
mock='import {vi} from "vitest";\nvi.mock("../consent/routes.js",()=>import("../consent/false-state.js"));\n'
for head,name in [("49bd974f5","prior"),("3b2861dbb","current")]:
    text=check_output(["git","show",f"{head}:{folder}/safety/unfriend-privacy.test.ts"],text=True)
    (scratch/f"safety/{name}-valid.test.ts").write_text(mock+text)

