// T-054: the walk through the app (walk.test.ts, unchanged) with the phone set to light or to dark, looking at every
// screen it passes: words in a colour of that theme, grounds from it, and nothing to tap lower than a finger needs.
import { StyleSheet, Text, TextInput, useColorScheme } from "react-native";

import { colours, TOUCH_HEIGHT } from "../src/ui/theme";
import { picture, writeBook } from "./lookBook";
import type { Drawn } from "./realApp/mount";

interface Look {
  color?: unknown;
  backgroundColor?: unknown;
  minHeight?: number;
}

/** A `Pressable` as drawn: it is a memo, so its type is not the export, and it is known by what it takes. */
const tappable = ({ props }: Drawn): boolean => typeof props.onPress === "function" && typeof props.accessibilityRole === "string";

/** What is wrong with what is drawn now, each thing in one line. */
export function faults(drawn: readonly Drawn[], scheme: "light" | "dark"): string[] {
  const allowed: unknown[] = [...Object.values(colours[scheme]), "transparent", undefined];
  return drawn.flatMap((one) => {
    const { type, props, words } = one;
    const style = (StyleSheet.flatten(props.style as never) ?? {}) as Look;
    const found: string[] = [];
    if ((type === Text || type === TextInput) && (style.color === undefined || !allowed.includes(style.color))) found.push(`colour ${String(style.color)} of "${words}"`);
    if (!allowed.includes(style.backgroundColor)) found.push(`ground ${String(style.backgroundColor)} of "${words}"`);
    if (tappable(one) && (style.minHeight ?? 0) < TOUCH_HEIGHT) found.push(`too low: "${words}"`);
    return found;
  });
}

/** Set the phone to `scheme` and look after each step. The walk itself is required by the caller, after this. */
export function watchWalk(scheme: "light" | "dark"): { seen: Set<string>; looked: () => number } {
  // `looked`: how many words and how many things to tap were judged, whichever is fewer.
  const seen = new Set<string>();
  // Both kinds that are checked must have been met, or the checks say nothing.
  let words = 0;
  let taps = 0;
  const pictures = new Set<string>();
  if (process.env.LOOK_BOOK) afterAll(() => writeBook(scheme, pictures));
  jest.doMock("./realApp/world", () => {
    const actual = jest.requireActual("./realApp/world");
    return {
      ...actual,
      startApp: (options: unknown) => {
        const app = actual.startApp(options);
        const pass = async (ms?: number): Promise<void> => {
          await app.pass(ms);
          const drawn: Drawn[] = app.drawn();
          words += drawn.filter(({ type }) => type === Text).length;
          taps += drawn.filter(tappable).length;
          for (const fault of faults(drawn, scheme)) seen.add(fault);
          if (process.env.LOOK_BOOK) pictures.add(picture(app.drawn(true)));
        };
        return { ...app, pass };
      },
    };
  });
  beforeEach(() => void (useColorScheme as jest.Mock).mockReturnValue(scheme));
  return { seen, looked: () => Math.min(words, taps) };
}
