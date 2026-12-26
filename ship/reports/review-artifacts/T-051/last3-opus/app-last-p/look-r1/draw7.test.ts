// Review only (b7): the form in each state and the reminder of the update on each screen, light and dark, as pages; and
// the app's own check of colours on each.
import { press, startApp, flat, type App, type Drawn } from "./hands";
import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { useColorScheme } from "react-native";
import { ApiClient } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/api/client";
import { colours } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/ui/theme";
import { DELETE_ENTRY, DELETE_FOR_GOOD } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/viewmodel/deletionTexts";
import { UPDATE_LINE } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/viewmodel/updateTexts";
import { faults } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/test-support/lookWalk";
import { book, shot } from "./shot";

let app: App;
const type = async (label: string, value: string) => {
  app.drawn().find((one) => typeof one.type === "string" && one.props.accessibilityLabel === label && typeof one.props.onChangeText === "function")!.props.onChangeText?.(value);
  await app.pass();
};
const lift = async () => {
  app.server.refusal = "client_too_old";
  await press(app, "Requests");
  await press(app, "Not now");
  app.server.refusal = null;
};
for (const scheme of ["light", "dark"] as const) {
  it(scheme, async () => {
    jest.useFakeTimers();
    (useColorScheme as jest.Mock).mockReturnValue(scheme);
    const views: [string, Drawn[]][] = [];
    const wrong: string[] = [];
    const keep = (name: string) => {
      views.push([name, app.drawn(true)]);
      wrong.push(...faults(app.drawn(), scheme).map((one) => `${name}: ${one}`));
    };
    const begin = async () => {
      app = startApp();
      await app.pass();
      await app.online();
    };
    await begin();
    await press(app, "Settings");
    await press(app, "Edit your profile");
    keep("form");
    await press(app, "Music");
    await type("About you", "me@example.com");
    await press(app, "Save profile");
    keep("form-refused");
    await press(app, "Back");
    keep("form-asks");
    await press(app, "Keep editing");
    await press(app, "Music");
    await type("About you", "Tea");
    const save = jest.spyOn(ApiClient.prototype, "saveMyProfile").mockImplementation(() => new Promise(() => undefined));
    await press(app, "Save profile");
    keep("form-saving");
    save.mockRestore();
    app.unmount();
    await begin();
    await press(app, "Settings");
    await press(app, DELETE_ENTRY);
    await app.pass(1_500);
    keep("delete");
    const erase = jest.spyOn(ApiClient.prototype, "deleteAccount").mockImplementation(() => new Promise(() => undefined));
    await press(app, DELETE_FOR_GOOD);
    keep("delete-running");
    erase.mockRestore();
    app.unmount();
    // The reminder, on a tab, in a chat, and where a profile is set up.
    await begin();
    await lift();
    expect(app.text()).toContain(UPDATE_LINE);
    keep("line-requests");
    await press(app, "Friends");
    keep("line-friends");
    await press(app, "calm_fox");
    keep("line-chat");
    const order = app.drawn().filter((one) => typeof one.type === "string" && /Text$/.test(one.type)).map((one) => one.words);
    console.info("in a chat the reminder is line", order.indexOf(UPDATE_LINE) + 1, "of", order.length, JSON.stringify(flat(app.drawn().find((one) => one.words === UPDATE_LINE && one.type === "View")?.props.style)));
    app.unmount();
    mkdirSync(join(__dirname, "pages"), { recursive: true });
    for (const [width, scale] of [[360, 1], [320, 2]] as const) {
      writeFileSync(join(__dirname, "pages", `b7-${scheme}-${width}-${scale}.html`), book(views.map(([name, drawn]) => ({ name: `${name}@${width}x${scale}`, html: shot(drawn, scale), width, page: colours[scheme].page, text: colours[scheme].text }))));
    }
    jest.useRealTimers();
    expect(wrong).toEqual([]);
  });
}
