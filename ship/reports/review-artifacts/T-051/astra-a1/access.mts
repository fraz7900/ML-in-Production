// From projects/yaarian run timeout 15 node --import tsx ../../data/astra-a1/access.mts
import {readInvitationCode} from "../../projects/yaarian/packages/shared/src/access.ts";
import {refuseOldApps} from "../../projects/yaarian/services/backend/src/client-version.ts";
import assert from "node:assert/strict";
const code = "7K3MQ9ZT0V1XB4HD";
for (const c of ["\u200f","\u061c","\ufe0f"]) {
  console.log(c.codePointAt(0)?.toString(16),readInvitationCode(c + code) === code);
}
const check = refuseOldApps("2.0.0");
for (const [method,url] of [["POST","/v1/accounts"],["GET","/v1/catalog"],["POST","/v1/talk-requests/:id/actions"],["POST","/v1/friend-requests/:id/actions"],["DELETE","/v1/account"]]) {
  let answer = "allowed";
  try { await check({routeOptions:{url}, method, headers:{"client-version":"1.0.0"},body:{action:"accept"}} as any); }
  catch (e:any) { answer = e.code; }
  console.log(method,url,answer);
}
assert.equal(readInvitationCode("\u061c"+code),code,"Arabic Letter Mark should not affect an invitation");
