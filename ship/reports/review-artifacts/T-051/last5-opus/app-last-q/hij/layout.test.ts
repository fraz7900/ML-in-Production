// Review only: where the chat's "Report message" lies, and what lies there once the form has come. The trees that the real
// React has drawn are laid out by React Native's own Yoga (layout.cpp). The sizes of letters are assumed, over a wide span.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { StyleSheet } from "react-native";
import { begin, end, phone2, dice, step } from "./phone2";
import { makeMessage } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
import { FRIEND } from "./app";
import type { Host } from "./mount";
beforeEach(() => { begin(); jest.spyOn(Math, "random").mockImplementation(dice(5)); });
afterEach(end);
const here = path.resolve(__dirname, "layout");
const KEEP = ["flex", "flexGrow", "flexShrink", "flexDirection", "flexWrap", "gap", "padding", "paddingTop", "paddingBottom", "paddingHorizontal", "paddingVertical", "margin", "borderWidth", "minHeight", "maxHeight", "maxWidth", "height", "width", "top", "left", "right", "bottom", "position", "display", "alignItems", "alignSelf", "justifyContent"];

function tree(s: Awaited<ReturnType<typeof phone2>>["s"]): string {
  const rows: string[] = [];
  const put = (depth: number, style: Record<string, unknown>, more: string[] = []) => rows.push([String(depth), ...KEEP.filter((key) => style[key] !== undefined).map((key) => `${key}=${style[key]}`), ...more].join("\t"));
  const walk = (host: Host | string, depth: number): void => {
    if (typeof host === "string") return;
    const style = (StyleSheet.flatten(host.props.style) ?? {}) as Record<string, unknown>;
    const press = typeof (host.props.onClick ?? host.props.onPress) === "function" ? [`label=${s.words(host).trim()}`] : [];
    if (host.type === "RCTText" || host.type === "Text") return put(depth, style, [...press, `fontSize=${style.fontSize ?? 14}`, `text=${s.words(host).length}`]);
    if (typeof host.props.onChangeText === "function") return put(depth, { ...style, minHeight: style.minHeight ?? 39 }, ["fontSize=14", "text=10"]);
    if (/ScrollView/.test(host.type)) {
      put(depth, { flexGrow: 1, flexShrink: 1, flexDirection: "column", ...style }, ["overflow=scroll"]);
      const inner = host.children.length === 1 && typeof host.children[0] !== "string" && /ContentView/.test(host.children[0]!.type) ? (host.children[0] as Host).children : host.children;
      put(depth + 1, (StyleSheet.flatten(host.props.contentContainerStyle) ?? {}) as Record<string, unknown>);
      return inner.forEach((child) => walk(child, depth + 2));
    }
    put(depth, style, press);
    host.children.forEach((child) => walk(child, depth + 1));
  };
  put(0, {});
  s.hosts()[0]!.children.forEach((child) => walk(child, 1));
  return rows.join("\n");
}
type Box = { label: string; x: number; y: number; r: number; b: number };
const boxes = (file: string, ...sizes: number[]): Box[] => execFileSync(path.join(__dirname, "layout-bin"), [file, ...sizes.map(String)], { encoding: "utf8" }).trim().split("\n").map((row) => { const [label, x, y, r, b] = row.split("\t"); return { label: label!, x: Number(x), y: Number(y), r: Number(r), b: Number(b) }; });

test("a second tap at the same place, 60 ms after \"Report message\"", async () => {
  mkdirSync(here, { recursive: true });
  const out: string[] = []; let blockedMiddle = 0; let cases = 0; const share: number[] = [];
  for (const [name, texts] of [["one short message", ["hi"]], ["three short messages", ["hello there", "how are you today", "ok"]], ["a long message first", ["This is a rather long message that takes more than one line on every phone that there is, I think", "ok"]]] as const) {
    const t = await phone2(dice(3)); t.w.messages = texts.map((text, n) => ({ ...makeMessage(`m${n + 1}`, `2026-12-24T00:0${n + 1}:00.000Z`, FRIEND), text }));
    await t.run(12_000); await t.press("calm_fox"); await step(100);
    const chat = path.join(here, `${name.replace(/ /g, "-")}-chat.txt`); const form = path.join(here, `${name.replace(/ /g, "-")}-form.txt`);
    writeFileSync(chat, tree(t.s)); t.s.tap("Report message"); await step(60); writeFileSync(form, tree(t.s));
    for (const [w, h] of [[360, 780], [375, 667], [390, 844], [412, 915]]) for (const letter of [6, 6.6, 7.2]) for (const line of [16, 17, 19]) {
      const from = boxes(chat, w!, h!, letter, line).find(({ label }) => label === "Report message")!;
      const now = boxes(form, w!, h!, letter, line);
      const middle = { x: (from.x + from.r) / 2, y: (from.y + from.b) / 2 };
      const hit = now.find((one) => middle.x >= one.x && middle.x <= one.r && middle.y >= one.y && middle.y <= one.b);
      const block = now.find(({ label }) => label === "Block")!;
      const wide = Math.max(0, Math.min(from.r, block.r) - Math.max(from.x, block.x)); const high = Math.max(0, Math.min(from.b, block.b) - Math.max(from.y, block.y));
      cases += 1; if (hit?.label === "Block") blockedMiddle += 1; share.push((wide * high) / ((from.r - from.x) * (from.b - from.y)));
      if (w === 390 && letter === 6.6 && line === 17) out.push(`${name}: "Report message" x ${from.x}-${from.r} y ${from.y}-${from.b}; the form's "Block" x ${block.x}-${block.r} y ${block.y}-${block.b}; Back ${JSON.stringify(now.find(({ label }) => label === "Back"))} in the chat ${JSON.stringify(boxes(chat, w!, h!, letter, line).find(({ label }) => label === "Back"))}`);
    }
    t.s.render(null);
  }
  console.log(`${out.join("\n")}\nthe middle of the first "Report message" is on "Block" in ${blockedMiddle} of ${cases} layouts; share of its area: ${Math.min(...share).toFixed(2)} to ${Math.max(...share).toFixed(2)}`);
});

test("the taps themselves: Block 60 ms after the form has come, and Back twice", async () => {
  const t = await phone2(dice(3)); await t.run(12_000); await t.press("calm_fox"); await step(100);
  t.s.tap("Report message"); await step(60);
  const block = t.s.hosts().filter((h) => typeof h.props.onClick === "function" && t.s.words(h).trim() === "Block").at(-1)!;
  block.props.onPressIn?.(); block.props.onClick({ nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} }); await step(300);
  const blocks = t.count("POST /v1/blocks"); const now = t.s.text().slice(0, 40); t.s.render(null);
  const u = await phone2(dice(3)); await u.run(12_000); await u.press("calm_fox"); await step(100);
  u.s.field("Message")!.props.onChangeText("half a message"); await step(10); u.s.tap("Report message"); await step(60);
  const back = () => u.s.hosts().filter((h) => typeof h.props.onClick === "function" && u.s.words(h).trim() === "Back").at(-1)!.props.onClick({ nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} });
  back(); await step(60); back(); await step(60);
  const place = u.s.field("Message") === undefined ? "the list of friends" : "the chat";
  if (place !== "the chat") await u.press("calm_fox");
  console.log(`second tap on Block 60 ms after the form came: ${blocks} block(s) sent; the screen: ${now}\nBack twice within 60 ms: ${place}; the message box afterwards: "${u.s.field("Message")?.props.value}"`);
  u.s.render(null);
  expect(blocks).toBe(0); expect(place).toBe("the chat");
});
