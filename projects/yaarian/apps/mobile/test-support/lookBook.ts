// T-054, for development only: the screens of the walk as HTML, with the styles that the app drew them with. It is a
// likeness, not the phone: the browser's font and line breaks, plain boxes for switches, and no keyboard.
// `LOOK_BOOK=1 npm test -w @yaarian/mobile -- lookWalk` writes data/look-a/book.html at the repository's root.
import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { StyleSheet } from "react-native";

import { colours } from "../src/ui/theme";
import type { Drawn } from "./realApp/mount";

const FOLDER = join(__dirname, "../../../../../data/look-a");
const PLAIN_NUMBERS = ["flex", "flexGrow", "flexShrink", "fontWeight", "opacity", "zIndex"];
const PAIRS: Record<string, string[]> = {
  paddingVertical: ["padding-top", "padding-bottom"], paddingHorizontal: ["padding-left", "padding-right"],
  marginVertical: ["margin-top", "margin-bottom"], marginHorizontal: ["margin-left", "margin-right"],
};

const escaped = (words: unknown): string => String(words).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/** React Native's style as CSS. */
function css(style: unknown): string {
  const flat = (StyleSheet.flatten(style as never) ?? {}) as Record<string, unknown>;
  return Object.entries(flat).flatMap(([name, value]) => {
    if (value === undefined || value === null) return [];
    const written = typeof value === "number" && !PLAIN_NUMBERS.includes(name) ? `${value}px` : String(value);
    // React Native's `flex: 1` takes the room that is there.
    const names = PAIRS[name] ?? [name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)];
    return names.map((one) => `${one}:${written}`);
  }).join(";");
}

/** One screen: the native views of what is drawn, nested as they are drawn. */
export function picture(drawn: readonly Drawn[]): string {
  let html = "";
  const open: number[] = [];
  /** Deeper than this is inside something that is left out or already written. */
  let skip = Infinity;
  /** The stand-in for `ScrollView` loses the style of what scrolls: it goes to the first view inside. */
  let inner: unknown;
  for (const { type, props, words, depth = 0 } of drawn) {
    if (depth > skip) continue;
    skip = Infinity;
    // Any element here or higher, native or not, ends the views that were open this deep.
    while (open.length > 0 && open[open.length - 1]! >= depth) {
      html += "</div>";
      open.pop();
    }
    inner = props.contentContainerStyle ?? inner;
    if (typeof type !== "string") continue;
    let style = css(props.style);
    if (type === "View" && inner !== undefined) {
      style = css([inner, props.style]);
      inner = undefined;
    }
    if (style.includes("display:none")) skip = depth;
    else if (type.endsWith("Text")) {
      html += `<div style="${escaped(style)}">${escaped(words)}</div>`;
      skip = depth;
    } else if (type.endsWith("TextInput")) {
      const value = String(props.value ?? "");
      html += `<div style="${escaped(style)}">${escaped(value === "" ? (props.placeholder ?? " ") : value)}</div>`;
    } else if (type.endsWith("Switch")) html += `<div class="switch">${props.value === true ? "●" : "○"}</div>`;
    else {
      html += `<div style="${escaped(style)}">`;
      open.push(depth);
    }
  }
  return html + "</div>".repeat(open.length);
}

/** `book-<scheme>.html`, and `book.html`, which shows the two beside each other. */
export function writeBook(scheme: "light" | "dark", pictures: ReadonlySet<string>): void {
  const { page, text, action } = colours[scheme];
  const rules = `body{margin:0;padding:16px;display:flex;flex-wrap:wrap;gap:16px;background:#888;font-family:sans-serif}
.phone{width:390px;height:760px;overflow:auto;background:${page};color:${text}}
.phone,.phone div{display:flex;flex-direction:column;position:relative;box-sizing:border-box;border:0 solid;flex-shrink:0;min-width:0}
.phone .switch{color:${action};font-size:32px}`;
  mkdirSync(FOLDER, { recursive: true });
  const phones = [...pictures].map((one) => `<div class="phone">${one}</div>`).join("\n");
  const note = `<p style="width:100%;margin:0;color:#fff;font-size:13px">Development likeness only: browser fonts and line breaks, no keyboard, no screen-reader focus order, and approximate chip wrapping.</p>`;
  writeFileSync(join(FOLDER, `book-${scheme}.html`), `<!doctype html><meta charset="utf-8"><title>${scheme}</title><style>${rules}</style>${note}${phones}`);
  const frames = ["light", "dark"].map((one) => `<iframe src="book-${one}.html" style="width:50%;height:100vh;border:0"></iframe>`).join("");
  writeFileSync(join(FOLDER, "book.html"), `<!doctype html><meta charset="utf-8"><title>The screens</title><body style="margin:0;display:flex">${frames}`);
}
