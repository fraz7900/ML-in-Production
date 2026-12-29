// From services/backend. Each invocation must refuse before opening connections.
import {spawnSync} from "node:child_process";
import assert from "node:assert/strict";
const settings = {
  PATH: process.env.PATH, DEPLOY_ENV: "production", PORT: "0",
  DATABASE_URL: "postgresql://127.0.0.1:5433/yaarian_t052ja_test", REDIS_URL: "redis://127.0.0.1:1",
  LIVEKIT_URL: "wss://voice.example.com", LIVEKIT_API_KEY: "test", LIVEKIT_API_SECRET: "a".repeat(32),
  DISCOVERY_CURSOR_SECRET: "b".repeat(32), LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive",
  CONSENT_ERA: "1", INVITATION_REQUIRED: "true", FRIEND_CALLS_ENABLED: "false", FILES: "on"
};
const limits = {FILES_MAX_TOTAL_MB:"10", FILES_MAX_EVIDENCE_MB:"5"};
function refused(extra, word) {
  const {status,stdout,stderr} = spawnSync(process.execPath, ["--import","tsx","src/index.ts"],
    {env:{...settings,...extra}, encoding:"utf8",timeout:20000});
  console.log(extra, {status,stdout,stderr});
  assert.deepEqual({status,stdout,stderr},{status:1,stdout:"",stderr:word+"\n"});
}
refused({ERASING:"off"}, "files_limit_setting_required");
refused({ERASING:"off", ...limits}, "files_not_built");
refused({ERASING:"all"}, "files_limit_setting_required");
refused({ERASING:"all", FILES_MAX_TOTAL_MB:"10"}, "files_limit_setting_required");
refused({ERASING:"all", FILES_MAX_EVIDENCE_MB:"5"}, "files_limit_setting_required");
refused({ERASING:"all", ...limits, DB_MAX_CONNECTIONS:"38"}, "files_not_built");
refused({ERASING:"all", ...limits, DB_MAX_CONNECTIONS:"37"}, "startup_failed");
refused({ERASING:"all", FILES_MAX_TOTAL_MB:"0"}, "startup_failed");
refused({ERASING:"ALL", FILES:"off"}, "startup_failed");
refused({ERASING:"ALL"}, "startup_failed");
refused({}, "files_limit_setting_required");
refused({...limits}, "files_not_built");
refused({FILES:"off"}, "erasing_setting_required");
