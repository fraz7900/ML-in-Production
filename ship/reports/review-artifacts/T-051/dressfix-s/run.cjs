const { spawnSync } = require("node:child_process");
const { writeFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { createRequire } = require("node:module");
const cwd = resolve("projects/yaarian/services/backend");
const local = createRequire(resolve(cwd,"package.json"));
const { Client } = local("pg");
local("tsx/cjs");
const config = local("./src/config.ts").readConfig({DEPLOY_ENV:"test"});
const url = new URL(config.DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw Error("loopback only");
url.pathname = "/postgres";
const admin = new Client({connectionString:url.href, connectionTimeoutMillis:3000});
async function run(){
  await admin.connect();
  await admin.query("CREATE DATABASE yaarian_dressfixs_test");
  try {
    for (const mode of ["baseline","late","terminal"]) {
      const args = ["run","--no-fsModuleCache","--maxWorkers=1","src/voice-question-off.test.ts"];
      if(mode !== "baseline") args.push("--config",resolve(__dirname,"review.mjs"));
      if(mode === "terminal") args.push("-t","README 78");
      const output = spawnSync(resolve(cwd,"../../node_modules/.bin/vitest"),args,{cwd,encoding:"utf8",env:{
        ...process.env, DEPLOY_ENV:"test", DATABASE_URL:config.DATABASE_URL, REDIS_URL:config.REDIS_URL,
        YAARIAN_TEST_DATABASE:"yaarian_dressfixs_test", YAARIAN_DB_TESTS:"1", CASE:mode, NO_COLOR:"1"
      }});
      if(output.error) throw output.error;
      const log=output.stdout+output.stderr;
      writeFileSync(resolve(__dirname,mode+".log"),log);
      console.log(mode,output.status,log);
      if(mode==="baseline" && output.status!==0) throw Error("baseline failed");
    }
  } finally {
    await admin.query("DROP DATABASE yaarian_dressfixs_test");
    console.log("Dropped yaarian_dressfixs_test");
  }
}
run().finally(()=>admin.end()).catch(e=>{console.error(e);process.exitCode=1});
