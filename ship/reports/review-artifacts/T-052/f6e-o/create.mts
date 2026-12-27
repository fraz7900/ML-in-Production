import { admin, name } from "./base.mts";
if (name !== "yaarian_f6eo_test") throw Error();
const pool = admin();
try {
  await pool.query("CREATE DATABASE yaarian_f6eo_test");
  console.log("created");
} finally { await pool.end(); }
