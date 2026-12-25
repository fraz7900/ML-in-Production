// T-053 K2b, for tests only: one suspension decided by a second process, as the staff command will.
import { createAppPool } from "../app.js";
import { Delivery } from "../delivery.js";
import { suspend } from "./decide.js";

const [accountId] = process.argv.slice(2);
const pool = createAppPool(process.env.DECIDE_DATABASE_URL!, 1);
try {
  const decision = await suspend({ pool, delivery: new Delivery(undefined) }, "s1", accountId!,
    { reason: "rules", until: "until_lifted" });
  process.stdout.write(`${JSON.stringify({ ...decision, at: Date.now() })}\n`);
} finally {
  await pool.end();
}
