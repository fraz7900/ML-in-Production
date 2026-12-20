// T-022 fix pass 4 (D-096): the fail-closed approach to F-T-022-402, 803, 805. The exact bytes of pnpm-workspace.yaml and
// .npmrc are pinned, lockfileDir and every pnpmfile-related setting are forbidden outright (workspace, .npmrc, env, and
// the user and global pnpm config), and the guard's output names settings only (no host, no path, no stack).
// Integration cases need GUARD_PROBE_SCRATCH=<absolute dir> (CI sets it).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pnpmCallCounter, projectRoot, repinScratch, runGuard, scratchProject } from "./guard-test-helpers.mjs";
import { PINNED_CONFIG_SHA256, externalConfigProblems, forbiddenSettingProblems, hookEnvProblems, pinnedConfigProblems } from "./pnpm-guard-static.mjs";

const read = (name) => readFileSync(`${projectRoot}${name}`, "utf8");
const MARKER_HOOK = "require('fs').writeFileSync(require('path').join(__dirname, 'HOOK_RAN'), 'loaded');\nmodule.exports = { hooks: {} };\n";

test("the committed pnpm-workspace.yaml and .npmrc match their pinned sha256", () => {
  assert.deepEqual(pinnedConfigProblems(read), []);
  assert.deepEqual(Object.keys(PINNED_CONFIG_SHA256).sort(), [".npmrc", "pnpm-workspace.yaml"]);
});

for (const name of ["pnpm-workspace.yaml", ".npmrc"]) {
  for (const [label, change] of [
    ["an appended comment", (text) => `${text}# harmless\n`],
    ["an appended blank line", (text) => `${text}\n`],
    ["CRLF line ends", (text) => text.replaceAll("\n", "\r\n")],
    ["a changed byte", (text) => text.replace(/[a-z]/, (letter) => letter.toUpperCase())],
    ["an empty file", () => ""],
  ]) {
    test(`${name} with ${label} fails the pin, naming the file only`, () => {
      const problems = pinnedConfigProblems((file) => (file === name ? change(read(file)) : read(file)));
      assert.equal(problems.length, 1);
      assert.match(problems[0], new RegExp(name.replaceAll(".", "\\.")));
      assert.doesNotMatch(problems[0], /[\\/]home[\\/]|file:/);
    });
  }
}

for (const [label, text] of [
  ["lockfileDir", "lockfileDir: sub"],
  ["quoted kebab lockfile-dir", '"lockfile-dir": sub'],
  ["upper case LOCKFILEDIR", "LOCKFILEDIR: sub"],
  ["pnpmfile", "pnpmfile: ./evil.cjs"],
  ["globalPnpmfile in another case", "GlobalPnpmFile: ./evil.cjs"],
  ["configDependencies", "configDependencies: {}"],
  ["config-dependencies", "config-dependencies: {}"],
  ["an environment fallback in a key", "${UNLIKELY_TO_EXIST:-pnpmfile}: ./evil.cjs"],
  ["an environment fallback that builds a key", "${A:-pnpm}${B:-file}: ./evil.cjs"],
  ["a bare environment reference", "x: ${HOME}"],
]) {
  test(`forbidden outright in a config file: ${label}`, () => {
    assert.equal(forbiddenSettingProblems(`nodeLinker: isolated\n${text}\n`, "pnpm-workspace.yaml").length > 0, true);
    assert.equal(forbiddenSettingProblems(`engine-strict=true\n${text.replace(": ", "=")}\n`, ".npmrc").length > 0, true);
  });
}

test("a comment that mentions a forbidden setting is not a setting", () => {
  assert.deepEqual(forbiddenSettingProblems("# no pnpmfile, no lockfileDir, no configDependencies\nnodeLinker: isolated\n", "pnpm-workspace.yaml"), []);
});

