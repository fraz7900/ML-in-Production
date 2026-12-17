import { RegisterRequest } from "@yaarian/shared";

import { APP_VERSION } from "../src/config";
import {
  EMPTY_REGISTER_FORM,
  HANDLE_ADVICE,
  buildRegisterRequest,
  registerBlockers,
  toggleAdult,
} from "../src/viewmodel/register";
import { INSTALL_ID } from "../test-support/fixtures";
import appJson from "../app.json";

const filled = { handle: "chai_lover", declaredAdult: true, acceptedTerms: true };

describe("register 18+ gate", () => {
  it("cannot continue without the 18+ declaration", () => {
    const form = { ...filled, declaredAdult: false };
    expect(registerBlockers(form)).toEqual(["adult"]);
    expect(buildRegisterRequest(form, INSTALL_ID)).toBeNull();
  });

  it("cannot continue without accepting the terms", () => {
    expect(buildRegisterRequest({ ...filled, acceptedTerms: false }, INSTALL_ID)).toBeNull();
  });

  it("starts blocked on every requirement", () => {
    expect(registerBlockers(EMPTY_REGISTER_FORM)).toEqual(["handle", "adult", "terms"]);
  });

  it("rejects handles that look like an email or phone number", () => {
    expect(registerBlockers({ ...filled, handle: "me@mail.com" })).toContain("handle");
    expect(registerBlockers({ ...filled, handle: "ab_0123456789" })).toContain("handle"); // pragma: allowlist secret
  });

  it("builds a request that passes the shared schema once the declaration is ticked", () => {
    const form = toggleAdult({ ...filled, declaredAdult: false }, true);
    const request = buildRegisterRequest(form, INSTALL_ID);
    expect(request).not.toBeNull();
    expect(RegisterRequest.safeParse(request).success).toBe(true);
    expect(request?.declaredAdult).toBe(true);
  });

  it("advises against real names", () => {
    expect(HANDLE_ADVICE).toMatch(/don't use your real name/i);
  });

  it("keeps APP_VERSION in step with app.json", () => {
    expect(APP_VERSION).toBe(appJson.expo.version);
  });
});
