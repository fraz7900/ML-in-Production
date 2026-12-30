#!/bin/bash
set -eu
cd projects/yaarian/services/backend
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t053oca_test
flock -w 7000 /tmp/yaarian-tests-b.lock node --input-type=module -e '
import { Client } from "pg";
const client = new Client({connectionString:"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres"});
await client.connect();
try {
  await client.query("DROP DATABASE IF EXISTS yaarian_t053oca_test");
  const result = await client.query("SELECT 1 FROM pg_database WHERE datname=$1", ["yaarian_t053oca_test"]);
  if (result.rowCount) throw Error("database still present");
  console.log("Verified yaarian_t053oca_test absent");
} finally { await client.end(); }
' > ../../../../data/t053-oc-a/drop.log
cat ../../../../data/t053-oc-a/drop.log
