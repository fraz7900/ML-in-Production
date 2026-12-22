#!/usr/bin/env bash
set -eu
root=$PWD
mkdir -p data/review
export TMPDIR=$root/data/review
scratch=$(mktemp -d "$TMPDIR/scan.XXXXXXXX")
ln -s "$root/projects/yaarian/node_modules" "$scratch/node_modules"
cp -R projects/yaarian/services/backend/{src,package.json} "$scratch/"
cd "$scratch"
cat >> src/lock-sites.consent-s5b.test.ts <<'CASE'
it("Astra catches a single literal FOR SHARE on ONLY accounts", () => {
  const changed = mutate("consent/routes.ts", SWEEP_KEYS, SWEEP_KEYS +
    '\n      await db.query("SELECT 1 FROM ONLY accounts WHERE id=$1 FOR SHARE", [row.account_a]);');
  expect(consentRules(changed)).not.toEqual([]);
});
CASE
node_modules/.bin/vitest run src/lock-sites.consent-s5b.test.ts -t Astra
