// Review only: the field for a message, as the phone gets it.
import { startApp, press, flat, type App } from "./hands";

let app: App;
beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  app.unmount();
  jest.useRealTimers();
});
it("COMPOSER: the message field stops growing somewhere", async () => {
  app = startApp();
  await app.pass();
  await app.online();
  await press(app, "calm_foxF".slice(0, 8)).catch(async () => press(app, "Ccalm_fox"));
  const field = app.drawn().find((one) => typeof one.type === "string" && typeof one.props.onChangeText === "function" && one.props.accessibilityLabel === "Message")!;
  console.info(JSON.stringify(flat(field.props.style)), field.props.multiline);
  expect(flat(field.props.style).maxHeight).toBeDefined();
});
