// T-054: the theme's pairs can be read, in light and in dark.
import { colours, TOUCH_HEIGHT, type Colours } from "../src/ui/theme";

/** WCAG 2.x: the ratio of the two relative luminances. */
function contrast(one: string, other: string): number {
  const light = (hex: string): number => {
    const [r, g, b] = [1, 3, 5].map((at) => {
      const part = parseInt(hex.slice(at, at + 2), 16) / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const [high, low] = [light(one), light(other)].sort((a, b) => b - a);
  return (high! + 0.05) / (low! + 0.05);
}

/** What stands on what, including disabled button text (`greyText` on `tint` / `page`). */
const TEXT: readonly (readonly [keyof Colours, keyof Colours])[] = [
  ["text", "page"], ["text", "tile"], ["text", "field"], ["text", "tint"], ["greyText", "page"], ["greyText", "tile"], ["greyText", "field"], ["greyText", "tint"],
  ["action", "page"], ["action", "tile"], ["onAction", "action"], ["onChosen", "chosen"], ["onDanger", "danger"], ["error", "page"], ["error", "tile"],
];
/** Edges that carry meaning: of a field, focused field, disabled button, and the chosen chip. */
const EDGES: readonly (readonly [keyof Colours, keyof Colours])[] = [
  ["fieldEdge", "page"], ["fieldEdge", "tile"], ["fieldEdge", "field"], ["fieldEdge", "tint"],
  ["action", "field"], ["text", "page"], ["text", "tile"],
];

it.each(["light", "dark"] as const)("can be read: %s", (scheme) => {
  const theme = colours[scheme];
  const low = (pairs: typeof TEXT, least: number) =>
    pairs.filter(([on, ground]) => contrast(theme[on], theme[ground]) < least).map(([on, ground]) => `${on} on ${ground}: ${contrast(theme[on], theme[ground]).toFixed(2)}`);
  expect([low(TEXT, 4.5), low(EDGES, 3)]).toEqual([[], []]);
  // Every colour is in a pair, so that a new one is not forgotten; the divider is decoration.
  expect(Object.keys(theme).filter((name) => ![...TEXT, ...EDGES].flat().includes(name as keyof Colours))).toEqual(["divider"]);
});

it("gives a finger enough to tap", () => {
  expect(TOUCH_HEIGHT).toBeGreaterThanOrEqual(48);
});
