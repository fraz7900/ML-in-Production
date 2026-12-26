// How often is the random handle of test-read-fixtures.ts refused by the contract? No database, no file written.
import { DisplayHandle, newOpaqueId } from "../../../projects/yaarian/packages/shared/dist/index.js";
import { containsObviousNameOrPlace } from "../../../projects/yaarian/services/backend/src/catalog.ts";
const N = 100_000;
for (const made of [3, 10, 100]) {
  let refused = 0, example = "";
  for (let i = 0; i < N; i++) {
    const handle = `h${made}_${newOpaqueId("acct").slice(-6)}`;
    if (!DisplayHandle.safeParse(handle).success || containsObviousNameOrPlace?.(handle)) { refused++; example = handle; }
  }
  console.log(`h${made}_…: refused ${(100 * refused / N).toFixed(2)} % (e.g. ${example})`);
}
