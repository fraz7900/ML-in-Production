// The walk's checks must find what is wrong: this drawing has one fault of each kind.
import { Text } from "react-native";

import { faults } from "../test-support/lookWalk";

it("finds a word without a theme colour, a ground of its own and a low button", () => {
  const drawn = [
    { type: Text, props: {}, words: "a", owner: "", touchable: true },
    { type: "View", props: { style: { backgroundColor: "teal" } }, words: "b", owner: "", touchable: true },
    { type: "memo", props: { accessibilityRole: "button", onPress: () => undefined, style: [{ minHeight: 30 }, false] }, words: "c", owner: "", touchable: true },
  ];
  expect(faults(drawn, "dark")).toEqual(['colour undefined of "a"', 'ground teal of "b"', 'too low: "c"']);
});
