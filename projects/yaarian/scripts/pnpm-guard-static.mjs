// Static (pre-pnpm) checks of check-pnpm-guards.mjs (T-022, F-T-022-402, 601). They run BEFORE any pnpm call, because
// pnpm loads a configured hook on its first call. pnpm-workspace.yaml is real YAML, so a key can be written in ways a
// text match for `pnpmfile:` cannot see (escapes, aliases, tags, complex keys). Instead of listing spellings of the
// forbidden keys, the file may only use PLAIN keys and values: any YAML feature that can change what a key says is
// refused. The committed file uses none of them (D-089).
// Fix pass 4 (D-096, F-T-022-402): the approach is fail-closed instead of "recognise every spelling". The exact bytes of
// the two project config files are pinned, so any change (even a comment) fails until a reviewed update of the pins
// below; lockfileDir and every pnpmfile-related setting are refused outright in those files, in the environment and in
// the user and global pnpm config. All of it runs before the first pnpm call and prints setting names only.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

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

/**
 * sha256 of the exact text of the two files pnpm reads project settings from. A reviewed change to either file updates
 * the matching digest in the same PR (`sha256sum pnpm-workspace.yaml` and the dot-npmrc file next to it); nothing else may.
 */
export const PINNED_CONFIG_SHA256 = {
  "pnpm-workspace.yaml": "a0f0cc6b0a0bece4b7a44648929363cfcb8115e54caf98b4cb9246d628880a1e", // pragma: allowlist secret (public digest)
  ".npmrc": "ebdd5f31c1f5f13e446e00403421f6b3ac3f67cb4975d9c2be1365d92a3f46c9", // pragma: allowlist secret (public digest)
};

/** @param {(name: string) => string|Buffer} readFile @returns {string[]} problems: pinned files whose bytes changed */
export function pinnedConfigProblems(readFile) {
  const problems = [];
  for (const [name, pinned] of Object.entries(PINNED_CONFIG_SHA256)) {
    const digest = createHash("sha256").update(readFile(name)).digest("hex");
    if (digest !== pinned) {
      problems.push(`${name} differs from its pinned sha256 (now ${digest}): a reviewed change must update PINNED_CONFIG_SHA256 in scripts/pnpm-guard-static.mjs`);
    }
  }
  return problems;
}

// Hooks, config dependencies and a relocated lockfile directory (pnpm loads a hook from there) in any spelling.
const FORBIDDEN_SETTING = /pnpmfile|lockfile[-_]?dir|config[-_]?dependencies/i;

/** @returns {string[]} problems: a forbidden setting or an environment reference in a config file's text (comments dropped) */
export function forbiddenSettingProblems(text, source) {
  const code = text.replace(/^\s*[#;].*$/gm, "");
  const problems = [];
  if (FORBIDDEN_SETTING.test(code)) problems.push(`${source} mentions a pnpmfile, lockfile directory or config dependency setting: not allowed (they load or redirect hooks)`);
  if (/\$\{/.test(code)) problems.push(`${source} uses an environment reference: a key or value could be built at run time`);
  return problems;
}

const HOOK_ENV = /pnpmfile|lockfile_?dir|config_?dependencies/;

/** @returns {string[]} problems: environment variables that configure a hook, a config dependency or the lockfile directory, in any case or kebab spelling */
export function hookEnvProblems(env) {
  return Object.keys(env)
    .filter((name) => HOOK_ENV.test(name.toLowerCase().replaceAll("-", "_")))
    .map((name) => `the environment sets ${name}: hooks, config dependencies and a lockfile directory are not allowed`);
}

const MAX_CONFIG_FILE_BYTES = 1024 * 1024;

function pnpmConfigFiles(env) {
  const home = env.HOME ?? env.USERPROFILE;
  const dirs = [
    env.XDG_CONFIG_HOME && join(env.XDG_CONFIG_HOME, "pnpm"),
    home && join(home, ".config", "pnpm"),
    home && join(home, "Library", "Preferences", "pnpm"),
    env.LOCALAPPDATA && join(env.LOCALAPPDATA, "pnpm", "config"),
  ].filter(Boolean);
  const files = [home && join(home, ".npmrc")].filter(Boolean);
  for (const name of Object.keys(env)) {
    if (/^(pnpm|npm)_config_(user|global)config$/.test(name.toLowerCase().replaceAll("-", "_"))) files.push(env[name]);
  }
  for (const dir of dirs) {
    if (existsSync(dir) && statSync(dir).isDirectory()) files.push(...readdirSync(dir).map((entry) => join(dir, entry)));
  }
  return files.filter((file) => existsSync(file) && statSync(file).isFile() && statSync(file).size <= MAX_CONFIG_FILE_BYTES);
}

/**
 * The user and global pnpm config is only READ as text here (pnpm would load a hook from it on its first call). A hook,
 * lockfile directory or config dependency in any of those files fails the guard; the message names no path.
 * @returns {string[]} problems
 */
export function externalConfigProblems(env) {
  const bad = pnpmConfigFiles(env).some((file) => FORBIDDEN_SETTING.test(readFileSync(file, "utf8")));
  return bad ? ["the user or global pnpm config sets a pnpmfile, lockfile directory or config dependency: not allowed"] : [];
}
