import fs from "node:fs/promises";
import { createRequire, syncBuiltinESMExports } from "node:module";

const readFile = fs.readFile.bind(fs);
const fixed = "UPDATE accounts SET install_id = NULL WHERE install_id IS NOT NULL;\nANALYZE accounts;";
const fault = "ALTER TABLE accounts ALTER COLUMN install_id TYPE uuid USING NULL::uuid;";
fs.readFile = async (path, ...args) => {
  const result = await readFile(path, ...args);
  if (path instanceof URL && path.pathname.endsWith("/029_account_lines.sql") && typeof result === "string") {
    if (!result.includes(fixed)) throw new Error("Expected the MVCC-safe migration statement");
    console.error("Replaying the F-T-048-31 table rewrite");
    return result.replace(fixed, fault);
  }
  return result;
};
syncBuiltinESMExports();
const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Client } = require("pg");
const query = Client.prototype.query;
Client.prototype.query = function (...args) {
  const result = query.apply(this, args);
  if (!(result instanceof Promise) || args[0] !== "SELECT * FROM accounts WHERE id = ANY($1)") return result;
  return result.then((reply) => {
    if (!reply.rowCount) console.error("The old-server account read returned zero rows");
    return reply;
  });
};
