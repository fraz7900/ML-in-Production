// Static (pre-pnpm) checks of check-pnpm-guards.mjs (T-022, F-T-022-402, 601). They run BEFORE any pnpm call, because
// pnpm loads a configured hook on its first call. pnpm-workspace.yaml is real YAML, so a key can be written in ways a
// text match for `pnpmfile:` cannot see (escapes, aliases, tags, complex keys). Instead of listing spellings of the
// forbidden keys, the file may only use PLAIN keys and values: any YAML feature that can change what a key says is
// refused. The committed file uses none of them (D-089).

const TOKEN_START = String.raw`(^|[\s\[{,])`;
const YAML_FEATURES = [
  [/\\/, "a backslash (YAML escape such as \\x66 or \\u0065 in a quoted key or value)"],
  [new RegExp(`${TOKEN_START}\\*[^\\s,\\]}]`, "m"), "an alias (*name)"],
  [new RegExp(`${TOKEN_START}&[^\\s,\\]}]`, "m"), "an anchor (&name)"],
  [new RegExp(`${TOKEN_START}!`, "m"), "a tag (!...)"],
  [/^[ \t]*(-[ \t]+)*\?([ \t]|$)|[[{,][ \t]*\?([ \t]|$)/m, "a complex key (?)"],
  [/^%/m, "a directive (%...)"],
  [/^(---|\.\.\.)/m, "a document marker (--- or ...)"],
];

/** Whole-line comments dropped; everything else is checked as written. */
export function withoutComments(text) {
  return text.replace(/^\s*#.*$/gm, "");
}

/** @returns {string[]} problems: YAML features that could hide a key from the plain-key checks */
export function yamlFeatureProblems(workspaceText) {
  const text = withoutComments(workspaceText);
  return YAML_FEATURES.filter(([pattern]) => pattern.test(text)).map(
    ([, what]) => `pnpm-workspace.yaml uses ${what}: only plain keys and values are allowed, because anything else can hide a hook key from the guard`,
  );
}

/** A workspace key in a plain, quoted, indented or flow-mapping spelling (escapes and aliases are refused above). */
export function setsWorkspaceKey(workspaceText, key) {
  return new RegExp(`(^|[\\s\\[{,])["']?${key}["']?\\s*:`, "m").test(withoutComments(workspaceText));
}

const HOOK_ENV = [/^(pnpm|npm)_config_(global_?)?pnpmfile$/, /^(pnpm|npm)_config_config_?dependencies$/];

/** @returns {string[]} problems: environment variables that configure a hook or config dependency, in any case or kebab spelling */
export function hookEnvProblems(env) {
  return Object.keys(env)
    .filter((name) => HOOK_ENV.some((pattern) => pattern.test(name.toLowerCase().replaceAll("-", "_"))))
    .map((name) => `the environment sets ${name}: hooks and config dependencies are not allowed`);
}
