import { Button } from "../src/ui/kit";
import { mount } from "../test-support/render";

// eslint-disable-next-line @typescript-eslint/no-require-imports -- a jest.mock factory must require lazily
jest.mock("react-native", () => require("../test-support/native").native);

it("renders a native-substitute button and clicks it", async () => {
  const onPress = jest.fn();
  const view = await mount(<Button label="Go" onPress={onPress} />);
  await view.click("Go");
  expect(onPress).toHaveBeenCalledTimes(1);
  await view.unmount();
});
