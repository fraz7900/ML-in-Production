// T-054: the theme is the only place with colours, and words keep the size that the phone asks for.
import { readdirSync, readFileSync } from "fs";
import { join } from "path";

const APP = join(__dirname, "..");
const sources = (folder: string): string[] =>
  readdirSync(join(APP, folder), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sources(join(folder, entry.name)) : [join(folder, entry.name)],
  );
const SOURCES = ["App.tsx", ...sources("src").filter((path) => path !== join("src", "ui", "theme.ts"))].map(
  (path) => [path, readFileSync(join(APP, path), "utf8")] as const,
);

/** Each opening tag of `name`, whole: up to the first ">" outside every brace. */
const tags = (code: string, name: string): string[] =>
  [...code.matchAll(new RegExp(`<${name}(?=[\\s/>])`, "g"))].map(({ index }) => {
    let depth = 0;
    let at = index;
    for (; at < code.length && !(code[at] === ">" && depth === 0); at += 1) depth += code[at] === "{" ? 1 : code[at] === "}" ? -1 : 0;
    return code.slice(index, at + 1);
  });

const found = (pattern: RegExp) => SOURCES.flatMap(([path, code]) => (code.match(pattern) ?? []).map((match) => `${path}: ${match}`));

it("has no colour outside the theme", () => {
  expect(found(/#[0-9a-fA-F]{3,8}\b|\b(?:rgb|hsl)a?\(/g)).toEqual([]);
  // A colour put together at runtime (`"#" + x`, template literal with `#`).
  expect(found(/["'`]#[^"'`]*["'`]\s*\+|`#\$\{/g)).toEqual([]);
  // A colour given by its name.
  expect(found(/\w*[Cc]olor["']?\s*[:=]\s*\{?\s*["'](?!transparent["'])[^"']*["']/g)).toEqual([]);
});

it("gives every word a style, and limits the size of none", () => {
  const words = SOURCES.flatMap(([path, code]) => [...tags(code, "Text"), ...tags(code, "TextInput")].map((tag) => [path, tag] as const));
  expect(words.length).toBeGreaterThan(20);
  expect(words.filter(([, tag]) => !/\sstyle=\{/.test(tag))).toEqual([]);
  // Allowed exceptions: the initial inside PersonCircle (picture) and the tab row (F-T-054-41, maxFontSizeMultiplier=1.3).
  expect(found(/allowFontScaling=\{false\}|maxFontSizeMultiplier/g)).toEqual([
    `${join("src", "SignedInApp.tsx")}: maxFontSizeMultiplier`,
    `${join("src", "ui", "kit.tsx")}: allowFontScaling={false}`,
  ]);
  // No fixed height or maxHeight (literal or named constant) except documented exceptions.
  expect(found(/(?<![\w.])(?:maxH|h)eight:\s*(?!["']|number\b)\w+/g)).toEqual([
    `${join("src", "screens", "ChatScreen.tsx")}: maxHeight: COMPOSER_MAX_HEIGHT`,
    `${join("src", "ui", "ReportWords.tsx")}: maxHeight: 200`,
    `${join("src", "ui", "kit.tsx")}: height: 1`,
    `${join("src", "ui", "kit.tsx")}: height: CIRCLE`,
  ]);
});
