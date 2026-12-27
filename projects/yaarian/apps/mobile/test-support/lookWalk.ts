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
  fontSize?: number;
  fontWeight?: string | number;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const BOLD = new Set<unknown>(["700", "800", "900", "bold", 700, 800, 900]);

/** WCAG 2.x luminance contrast ratio between two `#RRGGBB` colours. */
function contrast(one: string, other: string): number {
  const lum = (hex: string): number => {
    const [r, g, b] = [1, 3, 5].map((at) => {
      const part = parseInt(hex.slice(at, at + 2), 16) / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const [high, low] = [lum(one), lum(other)].sort((a, b) => b - a);
  return (high! + 0.05) / (low! + 0.05);
}

/** A `Pressable` as drawn: it is a memo, so its type is not the export, and it is known by what it takes. */
const tappable = ({ props }: Drawn): boolean => typeof props.onPress === "function" && typeof props.accessibilityRole === "string";

/** What is wrong with what is drawn now, each thing in one line. */
export function faults(drawn: readonly Drawn[], scheme: "light" | "dark"): string[] {
  const allowed: unknown[] = [...Object.values(colours[scheme]), "transparent", undefined];
  const grounds: { depth: number; color: string }[] = [{ depth: -1, color: colours[scheme].page }];
  return drawn.flatMap((one) => {
    const { type, props, words, depth = 0 } = one;
    while (grounds.length > 1 && grounds[grounds.length - 1]!.depth >= depth) grounds.pop();
    const style = (StyleSheet.flatten(props.style as never) ?? {}) as Look;
    if (typeof style.backgroundColor === "string" && HEX.test(style.backgroundColor)) grounds.push({ depth, color: style.backgroundColor });
    const bg = grounds[grounds.length - 1]!.color;
    const found: string[] = [];
    if (type === Text || type === TextInput) {
      const checkContrast = (color: unknown, sample: string) => {
        if (typeof color === "string" && HEX.test(color) && sample.trim() !== "") {
          const size = style.fontSize ?? 14;
          const least = size >= 24 || (size >= 19 && BOLD.has(style.fontWeight)) ? 3 : 4.5;
          const ratio = contrast(color, bg);
          if (ratio < least) found.push(`low contrast ${ratio.toFixed(2)}: ${color} on ${bg} for "${sample}"`);
        }
      };
      if (style.color === undefined || !allowed.includes(style.color)) found.push(`colour ${String(style.color)} of "${words}"`);
      else if (type === Text) checkContrast(style.color, words);
      else {
        const value = typeof props.value === "string" ? props.value : "";
        const placeholder = typeof props.placeholder === "string" ? props.placeholder : "";
        if (value.trim() !== "") checkContrast(style.color, value);
        else if (placeholder.trim() !== "") checkContrast(props.placeholderTextColor ?? style.color, placeholder);
      }
    }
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
