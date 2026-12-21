#!/bin/bash
# Run from services/backend with shared built. Only the isolated reset session cancels itself.
set -eu
DEPLOY_ENV=test CONSENT_ERA=1 node --import tsx --input-type=module <<'JS'
import { isolatedDatabase } from "./src/test-db.ts";
import { enforceEraBarrier } from "./src/consent/era.ts";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
const db=await isolatedDatabase();
try {
  await db.pool.query(`CREATE FUNCTION cancel_reset() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_cancel_backend(pg_backend_pid()); PERFORM pg_sleep(0.2); RETURN NULL; END $$`);
  await db.pool.query("CREATE TRIGGER cancel_reset BEFORE DELETE ON consents FOR EACH STATEMENT EXECUTE FUNCTION cancel_reset()");
  const err=await enforceEraBarrier(db.pool,2).catch(e=>e);
  const cause=err.cause??err;
  console.log(err.constructor.name,cause.code,cause.message);
  assert.equal(cause.code,"57014");
  const child=spawn(process.execPath,["--import","tsx","src/index.ts"],{
    env:{...process.env,DATABASE_URL:db.config.DATABASE_URL,REDIS_URL:db.config.REDIS_URL,PORT:"0",CONSENT_ERA:"2"},timeout:16000});
  let output="";
  child.stderr.on("data",b=>output+=b);
  const [code]=await once(child,"close");
  const era=(await db.pool.query("SELECT era::text FROM consent_era")).rows[0].era;
  console.log({code,output,era});
  assert.deepEqual({code,output,era},{code:1,output:"startup_failed\n",era:"1"});
} finally { await db.close(); }
JS
