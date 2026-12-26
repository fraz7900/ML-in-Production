// Review only: the phone changes between light and dark while the app is open. Each screen is then compared with the same
// screen that was opened in that scheme from the start: no colour of the other theme may stay. Also what each fault does.
import { flat, press, startApp, type App, type Drawn } from "./hands";
import * as React from "react";
import { useColorScheme } from "react-native";
import { colours } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/ui/theme";

let scheme: "light" | "dark" = "light";
const heard = new Set<() => void>();
/** As the phone's own hook: the parts that ask are drawn again when it changes. */
const phoneScheme = () => React.useSyncExternalStore((next) => (heard.add(next), () => void heard.delete(next)), () => scheme);
const change = async (app: App, next: "light" | "dark") => {
  scheme = next;
  for (const one of [...heard]) one();
  await app.pass();
};
const looks = (app: App) => app.drawn(true).filter((one) => typeof one.type === "string").map((one: Drawn) => JSON.stringify([one.type, one.words.slice(0, 30), flat(one.props.style), one.props.placeholderTextColor]));
const OWN = { light: new Set(Object.values(colours.light)), dark: new Set(Object.values(colours.dark)) };
const old = (app: App, now: "light" | "dark") => {
  const other = [...OWN[now === "light" ? "dark" : "light"]].filter((one) => !OWN[now].has(one));
  return looks(app).filter((line) => other.some((colour) => line.includes(colour)));
};

const WAYS: [string, { signedIn?: boolean; locked?: boolean }, (app: App) => Promise<void>][] = [
  ["register", { signedIn: false }, async () => undefined],
  ["locked", { locked: true }, async () => undefined],
  ["friends", {}, async () => undefined],
  ["chat", {}, async (app) => press(app, "calm_fox")],
  ["chat report message", {}, async (app) => (await press(app, "calm_fox"), press(app, "Report message"))],
  ["search", {}, async (app) => (await press(app, "Find friends"), await press(app, "Music"), press(app, "Browse"))],
  ["profile, all open", {}, async (app) => {
    await press(app, "Find friends");
    await press(app, "Music");
    await press(app, "Browse");
    await app.pass();
    const row = app.drawn().find((one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words.includes("quiet_owl"))!;
    row.props.onClick?.({ nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined });
    await app.pass();
    await press(app, "Choose other words");
    await press(app, "Ask a question");
    await press(app, "Report");
  }],
  ["requests", {}, async (app) => press(app, "Requests")],
  ["settings", {}, async (app) => press(app, "Settings")],
  ["edit profile", {}, async (app) => (await press(app, "Settings"), press(app, "Edit your profile"))],
  ["sign out", {}, async (app) => (await press(app, "Settings"), press(app, "Sign out on this phone"))],
  ["delete", {}, async (app) => (await press(app, "Settings"), press(app, "Delete my account"))],
];

beforeEach(() => {
  jest.useFakeTimers();
  heard.clear();
  (useColorScheme as jest.Mock).mockImplementation(phoneScheme);
});
afterEach(() => jest.useRealTimers());

it.each(WAYS)("changes %s and back", async (_name, options, go) => {
  const open = async (from: "light" | "dark") => {
    scheme = from;
    const app = startApp(options);
    await app.pass();
    if (options.signedIn !== false && options.locked !== true) await app.online();
    await go(app);
    return app;
  };
  const dark = await open("dark");
  const wanted = looks(dark);
  dark.unmount();
  const app = await open("light");
  const before = looks(app);
  await change(app, "dark");
  expect(old(app, "dark")).toEqual([]);
  expect(looks(app)).toEqual(wanted);
  await change(app, "light");
  expect(looks(app)).toEqual(before);
  expect(app.problems).toEqual([]);
  app.unmount();
});
