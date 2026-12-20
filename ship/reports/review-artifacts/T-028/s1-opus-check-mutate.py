"""T-028 slice 1 SHORT Opus check (F-T-028-203 closure): run Astra's round-2 mutants
(s1-r2-astra-mutations.py, same case list) against the COMMITTED tests only, i.e. without
copying any extra test file in. Expected control: 229 passed (226 + revision.mutations.test.ts).
Run from the repository root after `npm ci` in projects/yaarian:
    python3 -I <this file> <scratch dir inside a git-ignored data/ folder>
"""
import os
import shutil
import subprocess
import sys
from pathlib import Path

root = Path.cwd()
y = root / "projects/yaarian"
tmp = Path(sys.argv[1]).resolve()
tmp.mkdir(parents=True, exist_ok=False)
os.environ["TMPDIR"] = str(tmp)
(tmp / "node_modules").symlink_to(y / "node_modules")
shutil.copytree(y / "packages/shared/src", tmp / "src")
shutil.copy(y / "packages/shared/package.json", tmp)
EXPECTED = "229 passed"
cases = [
    ("control", "consent", "", ""),
    ("zero", "consent", "z.int().min(1)", "z.int().min(0)"),
    ("unsafe", "consent", "z.int().min(1)", "z.number().min(1)"),
    ("coercion", "consent", "z.int().min(1)", "z.coerce.number().int().min(1)"),
    ("missing consent", "consent", "revision: ResourceRevision.optional()", "revision: ResourceRevision"),
    ("missing settings", "consent", "extend({\n  revision: ResourceRevision.optional()", "extend({\n  revision: ResourceRevision"),
    ("consent passthrough", "consent", ".strictObject({\n    friendshipId: FriendshipId,\n    mine:", ".looseObject({\n    friendshipId: FriendshipId,\n    mine:"),
    ("settings strip", "consent", "CallSettingsUpdate = z.strictObject", "CallSettingsUpdate = z.object"),
    ("PUT revision", "consent", "CallSettingsUpdate = z.strictObject({", "CallSettingsUpdate = z.strictObject({ revision: ResourceRevision.optional(),"),
    ("mutual refine", "consent", "state.mine || !state.mutual", "true"),
    ("warm refine", "consent", "state.warmedUp || !state.mine", "true"),
    ("omit revision", "consent", "...(revision === undefined ? {} : { revision }),", ""),
    ("undefined property", "consent", "...(revision === undefined ? {} : { revision })", "revision"),
    ("hidden toggle leak", "consent", "{ revision }),", "{ revision: !viewerEnabled && friendEnabled ? revision + 1 : revision }),"),
    ("settings envelope", "signaling", 'z.strictObject({ ...envelope, type: z.literal("call_settings.updated")', 'z.object({ ...envelope, type: z.literal("call_settings.updated")'),
    ("event list", "signaling", '  "call_settings.updated",', ""),
    ("consent event loses revision", "signaling", "state: CallConsentState", "state: CallConsentState.transform(({ revision, ...s }) => s)"),
    ("consent event extra key", "signaling", 'z.strictObject({ ...envelope, type: z.literal("consent.updated")', 'z.object({ ...envelope, type: z.literal("consent.updated")'),
    ("settings event nested extra", "signaling", "settings: CallSettingsState", "settings: CallSettingsState.strip()"),
    ("settings event requires revision", "signaling", "settings: CallSettingsState", "settings: CallSettingsState.required()"),
    ("missing settings payload", "signaling", "settings: CallSettingsState", "settings: CallSettingsState.optional()"),
    ("CallSettings gains revision", "consent", "export const CallSettings = CallSettingsUpdate;", "export const CallSettings = CallSettingsUpdate.extend({ revision: ResourceRevision.optional() });"),
]
for name, mod, old, new in cases:
    f = tmp / "src" / f"{mod}.ts"
    base = f.read_text()
    if old not in base:
        print(name, "SKIP (pattern not found)", flush=True)
        continue
    f.write_text(base.replace(old, new, 1))
    p = subprocess.run(["node_modules/.bin/vitest", "run"], cwd=tmp, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    f.write_text(base)
    if EXPECTED in p.stdout and p.returncode == 0:
        result = "SURVIVED"
    elif "failed" in p.stdout:
        result = "killed"
    else:
        result = "ERROR " + p.stdout[-400:]
    print(name, result, flush=True)
