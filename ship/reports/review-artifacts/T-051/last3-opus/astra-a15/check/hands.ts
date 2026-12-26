// Review only: hands and eyes over the real React.
import { mount, type Drawn } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/test-support/realApp/mount"; // first
import { StyleSheet } from "react-native";
import { startApp, type App } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/test-support/realApp/world";

export { mount, startApp, type App, type Drawn };
export type Reach = Pick<App, "drawn" | "pass">;
export const flat = (style: unknown) => (StyleSheet.flatten(style as never) ?? {}) as Record<string, unknown>;
export const event = { nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined };
export const isButton = (one: Drawn) => typeof one.type === "string" && typeof one.props.onClick === "function";
export const buttons = (app: Reach) => app.drawn().filter((one) => isButton(one) && one.touchable);
export const off = (one: Drawn) => (one.props["accessibilityState"] as { disabled?: boolean } | undefined)?.disabled === true;
export const at = (app: Reach, label: string, nth = 0): Drawn => {
  const one = buttons(app).filter((b) => b.words === label)[nth];
  if (one === undefined) throw new Error(`no "${label}" in ${buttons(app).map((b) => b.words).join(" | ")}`);
  return one;
};
export const press = async (app: Reach, label: string, nth = 0): Promise<void> => {
  const one = at(app, label, nth);
  if (off(one)) throw new Error(`"${label}" is off`);
  one.props.onClick?.(event);
  await app.pass();
};
/** Every line of words that the phone draws, in order. */
export const lines = (app: Reach): string[] => app.drawn().filter((one) => typeof one.type === "string" && /Text$/.test(one.type)).map((one) => one.words);
