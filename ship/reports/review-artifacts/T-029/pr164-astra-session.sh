#!/usr/bin/env bash
# Run from the PR head after npm ci + build:shared. Uses only scratch copies.
set -eu
root=$PWD
mkdir -p data/review
export TMPDIR=$root/data/review YAARIAN_DB_TESTS=1
scratch=$(mktemp -d "$TMPDIR/socket.XXXXXXXX")
ln -s "$root/projects/yaarian/node_modules" "$scratch/node_modules"
backend=projects/yaarian/services/backend
cp -R "$backend"/{package.json,src,migrations,test-fixtures} "$scratch/"
testfile=src/consent-s5b-dispatch.test.ts
sed -i -e 's/new PairLockScenario(suite)/new PairLockScenario(suite, { CONSENT_V3_ENABLED: true })/' -e 's/version: 1 | 2 = 2/version: 1 | 2 | 3 = 2/' -e '$d' "$scratch/$testfile"
cat >> "$scratch/$testfile" <<'CASE'
  it("Astra session wait: v3 dispatch uses the state after the session lock", async () => {
    const w = await world();
    const viewer = s.role("viewer");
    const stream = await watch(viewer, w.v, 3);
    const gate = s.role("gate");
    const held = await s.hold(gate, [["SELECT 1 FROM sessions WHERE account_id=$1 FOR UPDATE", [w.v.accountId]]]);
    expect((await put(viewer, w, w.v)).statusCode).toBe(200);
    await s.waitBlocked(viewer, gate);
    const off = s.start(() => s.send(s.role("writer"), "PUT", "/v3/friendships/" + w.id + "/call-consent", w.v,
      { friendshipId: w.id, enabled: false, writer: crypto.randomUUID(), op: crypto.randomUUID(), writeSeq: 1, base: 0, era: suite.config.CONSENT_ERA }));
    try {
      await s.until("OFF committed", async () => (await suite.pool.query(
        "SELECT 1 FROM consent_owners WHERE friendship_id=$1 AND account_id=$2 AND own_version=1 AND NOT EXISTS (SELECT FROM consents WHERE friendship_id=$1 AND account_id=$2)",
        [w.id, w.v.accountId])).rowCount === 1);
    } finally { await held.release(); }
    await s.until("socket delivery", async () => stream.offers().length > 0);
    expect((await off.promise).statusCode).toBe(200);
    expect(stream.offers()[0]).toMatchObject({mine:false, ownVersion:1});
  });
});
CASE
rc=0
for rev in HEAD 53038b7; do
  echo "$rev"
  for path in consent/routes.ts consent/confirmation.ts; do
    git show "$rev:$backend/src/$path" > "$scratch/src/$path"
  done
  (cd "$scratch" && node_modules/.bin/vitest run "$testfile" -t 'Astra session wait') || rc=1
done
exit "$rc"
