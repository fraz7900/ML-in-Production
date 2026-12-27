import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, ExistingAccountValue, RegisterRequest } from "./auth.js";
import { newOpaqueId } from "./common.js";

describe("closing the old account at a registration (T-048)", () => {
  it("names the two headers as the design fixes them", () => {
    expect(EXISTING_ACCOUNT_HEADER).toBe("Existing-Account");
    expect(CLOSE_ACCOUNT_HEADER).toBe("Close-Account");
  });

  it("accepts every value that a server can make: an HMAC-SHA256 in base64url", () => {
    for (let n = 0; n < 500; n += 1) {
      const value = createHmac("sha256", "secret").update(String(n)).digest("base64url");
      expect(ExistingAccountValue.safeParse(value).success).toBe(true);
    }
  });

  it("refuses any other form, also an account id or a session token as the server makes them", () => {
    const value = "A".repeat(43);
    const wrong = ["", value.slice(1), `${value}A`, `${value}=`, ` ${value}`, `${value}\n`, "+".repeat(43), "/".repeat(43),
      newOpaqueId("acct"), `yr1_${value}`];
    for (const candidate of wrong) expect(ExistingAccountValue.safeParse(candidate).success).toBe(false);
  });

  it("does not change the registration itself: the value is a header, never a field", () => {
    expect(Object.keys(RegisterRequest.shape).sort())
      .toEqual(["acceptedTermsVersion", "clientVersion", "declaredAdult", "handle", "installId"]);
  });
});
