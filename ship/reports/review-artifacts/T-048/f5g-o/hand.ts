// Review only (F5f, O): what my probes share. `watchThanks` counts every saying and notes whether something lay over it.
import { action, CARD, deferred, FRIENDSHIP, jsonResponse, live, phoneApp, press, React, REPORT, THANKS, type Mounted, type Phone } from "./saved/remount"; // first: one React for all
import { AccessibilityInfo } from "react-native";
import * as kit from "../../projects/yaarian/apps/mobile/src/ui/kit";
import { CoveredContext } from "../../projects/yaarian/apps/mobile/src/ui/Underneath";
import { safetyOutboxFor } from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";

export const PROFILE = "GET /v1/me/profile";
export const FRIENDS = "GET /v1/friendships";
export const ok = () => new Response(null, { status: 204 });
export const broken = () => jsonResponse({ error: "internal" }, 500);
export const event = { nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} };

export function watchThanks(os: "ios" | "android") {
  const real = kit.Notice;
  let fills = 0;
  let underCover = 0;
  let mounts = 0;
  jest.spyOn(kit, "Notice").mockImplementation(function Observe(props) {
    const covered = React.useContext(CoveredContext);
    const before = React.useRef<string | null | undefined>(undefined);
    React.useLayoutEffect(() => {
      if (props.live === true && props.text === THANKS && before.current !== THANKS) {
        if (before.current === undefined) mounts += 1; // filled from its first drawing: Android would not read it
        else fills += 1;
        if (covered()) underCover += 1;
      }
      before.current = props.text;
    });
    return React.createElement(real, props);
  });
  const spy = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  spy.mockClear();
  const spoken = () => spy.mock.calls.filter(([line]) => line === THANKS).length;
  return { said: () => (os === "ios" ? spoken() : fills), fills: () => fills, spoken, underCover: () => underCover, filledFromStart: () => mounts };
}

export const boxOf = (q: Phone) => safetyOutboxFor(q.owner.scopes.current()!)!;
export const seenNow = (app: Mounted) => live(app).some((line) => line.includes(THANKS));

export async function openTile(app: Mounted) {
  const tile = app.drawn().find(({ type, props, words }) => typeof type === "string" && typeof props.onClick === "function" && words.includes(CARD.handle));
  if (tile === undefined) return false;
  tile.props.onClick!(event);
  await app.pass(650);
  return true;
}

export async function cover(q: Phone, app: Mounted) {
  const was = q.answers.get(FRIENDS)!;
  q.answers.set(FRIENDS, () => jsonResponse({ error: "client_too_old" }, 403));
  await q.owner.scopes.current()!.api.listFriends().catch(() => undefined);
  await app.pass();
  q.answers.set(FRIENDS, was);
  return action(app, "Not now") !== undefined;
}

export async function bar(q: Phone, app: Mounted) {
  q.data("GET /v1/account/status", { status: "suspended", until: null, reason: "spam" });
  q.owner.auth.suspended(q.owner.auth.token()!, q.owner.auth.currentAsked());
  await app.pass();
}
export async function lift(q: Phone, app: Mounted) {
  q.data("GET /v1/account/status", { status: "active" });
  await q.owner.auth.checkAccount();
  await app.pass();
}

/** A report about message `i` is out, and the person stands in the chat again. */
export async function sendAndBack(q: Phone, app: Mounted, i = 0) {
  const post = deferred<Response>();
  q.answers.set(REPORT, () => post.promise);
  await press(app, "Report message", i);
  await press(app, "Harassment");
  await press(app, "Send report");
  await press(app, "Back");
  return post;
}

export async function start(os: "ios" | "android") {
  const ears = watchThanks(os);
  const q = await phoneApp();
  await q.chat();
  return { ears, q };
}
void FRIENDSHIP;
