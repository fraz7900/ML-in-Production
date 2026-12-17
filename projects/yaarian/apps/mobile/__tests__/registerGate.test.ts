import { RegisterRequest } from "@yaarian/shared";

import { buildRegisterRequest, registerBlockers, toggleAdult, type RegisterForm } from "../src/viewmodel/register";
import { INSTALL_ID } from "../test-support/fixtures";

/** The 18+ gate as the register screen drives it: the user fills the form step by step. */
describe("register form flow", () => {
  const step = (form: RegisterForm, patch: Partial<RegisterForm>): RegisterForm => ({ ...form, ...patch });

  it("unlocks only after a valid handle, the 18+ declaration and the terms are all given", () => {
    let form: RegisterForm = { handle: "", declaredAdult: false, acceptedTerms: false };
    form = step(form, { handle: "chai_lover" });
    expect(registerBlockers(form)).toEqual(["adult", "terms"]);
    form = toggleAdult(form, true);
    expect(registerBlockers(form)).toEqual(["terms"]);
    form = step(form, { acceptedTerms: true });
    expect(registerBlockers(form)).toEqual([]);
  });

  it("locks again when the 18+ declaration is withdrawn, and no request can be built", () => {
    const ready: RegisterForm = { handle: "chai_lover", declaredAdult: true, acceptedTerms: true };
    const withdrawn = toggleAdult(ready, false);
    expect(registerBlockers(withdrawn)).toEqual(["adult"]);
    expect(buildRegisterRequest(withdrawn, INSTALL_ID)).toBeNull();
  });

  it("the built request carries a literal declaredAdult: true and passes the strict contract", () => {
    const request = buildRegisterRequest({ handle: "chai_lover", declaredAdult: true, acceptedTerms: true }, INSTALL_ID);
    expect(request).not.toBeNull();
    expect(request!.declaredAdult).toBe(true);
    expect(RegisterRequest.safeParse(request).success).toBe(true);
    expect(RegisterRequest.safeParse({ ...request, email: "a@b.c" }).success).toBe(false);
  });
});