test("the committed files use none of the forbidden settings", () => {
  assert.deepEqual(forbiddenSettingProblems(read("pnpm-workspace.yaml"), "pnpm-workspace.yaml"), []);
  assert.deepEqual(forbiddenSettingProblems(read(".npmrc"), ".npmrc"), []);
});

for (const name of [
  "PNPM_CONFIG_LOCKFILE_DIR", "pnpm_config_lockfile_dir", "pnpm_config_lockfileDir", "npm_config_lockfile_dir", "pnpm-config-lockfile-dir",
  "pnpm_config_pnpmfile", "PNPM_CONFIG_GLOBAL_PNPMFILE", "PNPM_PNPMFILE", "pnpmfile",
]) {
  test(`the environment variable ${name} is refused`, () => {
    assert.equal(hookEnvProblems({ [name]: "x" }).length, 1);
  });
}

test("the user and global pnpm config is read as plain text and a hook, lockfile directory or config dependency in it is refused", () => {
  const base = mkdtempSync(join(process.env.GUARD_PROBE_SCRATCH ?? process.env.RUNNER_TEMP ?? "/nonexistent", "external-"));
  const home = join(base, "home");
  const xdg = join(base, "xdg");
  mkdirSync(join(xdg, "pnpm"), { recursive: true });
  mkdirSync(join(home, ".config", "pnpm"), { recursive: true });
  const env = { HOME: home, XDG_CONFIG_HOME: xdg };
  assert.deepEqual(externalConfigProblems(env), []);
  for (const [file, text] of [
    [join(xdg, "pnpm", "config.yaml"), "globalPnpmfile: /somewhere/hook.cjs\n"],
    [join(xdg, "pnpm", "config.yaml"), "pnpmfile: /somewhere/hook.cjs\n"],
    [join(xdg, "pnpm", "rc"), "global-pnpmfile=/somewhere/hook.cjs\n"],
    [join(home, ".npmrc"), "lockfile-dir=sub\n"],
    [join(home, ".config", "pnpm", "config.yaml"), "configDependencies: {}\n"],
  ]) {
    writeFileSync(file, text);
    const problems = externalConfigProblems(env);
    assert.equal(problems.length > 0, true, `${file} was not refused`);
    assert.equal(problems.join("\n").includes(base), false, "a path was printed");
    writeFileSync(file, "");
  }
});

// Integration: the real guard in a scratch copy, with the pnpm launches counted.
function guardCase(label, setup, extraEnv = () => ({})) {
  const dir = scratchProject(label);
  setup(dir);
  const counter = pnpmCallCounter(dir);
  const result = runGuard(dir, { ...counter.env, ...extraEnv(dir) });
  return { dir, ...result, calls: counter.calls() };
}

test("any change to a pinned file fails before any pnpm call, even a comment", () => {
  for (const name of ["pnpm-workspace.yaml", ".npmrc"]) {
    const { status, output, calls } = guardCase("pin", (dir) => appendFileSync(join(dir, name), "# reviewed?\n"));
    assert.equal(status, 1, output);
    assert.equal(calls, 0, "the guard called pnpm before rejecting the change");
    assert.match(output, new RegExp(name.replaceAll(".", "\\.")));
  }
});

test("the clean tree passes the guard", () => {
  const { status, output } = guardCase("clean", () => {});
  assert.equal(status, 0, output);
});

test("a pnpm hook in the user config is refused before any pnpm call and never loaded", () => {
  const { dir, status, output, calls } = guardCase(
    "xdg",
    (scratch) => {
      mkdirSync(join(scratch, "xdg", "pnpm"), { recursive: true });
      mkdirSync(join(scratch, "home"), { recursive: true });
      writeFileSync(join(scratch, "hook.cjs"), MARKER_HOOK);
      writeFileSync(join(scratch, "xdg", "pnpm", "config.yaml"), `globalPnpmfile: ${join(scratch, "hook.cjs")}\n`);
    },
    (scratch) => ({ XDG_CONFIG_HOME: join(scratch, "xdg"), HOME: join(scratch, "home") }),
  );
  assert.equal(status, 1, output);
  assert.equal(calls, 0);
  assert.equal(existsSync(join(dir, "HOOK_RAN")), false, "the hook was loaded");
  assert.equal(output.includes(dir), false);
});

