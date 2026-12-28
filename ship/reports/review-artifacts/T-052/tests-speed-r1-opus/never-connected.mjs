// build.test.ts: when the build in beforeAll fails, `admin` was never connected and afterAll still asks it.
import { Client } from "pg";
const admin = new Client({ connectionString: "postgresql://x:x@127.0.0.1:1/x", connectionTimeoutMillis: 2500 });
const wait = new Promise((resolve) => { setTimeout(() => resolve("still waiting after 10 s"), 10_000); });
console.log(await Promise.race([wait, admin.query("SET statement_timeout = '14min'").then(() => "answered", (e) => `failed: ${e.message}`)]));
