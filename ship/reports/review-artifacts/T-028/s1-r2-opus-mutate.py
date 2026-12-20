"""T-028 slice 1 round-2 (Opus) mutation run against e53d958.

Run from the repository root of a worktree at e53d958 after npm ci in projects/yaarian:
    python3 -I <this file>
It copies packages/shared into data/s1-r2-opus/mut (git-ignored), applies one textual mutant at a time
to src/consent.ts or src/signaling.ts, runs the shared vitest suite, and prints KILLED or SURVIVED.
The round-1 mutants (Opus m01-m18 and Astra's 19) are re-targeted at the fixed names; n* are new
mutants for the fix pass. Clean the scratch with agent-scratch-clean data/s1-r2-opus afterwards.
"""
import shutil
import subprocess
from pathlib import Path

ROOT = Path.cwd()
Y = ROOT / "projects/yaarian"
TMP = ROOT / "data/s1-r2-opus/mut"
if TMP.exists():
    raise SystemExit(f"{TMP} exists; clean it with agent-scratch-clean first")
TMP.mkdir(parents=True)
shutil.copytree(Y / "packages/shared/src", TMP / "src")
shutil.copy(Y / "packages/shared/package.json", TMP)
(TMP / "node_modules").symlink_to(Y / "node_modules")

EXTEND = "CallSettingsState = CallSettingsUpdate.extend({\n  revision: ResourceRevision.optional()"
CASES = [
    ("control", "consent", "", ""),
    ("zero", "consent", "z.int().min(1)", "z.int().min(0)"),
    ("unsafe", "consent", "z.int().min(1)", "z.number().min(1)"),
    ("coercion", "consent", "z.int().min(1)", "z.coerce.number().int().min(1)"),
    ("consent revision required", "consent", "revision: ResourceRevision.optional(),\n  })", "revision: ResourceRevision,\n  })"),
    ("state revision required", "consent", EXTEND, EXTEND.replace(".optional()", "")),
    ("consent passthrough", "consent", ".strictObject({\n    friendshipId: FriendshipId,\n    mine:", ".looseObject({\n    friendshipId: FriendshipId,\n    mine:"),
    ("update strip", "consent", "CallSettingsUpdate = z.strictObject", "CallSettingsUpdate = z.object"),
    ("update has revision", "consent", "CallSettingsUpdate = z.strictObject({", "CallSettingsUpdate = z.strictObject({ revision: ResourceRevision.optional(),"),
    ("mutual refine", "consent", "state.mine || !state.mutual", "true"),
    ("warm refine", "consent", "state.warmedUp || !state.mine", "true"),
    ("omit revision", "consent", "...(revision === undefined ? {} : { revision }),", ""),
    ("undefined property", "consent", "...(revision === undefined ? {} : { revision })", "revision"),
    ("hidden toggle leak", "consent", "{ revision }),", "{ revision: !viewerEnabled && friendEnabled ? revision + 1 : revision }),"),
    # fix-pass specific
    ("n1 CallSettings back to reply shape", "consent", "export const CallSettings = CallSettingsUpdate;", "export const CallSettings = CallSettingsUpdate.extend({ revision: ResourceRevision.optional() });"),
    ("n2 State loose", "consent", "revision: ResourceRevision.optional(),\n});\nexport type CallSettingsState", "revision: ResourceRevision.optional(),\n}).passthrough();\nexport type CallSettingsState"),
    ("n3 State drops revision", "consent", EXTEND, "CallSettingsState = CallSettingsUpdate.extend({\n  rev: ResourceRevision.optional()"),
    ("n4 State nullable revision", "consent", EXTEND, EXTEND + ".nullable()"),
    # signaling
    ("settings envelope loose", "signaling", 'z.strictObject({ ...envelope, type: z.literal("call_settings.updated")', 'z.object({ ...envelope, type: z.literal("call_settings.updated")'),
    ("event list missing", "signaling", '  "call_settings.updated",\n', ""),
    ("consent event loses revision", "signaling", "state: CallConsentState", "state: CallConsentState.transform(({ revision, ...s }) => s)"),
    ("consent event extra key", "signaling", 'z.strictObject({ ...envelope, type: z.literal("consent.updated")', 'z.object({ ...envelope, type: z.literal("consent.updated")'),
    ("settings event nested strip", "signaling", "settings: CallSettingsState", "settings: CallSettingsState.strip()"),
    ("settings event requires revision", "signaling", "settings: CallSettingsState", "settings: CallSettingsState.required()"),
    ("settings event optional payload (m17)", "signaling", "settings: CallSettingsState", "settings: CallSettingsState.optional()"),
    ("settings event uses CallSettings", "signaling", "settings: CallSettingsState }", "settings: CallSettingsUpdate }"),
    ("settings event revision stripped", "signaling", "settings: CallSettingsState", "settings: CallSettingsState.transform(({ revision, ...s }) => s)"),
]

if "settings: CallSettingsState }" in (TMP / "src/signaling.ts").read_text():
    sig = (TMP / "src/signaling.ts").read_text()
    (TMP / "src/signaling.ts").write_text(sig.replace(
        "import { CallConsentState, CallSettingsState }", "import { CallConsentState, CallSettingsState, CallSettingsUpdate }", 1))

for name, mod, old, new in CASES:
    f = TMP / "src" / f"{mod}.ts"
    base = f.read_text()
    if old not in base:
        print(f"{name}: NOT APPLIED", flush=True)
        continue
    f.write_text(base.replace(old, new, 1))
    p = subprocess.run(["node_modules/.bin/vitest", "run"], cwd=TMP, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    f.write_text(base)
    tests = [l.strip() for l in p.stdout.splitlines() if l.strip().startswith("Tests ")]
    verdict = "SURVIVED" if p.returncode == 0 else "KILLED"
    print(f"{name}: {verdict} ({tests[0] if tests else 'no summary: ' + p.stdout[-300:]})", flush=True)
