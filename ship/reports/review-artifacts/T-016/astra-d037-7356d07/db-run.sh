set -eu
# Run from projects/yaarian in the scratch archive.
export YAARIAN_DB_TESTS=1
unset DATABASE_URL LIVEKIT_URL REDIS_URL
db=yaarian_d037_astra_$(node -p "require('crypto').randomBytes(8).toString('hex')")
admin() {
  node --input-type=module - "$1" "$db" <<'JS'
import pg from 'pg';
import fs from 'node:fs';
const [op,name]=process.argv.slice(2);
if (!['CREATE','DROP'].includes(op)||!/^yaarian_d037_astra_[a-f0-9]{16}$/.test(name)) throw Error();
const url=new URL(fs.readFileSync('services/backend/src/config.ts','utf8').match(/postgresql:[^"]+/)[0]);
url.pathname='/postgres';
if(url.hostname!=='127.0.0.1') throw Error();
const client=new pg.Client({connectionString:url.href});
await client.connect();
try {await client.query(op+' DATABASE '+name);console.log(op,name)} finally {await client.end()}
JS
}
admin CREATE
trap 'admin DROP' EXIT
sed -i -E "s/^const TEST_DATABASE = .*/const TEST_DATABASE = \"$db\";/" services/backend/src/test-db.ts
"$@"
