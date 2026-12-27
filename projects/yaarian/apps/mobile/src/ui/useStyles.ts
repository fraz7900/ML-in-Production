import { StyleSheet, useColorScheme, type ImageStyle, type TextStyle, type ViewStyle } from "react-native";

import { colours, type, type Colours } from "./theme";

type Named<T> = { [name in keyof T]: ViewStyle | TextStyle | ImageStyle };

/** Styles for light and for dark, made once; the hook gives those of the phone's setting, also while the app is open. */
export function themed<T extends Named<T>>(make: (c: Colours) => T & Named<unknown>): () => T {
  const light = StyleSheet.create(make(colours.light)) as T;
  const dark = StyleSheet.create(make(colours.dark)) as T;
  return function useThemed() {
    return useColorScheme() === "dark" ? dark : light;
  };
}

/** For what takes a colour that is not a style, such as a placeholder. */
export function useColours(): Colours {
  return useColorScheme() === "dark" ? colours.dark : colours.light;
}

/** The words of the app. A `Text` without a colour is black, in the dark too: every one takes one of these. */
export const useText = themed((c) => ({
  body: { color: c.text, fontSize: type.body },
  strong: { color: c.text, fontSize: type.body, fontWeight: "600" },
  small: { color: c.greyText, fontSize: type.small },
  heading: { color: c.text, fontSize: type.heading, fontWeight: "700" },
  title: { color: c.text, fontSize: type.title, fontWeight: "700" },
}));
