#!/usr/bin/env bash
# Mutation check for T-028 slice 1 contract tests. Usage: bash mutate.sh <worktree-root>
# Each mutant copies packages/shared/src into a scratch dir under data/s1-opus/mut, applies one
# perl substitution, runs the shared contract tests there and reports KILLED (tests fail) or SURVIVED.
set -u
ROOT="$1"
Y="$ROOT/projects/yaarian"
S="$ROOT/data/s1-opus"
VITEST="$Y/node_modules/vitest/vitest.mjs"
cat > "$S/vitest.mut.config.mjs" <<EOF
export default {
  resolve: { alias: { zod: "$Y/node_modules/zod", vitest: "$Y/node_modules/vitest" } },
  test: { include: ["src/contracts.test.ts"] },
};
EOF

run_mutant() {
  local name="$1" file="$2" expr="$3"
  local dir="$S/mut/$name"
  mkdir -p "$dir"
  cp -r "$Y/packages/shared/src" "$dir/"
  local before after
  before=$(sha1sum "$dir/src/$file" | cut -d' ' -f1)
  perl -0pi -e "$expr" "$dir/src/$file"
  after=$(sha1sum "$dir/src/$file" | cut -d' ' -f1)
  if [ "$before" = "$after" ]; then echo "$name: NOT APPLIED"; return; fi
  if (cd "$dir" && node "$VITEST" run --config "$S/vitest.mut.config.mjs" --root "$dir" > "$dir/out.log" 2>&1); then
    echo "$name: SURVIVED"
  else
    echo "$name: KILLED ($(grep -m1 -oE '[0-9]+ failed' "$dir/out.log"))"
  fi
}

run_mutant m00-baseline consent.ts 's/ZZZ_NO_MATCH//; $_ .= "\n"'
run_mutant m01-number-not-int consent.ts 's/z\.int\(\)\.min\(1\)/z.number().min(1)/'
run_mutant m02-min0 consent.ts 's/z\.int\(\)\.min\(1\)/z.int().min(0)/'
run_mutant m03-unsafe-int consent.ts 's/z\.int\(\)\.min\(1\)/z.number().int().min(1).max(Number.MAX_VALUE)/'
run_mutant m04-consent-required consent.ts 's/revision: ResourceRevision\.optional\(\),\n  \}\)\n  \.refine/revision: ResourceRevision,\n  })\n  .refine/'
run_mutant m05-drop-refine-mutual consent.ts 's/  \.refine\(\(state\) => state\.mine \|\| !state\.mutual, "mutual consent requires my own consent"\)\n//'
run_mutant m06-drop-refine-warm consent.ts 's/\n  \.refine\(\(state\) => state\.warmedUp \|\| !state\.mine, "call consent requires a warmed-up friendship"\)//'
run_mutant m07-project-drops-revision consent.ts 's/\.\.\.\(revision === undefined \? \{\} : \{ revision \}\),//'
run_mutant m08-project-undefined-key consent.ts 's/\.\.\.\(revision === undefined \? \{\} : \{ revision \}\),/revision,/'
run_mutant m09-settings-nonstrict consent.ts 's/export const CallSettingsUpdate = z\.strictObject/export const CallSettingsUpdate = z.object/'
run_mutant m10-update-has-revision consent.ts 's/(export const CallSettingsUpdate = z\.strictObject\(\{)/$1\n  revision: ResourceRevision.optional(),/'
run_mutant m11-settings-required consent.ts 's/CallSettingsUpdate\.extend\(\{\n  revision: ResourceRevision\.optional\(\),/CallSettingsUpdate.extend({\n  revision: ResourceRevision,/'
run_mutant m12-consent-nonstrict consent.ts 's/export const CallConsentState = z\n  \.strictObject/export const CallConsentState = z\n  .object/'
run_mutant m13-event-nonstrict signaling.ts 's/z\.strictObject\(\{ \.\.\.envelope, type: z\.literal\("call_settings\.updated"\)/z.object({ ...envelope, type: z.literal("call_settings.updated")/'
run_mutant m14-event-uses-update signaling.ts 's/settings: CallSettings \}\)/settings: CallSettingsUpdate })/; s/import \{ CallConsentState, CallSettings \}/import { CallConsentState, CallSettings, CallSettingsUpdate }/'
run_mutant m15-types-list-missing signaling.ts 's/  "call_settings\.updated",\n//'
run_mutant m16-event-member-missing signaling.ts 's/  z\.strictObject\(\{ \.\.\.envelope, type: z\.literal\("call_settings\.updated"\), settings: CallSettings \}\),\n//'
run_mutant m17-event-optional-settings signaling.ts 's/settings: CallSettings \}\)/settings: CallSettings.optional() })/'
run_mutant m18-refine-integer consent.ts 's/z\.int\(\)\.min\(1\)/z.number().min(1).refine(Number.isInteger)/'
