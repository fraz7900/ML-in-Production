// F-T-051-670: how many of 100,000 fixture handles DisplayHandle refuses, made the old way and the new way.
// Run from projects/yaarian/packages/shared's built output, so the rule is the real one.
import { DisplayHandle, newOpaqueId } from "../../projects/yaarian/packages/shared/dist/index.js";

const MANY = 100_000;
const ways = {
  old: (made, id) => `h${made}_${id.slice(-6)}`,
  new: (made, id) => `h${made}_${id.slice(-6).replace(/[^A-Za-z]/g, "x")}`,
};
for (const made of [5, 25, 120]) {
  const ids = Array.from({ length: MANY }, () => newOpaqueId("acct"));
  for (const [name, way] of Object.entries(ways)) {
    const refused = ids.filter((id) => !DisplayHandle.safeParse(way(made, id)).success).length;
    console.log(`counter ${made} ${name}: ${refused} refused of ${MANY} (${(100 * refused / MANY).toFixed(2)} %)`);
  }
}
