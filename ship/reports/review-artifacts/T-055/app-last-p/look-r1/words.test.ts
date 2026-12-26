// Review only: what a person and a screen reader get on each screen, one line for each part, written to pages/words-<OLD>.txt
// to be compared between the old source and the new.
import { flat, startApp, type App, type Drawn } from "./hands";
import { writeFileSync } from "fs";
import { join } from "path";

const NAME = process.env.OLD ?? "new";
const event = { nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined };
let book = "";
const tell = (one: Drawn): string[] => {
  if (typeof one.type !== "string") return [];
  const p = one.props;
  const more = ["accessibilityRole", "accessibilityLabel", "accessibilityState", "accessibilityLiveRegion", "accessible", "editable", "secureTextEntry", "autoCapitalize", "autoCorrect", "keyboardType", "maxLength", "multiline", "numberOfLines", "selectable", "placeholder", "keyboardShouldPersistTaps", "importantForAccessibility", "accessibilityViewIsModal", "pointerEvents", "testID"]
    .filter((key) => p[key] !== undefined && !(key === "accessible" && p[key] === true))
    .map((key) => `${key}=${JSON.stringify(p[key])}`);
  const isText = /Text$/.test(one.type);
  const tap = typeof p.onClick === "function" ? "TAP " : "";
  if (!isText && tap === "" && more.length === 0) return [];
  const hidden = flat(p.style).display === "none" ? "HIDDEN " : "";
  return [`${hidden}${tap}${isText ? "T" : one.type} "${one.words}" ${more.join(" ")}`];
};
const page = (name: string, app: App) => void (book += `\n## ${name}\n${app.drawn(true).flatMap(tell).join("\n")}\n`);
const tap = async (app: App, label: RegExp) => {
  const one = app.drawn().find((b) => typeof b.type === "string" && typeof b.props.onClick === "function" && b.touchable && label.test(String(b.props.accessibilityLabel ?? b.words)));
  if (one === undefined) return void (book += `!! no ${String(label)}\n`);
  one.props.onClick?.(event);
  await app.pass();
};
const type = async (app: App, label: RegExp, value: string) => {
  const one = app.drawn().find((b) => typeof b.type === "string" && typeof b.props.onChangeText === "function" && label.test(String(b.props.accessibilityLabel)));
  if (one === undefined) return void (book += `!! no field ${String(label)}\n`);
  one.props.onChangeText?.(value);
  await app.pass();
};
const go = async (options = {}, on = true) => {
  const app = startApp(options);
  await app.pass();
  if (on) await app.online();
  return app;
};
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());
afterAll(() => writeFileSync(join(__dirname, "pages", `words-${NAME}.txt`), book));

it("registering", async () => {
  const app = await go({ signedIn: false }, false);
  page("register", app);
  await type(app, /handle/, "a");
  await tap(app, /Continue/);
  page("register, refused", app);
  app.unmount();
});
it("storage", async () => {
  const app = await go({ locked: true }, false);
  page("locked", app);
  app.lock();
  await tap(app, /Make a new account|new account/);
  page("locked, new account", app);
  app.unmount();
});
it("offline", async () => {
  const app = await go({ offline: true }, false);
  page("offline", app);
  app.unmount();
});
it("settings and questions", async () => {
  const app = await go();
  await tap(app, /^Settings/);
  page("settings", app);
  await tap(app, /^Sign out on this phone/);
  page("sign out", app);
  await tap(app, /^Stay signed in/);
  await tap(app, /^Delete my account/);
  page("delete", app);
  app.server.broken = "DELETE /v1/account";
  await app.pass(2_000);
  await tap(app, /^Delete/);
  page("delete failed", app);
  app.unmount();
});
it("no profile", async () => {
  const app = await go();
  app.unmount();
  const none = startApp();
  none.server.profile = null;
  await none.pass();
  page("profile setup", none);
  await tap(none, /^(en|English)$/);
  await tap(none, /^(music|Music)$/);
  page("profile setup, chosen", none);
  none.unmount();
});
for (const refusal of ["suspended", "client_too_old", "unauthorized"] as const) {
  it(refusal, async () => {
    const app = await go();
    app.server.refusal = refusal;
    await tap(app, /^Requests/);
    page(refusal, app);
    app.unmount();
  });
}
it("people", async () => {
  const app = await go();
  page("friends", app);
  await tap(app, /^Find friends/);
  page("search", app);
  await tap(app, /^(music|Music)$/);
  await tap(app, /^Browse/);
  page("results", app);
  await tap(app, /quiet_owl/);
  page("profile", app);
  await tap(app, /^Ask a question/);
  page("profile, question", app);
  await tap(app, /^Report$/);
  page("profile, report", app);
  await tap(app, /^Requests/);
  page("requests", app);
  app.server.broken = "POST /v1/friend-requests/actions";
  await tap(app, /^Accept/);
  page("requests, after accept", app);
  await tap(app, /^Friends/);
  await tap(app, /calm_fox/);
  page("chat", app);
  await type(app, /^Message/, "hey");
  page("chat, draft", app);
  await tap(app, /^Report( message)?$/);
  page("chat, report", app);
  app.unmount();
});
