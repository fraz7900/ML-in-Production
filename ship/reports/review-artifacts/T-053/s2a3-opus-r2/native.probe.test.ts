// Review only, S2a3: which properties React Native's own Text (not the preset's stand-in) hands to the native view.
import * as React from "react";
import { Platform } from "react-native";

import { mount } from "./mount";

const Real = (jest.requireActual("react-native/Libraries/Text/Text") as { default: React.ComponentType<object> }).default;

function drawn(os: "ios" | "android", props: object, words: string) {
  const select = jest.spyOn(Platform, "select").mockImplementation(((of: Record<string, unknown>) => (os in of ? of[os] : of.default)) as never);
  const t = mount(React.createElement(Real, { ...props, accessibilityLiveRegion: "polite" } as object, words));
  const host = t.hosts().find((h) => h.type !== "root" && h.type !== "#text")!;
  select.mockRestore();
  return { type: host.type, accessible: host.props.accessible, live: host.props.accessibilityLiveRegion };
}

it.each(["android", "ios"] as const)("%s: what the native text gets, empty and with words", (os) => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  const shown = {
    emptyBefore: drawn(os, {}, ""),
    emptyNow: drawn(os, { accessible: false }, ""),
    words: drawn(os, {}, "words"),
  };
  console.log(os, JSON.stringify(shown));
  if (os === "android") expect([shown.emptyNow, shown.words]).toEqual([shown.emptyBefore, shown.emptyBefore]);
  else expect([shown.emptyNow.accessible, shown.words.accessible]).toEqual([false, true]);
});
