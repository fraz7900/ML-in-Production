// The walk's checks must find what is wrong: this drawing has one fault of each kind.
import { Text } from "react-native";

import { colours } from "../src/ui/theme";
import { faults } from "../test-support/lookWalk";

it("finds a word without a theme colour, a ground of its own, a low button and a low contrast pair", () => {
  const drawn = [
    { type: Text, props: {}, words: "a", owner: "", touchable: true, depth: 0 },
    { type: "View", props: { style: { backgroundColor: "teal" } }, words: "b", owner: "", touchable: true, depth: 0 },
    { type: "memo", props: { accessibilityRole: "button", onPress: () => undefined, style: [{ minHeight: 30 }, false] }, words: "c", owner: "", touchable: true, depth: 0 },
    { type: "View", props: { style: { backgroundColor: colours.dark.page } }, words: "", owner: "", touchable: true, depth: 0 },
    { type: Text, props: { style: { color: colours.dark.tile, fontSize: 16 } }, words: "dim", owner: "", touchable: true, depth: 1 },
  ];
  expect(faults(drawn, "dark")).toEqual([
    'colour undefined of "a"',
    'ground teal of "b"',
    'too low: "c"',
    'low contrast 1.14: #2A201C on #1C1411 for "dim"',
  ]);
});
