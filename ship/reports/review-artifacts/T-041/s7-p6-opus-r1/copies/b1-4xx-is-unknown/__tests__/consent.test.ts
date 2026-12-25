import { CallConsentState } from "@yaarian/shared";

import { MUTUAL_TEXT, WARMUP_LOCKED_TEXT, consentToggleView, optimisticConsent } from "../src/viewmodel/consent";
import { FRIENDSHIP } from "../test-support/fixtures";

const state = (mine: boolean, mutual: boolean, warmedUp: boolean): CallConsentState => ({
  friendshipId: FRIENDSHIP,
  mine,
  mutual,
  warmedUp,
});

describe("call consent toggle view", () => {
  it("is disabled until warmed up, with the warm-up text", () => {
    const view = consentToggleView(state(false, false, false));
    expect(view.enabled).toBe(false);
    expect(view.checked).toBe(false);
    expect(view.note).toBe("calls unlock after you've chatted a bit");
    expect(view.note).toBe(WARMUP_LOCKED_TEXT);
    expect(view.canCall).toBe(false);
  });

  it("is locked while the state has not loaded", () => {
    expect(consentToggleView(null).enabled).toBe(false);
  });

  it("is enabled once warmed up and shows only my own toggle", () => {
    expect(consentToggleView(state(false, false, true))).toEqual({
      enabled: true,
      checked: false,
      note: null,
      canCall: false,
    });
    expect(consentToggleView(state(true, false, true)).checked).toBe(true);
  });

  it("says 'you can both call' only when mutual", () => {
    const view = consentToggleView(state(true, true, true));
    expect(view.note).toBe(MUTUAL_TEXT);
    expect(view.canCall).toBe(true);
  });

  it("never reveals the friend's toggle: mine-on and not mutual shows no hint", () => {
    const view = consentToggleView(state(true, false, true));
    expect(view.note).toBeNull();
    expect(view.canCall).toBe(false);
    expect(JSON.stringify(view).toLowerCase()).not.toMatch(/friend|waiting|their/);
  });

  it("turning my toggle off clears mutual optimistically and leaves locked state alone", () => {
    expect(optimisticConsent(state(true, true, true), false)).toEqual(state(false, false, true));
    const locked = state(false, false, false);
    expect(optimisticConsent(locked, true)).toBe(locked);
  });
});
