set -eu
# b and h are the baseline and head projects/yaarian paths, with prior reviewer tests copied in.
# d points at the review artifact directory.
for variant in base-finish head-finish head-guard tests-first; do
  root="$h"
  case $variant in base-finish|tests-first) root="$b";; esac
  cd "$root/apps"
  cp -R mobile "$variant"
  cd "$variant"
  file=src/session/sessionStore.ts
  case $variant in
    *-finish) sed -i 's@await this.storage.deleteItem(CLEANUP_KEY); // a failure@// a failure@' "$file";;
    head-guard) sed -i 's@intent.sessionKey \&\& (await this.sessionKeyHeldBy(intent.ownerToken))@intent.sessionKey@' "$file";;
    tests-first) cp "$h"/apps/mobile/__tests__/{cleanupOwnership,signOutPersistence}.test.ts __tests__/;;
  esac
  diff -u "../mobile/$file" "$file" > "$d/$variant.diff" || true
  ../../node_modules/.bin/jest --runInBand --verbose signOutPersistence.test.ts cleanupOwnership.test.ts completion.test.ts > "$d/$variant.log" 2>&1 || true
  grep -E 'PASS|FAIL|Tests:|✓|✕' "$d/$variant.log"
done
