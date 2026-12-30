# No connection is made. Use the real staging sample and the built config reader.
set -eu
command -v createuser || echo "createuser missing"
command -v createdb || echo "createdb missing"
node -p "require('./projects/yaarian/package.json').engines.node"
env -i PATH="$PATH" INVITATION_REQUIRED=false ERASING=off node --env-file=data/dress2/chats.env --input-type=module -e '
import {readConfig} from "./projects/yaarian/services/backend/dist/config.js"
import {strict as assert} from "node:assert"
const c=readConfig()
console.log("Sample expects staging true chats. Effective:",c.DEPLOY_ENV,c.INVITATION_REQUIRED,c.ERASING)
assert.equal(c.INVITATION_REQUIRED,true)
assert.equal(c.ERASING,"chats")
'
