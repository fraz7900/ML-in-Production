// Guards the pnpm migration (T-022): the isolated node_modules layout must still resolve React Native and Expo
// from the jest-expo preset, and the workspace link to @yaarian/shared must resolve.
import { createElement } from "react";
import { View } from "react-native";
import { registerRootComponent } from "expo";

import { ServerEvent } from "@yaarian/shared";

describe("pnpm layout smoke test", () => {
  it("resolves react-native and builds an element", () => {
    const element = createElement(View, { testID: "layout-smoke" });
    expect(element.type).toBe(View);
  });

  it("resolves expo", () => {
    expect(typeof registerRootComponent).toBe("function");
  });

  it("resolves the @yaarian/shared workspace package", () => {
    expect(typeof ServerEvent.safeParse).toBe("function");
  });
});
