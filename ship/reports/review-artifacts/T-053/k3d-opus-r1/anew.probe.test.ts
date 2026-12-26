// Reported, deletes the account, registers again from the same phone: what the report says of the person.
import { randomUUID } from "node:crypto";

import { RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it } from "vitest";

import { kit, say, type Kit } from "./kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });

it("'The person no longer has an account' beside a new account of the same phone", async () => {
  const installId = randomUUID();
  const register = async (handle: string) => {
    const reply = await k.app.inject({ method: "POST", url: "/v1/accounts",
      payload: { installId, handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    expect(reply.statusCode).toBeLessThan(300);
    return RegisterResponse.parse(reply.json());
  };
  const [a, b] = [await k.people.person(), await register("first_name")];
  await k.report(a, b);
  await k.remove(b);
  const again = await register("second_name");
  const printed = (await k.stand(["1", "1", "b", "b", "q"])).join("\n");
  say("ANEW", { status: (await k.row(again.accountId)).status, printed });
  expect(printed).not.toContain("The person no longer has an account.");
});
