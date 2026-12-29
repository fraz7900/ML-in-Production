#!/bin/bash
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/projects/yaarian/services/backend || exit 2
flock -w 7000 /tmp/yaarian-tests-b.lock node --input-type=module -e '
import {Client} from "pg"
const c=new Client({connectionString:"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres"})
await c.connect()
try {
 await c.query("DROP DATABASE IF EXISTS yaarian_t052s7r5a_guard_test")
 await c.query("DROP DATABASE IF EXISTS yaarian_t052s7r5a_test")
 const left=await c.query("SELECT datname FROM pg_database WHERE datname IN ($1,$2)",["yaarian_t052s7r5a_test","yaarian_t052s7r5a_guard_test"])
 console.log("remaining",left.rows)
 if(left.rowCount)process.exitCode=1
}finally{await c.end()}
'