test("a scoped registry in the user config is refused without printing its host (F-T-022-803)", () => {
  const { status, output } = guardCase(
    "userregistry",
    (scratch) => {
      mkdirSync(join(scratch, "home"), { recursive: true });
      writeFileSync(join(scratch, "home", ".npmrc"), "@babel:registry=https://redactioncanary.example/private/\n");
    },
    (scratch) => ({ HOME: join(scratch, "home") }),
  );
  assert.equal(status, 1, output);
  assert.match(output, /@babel/);
  assert.doesNotMatch(output, /redactioncanary|example|private/i);
});

test("an edited approved-exclude list fails with stable text: no path, no stack (F-T-022-803)", () => {
  const { dir, status, output } = guardCase("digest", (scratch) => appendFileSync(join(scratch, "scripts", "approved-release-age-exclude.txt"), "zod@4.6.7\n"));
  assert.equal(status, 1, output);
  assert.match(output, /approved/i);
  assert.doesNotMatch(output, /\n\s+at /);
  assert.equal(output.includes(dir), false);
  assert.equal(output.includes("/home/"), false);
});

test("a missing config file fails with stable text: no path, no stack (F-T-022-803)", () => {
  const { dir, status, output } = guardCase("noconfig", (scratch) => renameSync(join(scratch, ".npmrc"), join(scratch, ".npmrc.moved")));
  assert.equal(status, 1, output);
  assert.equal(output.includes(dir), false);
  assert.doesNotMatch(output, /\n\s+at /);
});

test("after a reviewed hash update the deeper checks still run (the probes re-pin in a scratch copy)", () => {
  const dir = scratchProject("repin");
  appendFileSync(join(dir, "pnpm-workspace.yaml"), '  - "zod@4.6.7"\n');
  const before = runGuard(dir);
  assert.equal(before.status, 1);
  assert.doesNotMatch(before.output, /not in the approved/i, "the pin must stop the guard before the deeper checks");
  repinScratch(dir);
  const after = runGuard(dir);
  assert.equal(after.status, 1);
  assert.match(after.output, /not in the approved/i);
});

// F-T-022-805: the installer's `pnpm --version` runs outside the project, and --version does not load a hook anyway.
test("the installer runs its version check outside the project directory", () => {
  const source = readFileSync(`${projectRoot}scripts/install-pinned-pnpm.mjs`, "utf8");
  assert.match(source, /\["--version"\], \{[^}]*cwd: parent/);
  assert.match(source, /outside the project/i, "the reason is documented next to the call");
});

test("`pnpm --version` loads a configured pnpmfile inside a project but not outside it (why the bootstrap runs outside)", () => {
  const dir = scratchProject("version");
  writeFileSync(join(dir, "hook.cjs"), MARKER_HOOK);
  appendFileSync(join(dir, "pnpm-workspace.yaml"), "\npnpmfile: ./hook.cjs\n");
  const outside = mkdtempSync(join(process.env.GUARD_PROBE_SCRATCH ?? process.env.RUNNER_TEMP, "outside-"));
  const away = spawnSync("pnpm", ["--version"], { cwd: outside, encoding: "utf8" });
  assert.equal(away.status, 0, away.stderr);
  assert.equal(existsSync(join(dir, "HOOK_RAN")), false, "`pnpm --version` loaded the project's hook from outside the project");
  const inside = spawnSync("pnpm", ["--version"], { cwd: dir, encoding: "utf8" });
  assert.equal(inside.status, 0, inside.stderr);
  assert.equal(existsSync(join(dir, "HOOK_RAN")), true, "pnpm no longer loads the hook for --version: the comment in install-pinned-pnpm.mjs is out of date");
});
