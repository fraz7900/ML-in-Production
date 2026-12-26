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
  // A colour given by its name.
  expect(found(/\w*[Cc]olor["']?\s*[:=]\s*\{?\s*["'](?!transparent["'])[^"']*["']/g)).toEqual([]);
});

it("gives every word a style, and limits the size of none", () => {
  const words = SOURCES.flatMap(([path, code]) => [...tags(code, "Text"), ...tags(code, "TextInput")].map((tag) => [path, tag] as const));
  expect(words.length).toBeGreaterThan(20);
  expect(words.filter(([, tag]) => !/\sstyle=\{/.test(tag))).toEqual([]);
  // The one exception is the letter in a person's circle, which is a picture.
  expect(found(/allowFontScaling=\{false\}|maxFontSizeMultiplier/g)).toEqual([`${join("src", "ui", "kit.tsx")}: allowFontScaling={false}`]);
  // No fixed height on anything that holds words.
  expect(found(/(?<![\w.])height:\s*\d+/g)).toEqual([`${join("src", "ui", "kit.tsx")}: height: 1`]);
});
