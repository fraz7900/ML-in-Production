// Reviewer: a pool with an error listener, as in app.ts; its connection is ended by the server while a statement runs.
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, application_name: "s3b_opus_lost" });
pool.on("error", () => console.log("pool error listener called"));
const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
await admin.connect();
const client = await pool.connect();
const running = client.query("SELECT pg_sleep(5)").catch((error) => console.log("statement rejected:", error.code ?? error.message));
setTimeout(() => void admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 's3b_opus_lost'"), 200);
await running;
await new Promise((r) => setTimeout(r, 300));
console.log("process still alive");
client.release(true);
await admin.end();
await pool.end();
