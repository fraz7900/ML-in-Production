// Run in apps/mobile/__tests__ with jest --runInBand s3-astra-89 on 365951a.
import { CallConsentConfirmError } from "@yaarian/shared";
import { ApiClient } from "../src/api/client";
import { FRIENDSHIP, TOKEN, jsonResponse } from "../test-support/fixtures";
test("1809 a PUT-only error is outside the confirm contract", async () => {
  const body = {error:"not_warmed_up"};
  expect(CallConsentConfirmError.safeParse(body).success).toBe(false);
  const client = new ApiClient({baseUrl:"",getToken:()=>TOKEN,
    fetchImpl:(async()=>jsonResponse(body,409)) as unknown as typeof fetch});
  await expect(client.confirmCallConsent(FRIENDSHIP,"cr1_"+"A".repeat(342)))
    .rejects.toMatchObject({code:"internal",status:409});
});
