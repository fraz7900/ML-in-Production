import { RegisterScreen } from "../src/screens/RegisterScreen";
import { mount } from "../test-support/render";

// eslint-disable-next-line @typescript-eslint/no-require-imports -- a jest.mock factory must require lazily
jest.mock("react-native", () => require("../test-support/native").native);

// This file kept its original (debug) name because agents may not delete files; it now holds the
// rendered 18+ gate test for the register screen.
const ADULT = "I confirm that I am 18 or older";
const TERMS = "I accept the terms of service";

describe("register screen gate (rendered)", () => {
  it("keeps Continue disabled until a valid handle, the 18+ declaration and the terms are all given", async () => {
    const onSubmit = jest.fn();
    const view = await mount(<RegisterScreen busy={false} error={null} onSubmit={onSubmit} />);
    const continueButton = () => [...view.el.querySelectorAll("button")].find((b) => b.textContent === "Continue")!;

    expect(continueButton().disabled).toBe(true);
    await view.type("Choose a handle", "chai_lover");
    expect(continueButton().disabled).toBe(true);
    await view.toggle(ADULT);
    expect(continueButton().disabled).toBe(true);
    await view.toggle(TERMS);
    expect(continueButton().disabled).toBe(false);

    await view.click("Continue");
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ handle: "chai_lover", declaredAdult: true, acceptedTerms: true });
    await view.unmount();
  });

  it("blocks again when the 18+ declaration is withdrawn", async () => {
    const view = await mount(<RegisterScreen busy={false} error={null} onSubmit={jest.fn()} />);
    await view.type("Choose a handle", "chai_lover");
    await view.toggle(ADULT);
    await view.toggle(TERMS);
    await view.toggle(ADULT);
    expect([...view.el.querySelectorAll("button")].find((b) => b.textContent === "Continue")!.disabled).toBe(true);
    await view.unmount();
  });
});
